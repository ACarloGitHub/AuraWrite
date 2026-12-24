/**
 * The channel: the two tools the program obeys, reachable from outside the app.
 *
 * The Rust side (`src-tauri/src/channel.rs`) owns the door — loopback port, session
 * token — and executes nothing. When a request arrives it wakes this module with
 * `aw:channel-request`; here the tool runs through `executeTool`, the same door the
 * chat uses, and the answer goes back with `channel_reply`.
 *
 * The list is CLOSED and lives here (wiki: concepts/comandi-mancanti.md §"Il canale
 * esterno"): `ui_command` and `editor_edit` only. `exec`, `file`, the wiki, the web
 * and the database stay inside the app. The Rust side keeps the same list and
 * `Refactoring/tests/channel.test.ts` checks the two are identical, so a name added
 * here cannot open a tool the door still refuses.
 *
 * Everything an outside agent reads is TEXT: an object would become
 * `[object Object]` on the caller's side, exactly like in the chat card.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { EditorView } from "prosemirror-view";
import { executeTool } from "./tools";

/** The tools the channel carries. Nothing else, ever. */
export const CHANNEL_TOOLS = ["ui_command", "editor_edit"] as const;

export function isChannelTool(name: string): name is (typeof CHANNEL_TOOLS)[number] {
  return (CHANNEL_TOOLS as readonly string[]).includes(name);
}

/** The request as Rust sends it: one id to answer with, a tool, its arguments. */
interface ChannelRequest {
  id: number;
  tool: string;
  arguments: Record<string, unknown>;
}

/** What the caller gets: the answer is a string, always. */
interface ChannelAnswer {
  ok: boolean;
  result: string;
  error: string | null;
}

/** The badge's one owner: the person sees who is connected and what it is doing. */
export function setChannelBadge(text: string | null): void {
  const badge = document.getElementById("agent-channel-badge");
  if (!badge) return;
  badge.textContent = text ?? "";
  badge.hidden = !text;
}

/**
 * Back to the truth after a command: connected only if the channel is still open.
 * The person may have closed it, or the token may have expired while the command
 * ran, and a badge that says «connected» over a closed door is a false warning.
 */
async function restoreBadge(): Promise<void> {
  try {
    const info = await invoke<{ port: number } | null>("channel_status");
    setChannelBadge(info ? "Agent connected" : null);
  } catch {
    setChannelBadge(null);
  }
}

/** The text the person selected, in the shape `editor_edit` expects. */
function selectionOf(view: EditorView): { from: number; to: number; text: string } | null {
  const selection = view.state.selection;
  if (selection.empty) return null;
  const text = view.state.doc.textBetween(selection.from, selection.to);
  if (!text.trim()) return null;
  return { from: selection.from, to: selection.to, text };
}

async function answer(id: number, ok: boolean, result: string, error: string | null): Promise<void> {
  const body: ChannelAnswer = { ok, result, error };
  try {
    await invoke("channel_reply", { id, body: JSON.stringify(body) });
  } catch {
    // The caller has already been told there was no answer within its timeout.
  }
}

function resultText(result: unknown): string {
  return typeof result === "string" ? result : result == null ? "" : String(result);
}

function channelBadgeLabel(tool: string, args: Record<string, unknown>): string {
  const name = typeof args.name === "string" ? args.name : typeof args.action === "string" ? String(args.action) : "";
  return `Agent: ${tool}${name ? ` ${name}` : ""}`;
}

async function handleChannelRequest(
  request: ChannelRequest,
  getView: () => EditorView | null,
): Promise<void> {
  const { id } = request;
  const tool = String(request.tool ?? "");
  if (!isChannelTool(tool)) {
    await answer(
      id,
      false,
      "",
      `"${tool}" is not on the channel: it carries ${CHANNEL_TOOLS.join(" and ")} only.`,
    );
    return;
  }
  const view = getView();
  if (!view) {
    await answer(id, false, "", "No document is open in the editor.");
    return;
  }
  const args = request.arguments ?? {};
  setChannelBadge(channelBadgeLabel(tool, args));
  try {
    const outcome = await executeTool(
      { name: tool, arguments: args },
      { editorView: view, selection: selectionOf(view) ?? undefined },
    );
    const text = resultText(outcome.result);
    await answer(id, !outcome.error, text, outcome.error ? String(outcome.error) : null);
  } catch (e) {
    await answer(id, false, "", `${e instanceof Error ? e.message : String(e)}`);
  } finally {
    void restoreBadge();
  }
}

/**
 * Read the requests the door sends, run them on the closed list, answer.
 * Called once, when the editor exists.
 */
export function startChannelSurface(getView: () => EditorView | null): void {
  void listen("aw:channel-request", (event) => {
    const request = event.payload as ChannelRequest | undefined;
    if (!request || typeof request.id !== "number") return;
    void handleChannelRequest(request, getView);
  }).catch(() => undefined);
}