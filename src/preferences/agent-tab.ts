/**
 * Agent, Security and Data & Privacy preferences tabs.
 * Extracted from main.ts (2026-08-21, refactoring plan step 1.7).
 */
import { invoke } from "@tauri-apps/api/core";
import { getEffectiveProviderName } from "../ai-panel/ai-manager";
import { setChannelBadge } from "../ai-panel/channel";
import { showConfirmDialog } from "../ui/dialogs";
import { getPreferences } from "./store";
import { showErrorToast } from "../error-boundary";

/** What the channel reports about itself: the port, the token, the session file. */
interface ChannelInfo {
  port: number;
  token: string;
  expires_at: number;
  file: string;
}

/** Port, the middle of the token and where an outside agent reads them. */
function describeChannel(info: ChannelInfo): string {
  const token = `${info.token.slice(0, 4)}…${info.token.slice(-4)}`;
  const until = new Date(info.expires_at).toLocaleTimeString();
  return `Listening on 127.0.0.1:${info.port} until ${until} · token ${token} · ${info.file}`;
}

/** Show or hide the two buttons and the line that describes the channel. */
function paintChannel(info: ChannelInfo | null): void {
  const start = document.getElementById("pref-agent-channel-start");
  const stop = document.getElementById("pref-agent-channel-stop");
  const line = document.getElementById("pref-agent-channel-info");
  if (start) start.hidden = info !== null;
  if (stop) stop.hidden = info === null;
  if (line) {
    line.hidden = info === null;
    line.textContent = info ? describeChannel(info) : "";
  }
  setChannelBadge(info ? "Agent connected" : null);
}

async function refreshChannel(): Promise<void> {
  try {
    const info = await invoke<ChannelInfo | null>("channel_status");
    paintChannel(info ?? null);
  } catch {
    paintChannel(null);
  }
}

/**
 * The person's door: opening the channel and closing it. This lives on the Agent
 * tab because it is the agent's own door, and the tab is deliberately not
 * commandable — an agent must not be able to open the way for itself.
 */
async function startAgentChannel(): Promise<void> {
  const approved = await showConfirmDialog(
    "Open the channel?",
    "An agent outside AuraWrite will be able to command this interface and change the open " +
      "document until you close the channel.\n\n" +
      "It will not be able to run commands, read files or use the network.",
    "Open the channel",
  );
  if (!approved) return;
  try {
    const info = await invoke<ChannelInfo>("channel_start");
    paintChannel(info);
  } catch (e) {
    showErrorToast("Could not open the channel: " + (e instanceof Error ? e.message : String(e)));
  }
}

async function stopAgentChannel(): Promise<void> {
  try {
    await invoke("channel_stop");
  } catch (e) {
    console.error("[agent] channel stop failed:", e);
  }
  paintChannel(null);
}

function setupAgentChannel(): void {
  void refreshChannel();

  document.getElementById("pref-agent-channel-start")?.addEventListener("click", startAgentChannel);
  document.getElementById("pref-agent-channel-stop")?.addEventListener("click", stopAgentChannel);
}

export async function updateSecretsStatus(): Promise<void> {
  const statusEl = document.getElementById("security-keychain-status");
  if (!statusEl) return;
  const prefs = getPreferences();
  const effectiveProvider = getEffectiveProviderName(prefs.aiProvider, prefs.aiOllamaMode);
  try {
    const key = await invoke<string | null>("secrets_get", { key: `ai-api-key:${effectiveProvider}` });
    if (key) {
      statusEl.textContent = `API key for ${effectiveProvider} stored securely (encrypted).`;
      statusEl.style.color = "";
    } else {
      statusEl.textContent = `No API key stored for ${effectiveProvider} (set one in AI Provider tab).`;
      statusEl.style.color = "";
    }
  } catch {
    statusEl.textContent = "Encrypted storage not available. Please re-enter your API keys.";
    statusEl.style.color = "var(--color-danger, #e53e3e)";
  }
}

async function updateAgentWorkspaceInfo(): Promise<void> {
  const pathInput = document.getElementById("pref-agent-workspace-path") as HTMLInputElement | null;
  try {
    const info = await invoke<{ path: string; exists: boolean }>("workspace_info");
    if (pathInput) pathInput.value = info.path;
  } catch {
    if (pathInput) pathInput.value = "Error";
  }
}

function permissionRowHtml(p: { path: string; scope: string; tool: string; granted_at: number }): string {
  return `<div style="display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid var(--color-border);">
        <span style="flex:1;font-size:12px;font-family:monospace;word-break:break-all;">${p.path}</span>
        <span style="font-size:11px;color:var(--color-text-muted);padding:2px 6px;border:1px solid var(--color-border);border-radius:3px;">${p.scope}</span>
        <button class="btn-small permission-remove-btn" data-path="${p.path}" style="color:var(--color-danger, #e53e3e);">Remove</button>
      </div>`;
}

function wirePermissionRemoveButtons(listEl: HTMLElement): void {
  listEl.querySelectorAll(".permission-remove-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const path = (btn as HTMLElement).dataset.path || "";
      try {
        await invoke("permissions_revoke", { path });
        await loadPermissionsList();
      } catch (e) {
        console.error("[agent] revoke permission failed:", e);
      }
    });
  });
}

export async function loadPermissionsList(): Promise<void> {
  const listEl = document.getElementById("agent-permissions-list");
  if (!listEl) return;
  try {
    const permissions = await invoke<Array<{ path: string; scope: string; tool: string; granted_at: number }>>("permissions_list");
    if (permissions.length === 0) {
      listEl.innerHTML = '<div style="color:var(--color-text-muted);font-size:12px;">No authorized folders yet.</div>';
      return;
    }
    listEl.innerHTML = permissions.map((p) => permissionRowHtml(p)).join("");
    wirePermissionRemoveButtons(listEl);
  } catch {
    listEl.innerHTML = '<div style="color:var(--color-danger);font-size:12px;">Could not load permissions.</div>';
  }
}

async function loadPrivacyStats(): Promise<void> {
  try {
    const stats = await invoke<{
      chat_sessions: number;
      chat_messages: number;
      rag_entities: number;
      rag_chunks: number;
      wiki_pages: number;
      plans: number;
    }>("data_stats");

    const chatCount = document.getElementById("pref-data-chat-count");
    const ragCount = document.getElementById("pref-data-rag-count");
    const wikiCount = document.getElementById("pref-data-wiki-count");
    const plansCount = document.getElementById("pref-data-plans-count");

    if (chatCount) chatCount.textContent = `${stats.chat_sessions} sessions, ${stats.chat_messages} messages`;
    if (ragCount) ragCount.textContent = `${stats.rag_entities} sources, ${stats.rag_chunks} chunks`;
    if (wikiCount) wikiCount.textContent = `${stats.wiki_pages} pages`;
    if (plansCount) plansCount.textContent = `${stats.plans} plans`;
  } catch (e) {
    console.error("[agent] failed to load privacy stats:", e);
  }
}

/**
 * Wire the Agent tab, Security status and Data & Privacy buttons, plus the
 * initial loads. Called once during app bootstrap, in the same position the
 * listeners were originally attached in main.ts.
 */
function wireAgentWorkspaceControls(): void {
  document.getElementById("pref-agent-workspace-open")?.addEventListener("click", async () => {
    try {
      await invoke("workspace_open");
    } catch (e) {
      console.error("[agent] workspace open failed:", e);
    }
  });
  document.getElementById("pref-agent-reset-workspace")?.addEventListener("click", async () => {
    const confirmed = await showConfirmDialog(
      "Reset the workspace",
      "This will delete all files inside the workspace (plans, drafts, notes, attachments).\nThe workspace folder itself will be kept.",
      "Reset",
    );
    if (!confirmed) return;
    try {
      await invoke("workspace_reset");
      updateAgentWorkspaceInfo();
    } catch (e) {
      console.error("[agent] workspace reset failed:", e);
    }
  });
}

function wireAgentPermissionControls(): void {
  document.getElementById("pref-agent-add-folder")?.addEventListener("click", async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    let selected: string | null = null;
    try {
      const result = await open({ directory: true, multiple: false });
      if (typeof result === "string") selected = result;
    } catch (e) {
      console.error("[agent] folder picker failed:", e);
      return;
    }
    if (!selected) return; // user cancelled the dialog
    try {
      await invoke("permissions_grant", { path: selected, scope: "always", tool: "*" });
      await loadPermissionsList();
    } catch (e) {
      console.error("[agent] add folder permission failed:", e);
      showErrorToast("Failed to add folder: " + (e as Error).message);
    }
  });

  document.getElementById("pref-agent-clear-session")?.addEventListener("click", async () => {
    try {
      await invoke("permissions_clear_session");
      await loadPermissionsList();
    } catch (e) {
      console.error("[agent] clear session permissions failed:", e);
    }
  });
}

export function setupAgentAndDataTabs(): void {
  updateSecretsStatus();

  setupAgentChannel();
  updateAgentWorkspaceInfo();
  wireAgentWorkspaceControls();
  wireAgentPermissionControls();

  loadPermissionsList();

  // Data & Privacy buttons in Preferences
  loadPrivacyStats();

  document.getElementById("pref-data-chat-delete")?.addEventListener("click", async () => {
    if (!(await showConfirmDialog("Delete all chat history", "Deletes all chat messages and their semantic vectors. This cannot be undone.", "Delete"))) return;
    try {
      const result = await invoke<string>("chat_reset_all");
      showErrorToast(result);
      loadPrivacyStats();
    } catch (e) {
      console.error("[agent] chat reset failed:", e);
      showErrorToast("Failed: " + (e as Error).message);
    }
  });

  document.getElementById("pref-data-rag-delete")?.addEventListener("click", async () => {
    if (!(await showConfirmDialog("Delete memory index", "Removes the semantic index of documents and wiki pages. Documents and wiki pages stay; documents are indexed again when saved. This cannot be undone.", "Delete"))) return;
    try {
      const result = await invoke<string>("rag_reset_all");
      showErrorToast(result);
      loadPrivacyStats();
    } catch (e) {
      console.error("[agent] memory reset failed:", e);
      showErrorToast("Failed: " + (e as Error).message);
    }
  });

  document.getElementById("pref-data-wiki-delete")?.addEventListener("click", async () => {
    if (!(await showConfirmDialog("Delete all wiki pages", "This cannot be undone.", "Delete"))) return;
    try {
      const result = await invoke<string>("wiki_reset_all");
      showErrorToast(result);
      loadPrivacyStats();
    } catch (e) {
      console.error("[agent] wiki reset failed:", e);
      showErrorToast("Failed: " + (e as Error).message);
    }
  });

  document.getElementById("pref-data-plans-delete")?.addEventListener("click", async () => {
    if (!(await showConfirmDialog("Delete all plans", "This cannot be undone.", "Delete"))) return;
    try {
      const result = await invoke<string>("plan_reset_all");
      showErrorToast(result);
      loadPrivacyStats();
    } catch (e) {
      console.error("[agent] plans reset failed:", e);
      showErrorToast("Failed: " + (e as Error).message);
    }
  });

  document.getElementById("pref-data-delete-all")?.addEventListener("click", async () => {
    if (!(await showConfirmDialog("Delete all AI data", "This includes chat history, the memory index, wiki pages and plans. This cannot be undone.", "Delete everything"))) return;
    try {
      const result = await invoke<string>("data_reset_all");
      showErrorToast(result);
      loadPrivacyStats();
    } catch (e) {
      console.error("[agent] data reset all failed:", e);
      showErrorToast("Failed: " + (e as Error).message);
    }
  });
}
