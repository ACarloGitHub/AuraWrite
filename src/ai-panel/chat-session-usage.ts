import {
  emptyUsage,
  estimateInputTokens,
  estimateOutputTokens,
  extractProviderUsage,
  mergeUsage,
  type TokenUsage,
} from "./token-counter";
import type { AIContext, AIResponse } from "./providers";

let currentUsage: TokenUsage = emptyUsage();

// Compaction tracking: each session allows at most MAX_COMPACTIONS_PER_SESSION
// compactions. After that the conversation keeps going at full context until the
// user clears the chat (which resets the counter).
let compactionCount = 0;
export const MAX_COMPACTIONS_PER_SESSION = 3;

export function getSessionUsage(): TokenUsage {
  return currentUsage;
}

export function resetSessionUsage(): void {
  currentUsage = emptyUsage();
}

export function getCompactionCount(): number {
  return compactionCount;
}

export function incrementCompactionCount(): void {
  compactionCount++;
}

export function resetCompactionCount(): void {
  compactionCount = 0;
}

function estimatedTurnTokens(
  prompt: string,
  context: AIContext | undefined,
  response: AIResponse,
): { input: number; output: number } {
  return {
    input: estimateInputTokens(prompt, context).inputTokens,
    output: estimateOutputTokens(response.content),
  };
}

function turnUsageParts(
  prompt: string,
  context: AIContext | undefined,
  response: AIResponse,
): { input: number; output: number; source: "provider" | "estimated" } {
  const provider = extractProviderUsage(response);

  if (provider) {
    const providerInput = provider.input;
    const providerOutput = provider.output;
    const estimated = estimatedTurnTokens(prompt, context, response);

    const input = providerInput > 0 ? providerInput : estimated.input;
    const output = providerOutput > 0 ? providerOutput : estimated.output;
    return { input, output, source: "provider" };
  }

  const estimated = estimatedTurnTokens(prompt, context, response);
  return { input: estimated.input, output: estimated.output, source: "estimated" };
}

export function recordChatTurn(prompt: string, context: AIContext | undefined, response: AIResponse): TokenUsage {
  const { input, output, source } = turnUsageParts(prompt, context, response);
  currentUsage = mergeUsage(currentUsage, { input, output, source });
  return currentUsage;
}
