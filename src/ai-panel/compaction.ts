// compaction.ts — Phase 3 of chat compaction: AI Compaction
//
// When the chat context exceeds 65% of the model's context window,
// this module:
// 1. Splits messages into head (old) and tail (recent) groups
// 2. Sends the head to the AI for a structured summary
// 3. Saves the summary via a Tauri command (YAML-front-matter MD file)
// 4. Returns the result so chat.ts can update its in-memory history
//
// The original messages remain in SQLite (Phase 1) and in the RAG
// (Phase 2) for future search. Only the in-memory message history
// passed to the AI is compacted.

import { invoke } from "@tauri-apps/api/core";
import { sendToAI } from "./ai-manager";
import { getSessionUsage, getCompactionCount, MAX_COMPACTIONS_PER_SESSION } from "./chat-session-usage";
import { getContextWindow } from "./context-window";
import { estimateTokensFromText } from "./token-counter";
import { getAISettings } from "./ai-manager";
import { getCurrentSessionId } from "./chat-storage";

const COMPACTION_THRESHOLD = 0.65;
const COMPACTION_TAIL_TURNS = 3;
const COMPACT_SUMMARY_STORAGE_KEY = "aurawrite-compaction-summary";

export interface CompactionResult {
  compacted: boolean;
  summaryPath?: string;
  tokensBefore?: number;
  tokensAfter?: number;
  messagesRemoved?: number;
  headCount?: number;
  tailCount?: number;
  summary?: string;
}

const COMPACT_PROMPT = `You are a conversation summarizer. You will receive the beginning (older messages) of a conversation that is being compacted to save context window space.

Your task is to produce a STRUCTURED SUMMARY with these EXACT sections:

## Goal
What is the user working on? What are they trying to achieve?

## Progress
What has been accomplished so far? List concrete completed steps.

## Key Decisions
What important decisions were made? What alternatives were considered and rejected?

## Next Steps
What was the user about to do next? What was the most recent direction?

## Critical Context
Specific facts, numbers, names, references, or technical details that MUST be preserved for the conversation to continue productively. Include file paths, configuration values, error messages, and any precise information.

## Relevant Files
List any files, documents, or resources that were mentioned or worked on.

RULES:
- Be concise but complete. Every concrete detail matters.
- Do NOT add information that was not in the conversation.
- Use the same language the user was using.
- If a previous summary is provided, UPDATE it incrementally — do not start from zero.`;

function compactionCapReached(): boolean {
  return getCompactionCount() >= MAX_COMPACTIONS_PER_SESSION;
}

function compactionInputs() {
  const settings = getAISettings();
  const windowInfo = getContextWindow(settings.aiProvider, settings.aiModel);
  const usage = getSessionUsage();
  return { settings, windowInfo, usage };
}

function logCompactionDecision(
  settings: ReturnType<typeof getAISettings>,
  windowInfo: ReturnType<typeof getContextWindow>,
  usage: ReturnType<typeof getSessionUsage>,
  ratio: number,
): void {
  // Diagnostic log: makes it possible to tell (from DevTools) whether the
  // threshold is being approached and why compaction may or may not fire.
  console.debug(
    `[compaction] provider=${settings.aiProvider} model=${settings.aiModel} ` +
      `ctx=${windowInfo.context} used=${usage.totalTokens} ratio=${ratio.toFixed(2)} ` +
      `threshold=${COMPACTION_THRESHOLD} compaction#${getCompactionCount()}/${MAX_COMPACTIONS_PER_SESSION} ` +
      `-> ${ratio >= COMPACTION_THRESHOLD}`,
  );
}

export function shouldCompact(): boolean {
  // Hard cap: never compact more than MAX_COMPACTIONS_PER_SESSION times in a
  // single session. Past that the conversation continues at full context; the
  // user can clear the chat to reset.
  if (compactionCapReached()) {
    return false;
  }
  const { settings, windowInfo, usage } = compactionInputs();

  if (windowInfo.context <= 0 || usage.totalTokens <= 0) return false;

  const ratio = usage.totalTokens / windowInfo.context;
  logCompactionDecision(settings, windowInfo, usage, ratio);
  return ratio >= COMPACTION_THRESHOLD;
}

export function getCompactionRatio(): number {
  const { windowInfo, usage } = compactionInputs();

  if (windowInfo.context <= 0) return 0;
  return usage.totalTokens / windowInfo.context;
}

function splitCompactionMessages(messages: Array<{ role: string; content: string }>) {
  const tailStart = Math.max(0, messages.length - COMPACTION_TAIL_TURNS * 2);
  return {
    headMessages: messages.slice(0, tailStart),
    tailMessages: messages.slice(tailStart),
  };
}

function messagesForSummary(
  headMessages: Array<{ role: string; content: string }>,
): Array<{ role: string; content: string }> {
  // Only compact user and assistant messages
  return headMessages.filter(
    (m) => m.role === "user" || m.role === "assistant",
  );
}

async function readPreviousSummary(): Promise<string | null> {
  try {
    return await invoke<string | null>("compaction_read_latest_summary");
  } catch {
    // No previous summary — first compaction
    return null;
  }
}

function summaryHeadText(headUserAssistant: Array<{ role: string; content: string }>): string {
  return headUserAssistant.map((m) => `${m.role}: ${m.content}`).join("\n\n");
}

function buildCompactionPrompt(previousSummary: string | null, headText: string): string {
  if (previousSummary) {
    return `${COMPACT_PROMPT}\n\n--- PREVIOUS SUMMARY (update this incrementally) ---\n\n${previousSummary}\n\n--- NEW MESSAGES TO SUMMARIZE ---\n\n${headText}`;
  }
  return `${COMPACT_PROMPT}\n\n--- MESSAGES TO SUMMARIZE ---\n\n${headText}`;
}

function compactionDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function compactionTokensAfter(
  summary: string,
  tailMessages: Array<{ role: string; content: string }>,
): number {
  const estimatedSummaryTokens = estimateTokensFromText(summary);
  const estimatedTailTokens = estimateTokensFromText(
    tailMessages.map((m) => m.content).join("\n"),
  );
  return estimatedSummaryTokens + estimatedTailTokens;
}

async function saveCompactionSummary(
  sessionId: string,
  date: string,
  model: string,
  tokensBefore: number,
  tokensAfter: number,
  summary: string,
): Promise<string | undefined> {
  try {
    return await invoke<string>("compaction_save_summary", {
      sessionId,
      date,
      model,
      tokensBefore,
      tokensAfter,
      summary,
    });
  } catch (err) {
    console.warn("[compaction] Failed to save summary file:", err);
    return undefined;
  }
}

export async function compactConversation(
  messages: Array<{ role: string; content: string }>,
): Promise<CompactionResult> {
  if (messages.length < COMPACTION_TAIL_TURNS * 2) {
    return { compacted: false };
  }

  const { headMessages, tailMessages } = splitCompactionMessages(messages);

  if (headMessages.length === 0) {
    return { compacted: false };
  }

  const headUserAssistant = messagesForSummary(headMessages);

  if (headUserAssistant.length === 0) {
    return { compacted: false };
  }

  const usageBefore = getSessionUsage();
  const settings = getAISettings();

  const previousSummary = await readPreviousSummary();

  const headText = summaryHeadText(headUserAssistant);
  const prompt = buildCompactionPrompt(previousSummary, headText);

  const response = await sendToAI(prompt);

  if (response.error || !response.content) {
    console.warn("[compaction] AI summarization failed:", response.error);
    return { compacted: false };
  }

  const summary = response.content;

  // One road for the session identity: chat-storage reads the key, and when it
  // is missing it generates the id AND saves it. Reading the key here used to
  // invent an id without the random part and without saving it, so the summary
  // would land under a session id no other message would ever use.
  const sessionId = getCurrentSessionId();
  const date = compactionDate();
  const model = settings.aiModel || "unknown";

  const tokensAfter = compactionTokensAfter(summary, tailMessages);
  const summaryPath = await saveCompactionSummary(
    sessionId,
    date,
    model,
    usageBefore.totalTokens,
    tokensAfter,
    summary,
  );

  // Cache the summary for injection as system context in next AI calls
  setCompactionSummary(summary, date, model, usageBefore.totalTokens, tokensAfter);

  return compactionSuccessResult(
    summaryPath,
    usageBefore.totalTokens,
    tokensAfter,
    headUserAssistant.length,
    headMessages.length,
    tailMessages.length,
    summary,
  );
}

function compactionSuccessResult(
  summaryPath: string | undefined,
  tokensBefore: number,
  tokensAfter: number,
  messagesRemoved: number,
  headCount: number,
  tailCount: number,
  summary: string,
): CompactionResult {
  return {
    compacted: true,
    summaryPath,
    tokensBefore,
    tokensAfter,
    messagesRemoved,
    headCount,
    tailCount,
    summary,
  };
}

function cachedCompactionSummary(): { summary: string; date: string } | null {
  const raw = sessionStorage.getItem(COMPACT_SUMMARY_STORAGE_KEY);
  if (!raw) return null;

  try {
    const obj = JSON.parse(raw);
    if (!obj.summary || !obj.date) return null;
    return { summary: obj.summary, date: obj.date };
  } catch {
    return null;
  }
}

function formatCompactionContext(entry: { summary: string; date: string }): string {
  return [
    `[Previous conversation context — summarized on ${entry.date}]`,
    "",
    entry.summary,
    "",
    "[End of summary. Original messages are preserved in the database and searchable via chat_search.]",
  ].join("\n");
}

export function getCompactionSystemContext(): string | null {
  const entry = cachedCompactionSummary();
  if (!entry) return null;
  return formatCompactionContext(entry);
}

export function setCompactionSummary(
  summary: string,
  date: string,
  model: string,
  tokensBefore: number,
  tokensAfter: number,
): void {
  sessionStorage.setItem(
    COMPACT_SUMMARY_STORAGE_KEY,
    JSON.stringify({ summary, date, model, tokensBefore, tokensAfter }),
  );
}

export function clearCompactionSummary(): void {
  sessionStorage.removeItem(COMPACT_SUMMARY_STORAGE_KEY);
}

export { COMPACTION_THRESHOLD, COMPACTION_TAIL_TURNS };