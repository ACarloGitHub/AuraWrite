import { invoke } from "@tauri-apps/api/core";
import { escapeHtml } from "../html-escape";
import { showConfirmDialog } from "../editor/project-dialogs";
import { setPanelOpen, togglePanel } from "../ui/panels";
import { showErrorToast } from "../error-boundary";

let currentPlanName: string | null = null;

export function setupMCPPanel(): void {
  const panel = document.getElementById("mcp-panel");
  const btnMcp = document.getElementById("btn-mcp");
  const btnClose = document.getElementById("mcp-close");
  const planSelect = document.getElementById("mcp-plan-select") as HTMLSelectElement | null;
  const newPlanForm = document.getElementById("mcp-plan-new-form") as HTMLDivElement | null;

  if (!panel || !btnMcp) return;

  btnMcp.addEventListener("click", () => {
    if (togglePanel("mcp")) loadPlanList();
  });

  btnClose?.addEventListener("click", () => {
    setPanelOpen("mcp", false);
  });

  wirePlanSection(panel, planSelect, newPlanForm);
  wireWikiSection();
  wireWebActivityEvent();
  wireMemorySection();
  wireDataPrivacySection();
}

function wirePlanSection(
  panel: HTMLElement,
  planSelect: HTMLSelectElement | null,
  newPlanForm: HTMLDivElement | null,
): void {
  const btnNew = document.getElementById("mcp-plan-new");
  const btnDelete = document.getElementById("mcp-plan-delete");
  const btnOpenEditor = document.getElementById("mcp-plan-open-editor");

  planSelect?.addEventListener("change", () => {
    currentPlanName = planSelect.value || null;
    if (currentPlanName) {
      loadPlanContent(currentPlanName);
    } else {
      clearPlanContent();
    }
  });

  btnNew?.addEventListener("click", () => {
    newPlanForm?.classList.toggle("active");
    const nameInput = newPlanForm?.querySelector("input");
    if (nameInput) nameInput.focus();
  });

  btnDelete?.addEventListener("click", async () => {
    if (!currentPlanName) return;
    const planName = escapeHtml(currentPlanName);
    const ok = await showConfirmDialog(
      "Delete plan",
      `Delete the plan "${planName}"? This cannot be undone.`,
    );
    if (!ok) return;
    try {
      await invoke("plan_delete", { name: currentPlanName });
      currentPlanName = null;
      await loadPlanList();
      clearPlanContent();
    } catch (e) {
      console.error("[mcp] delete plan failed:", e);
    }
  });

  btnOpenEditor?.addEventListener("click", async () => {
    if (!currentPlanName) return;
    try {
      await invoke("workspace_open");
    } catch (e) {
      console.error("[mcp] open in explorer failed:", e);
    }
  });

  if (newPlanForm) {
    const nameInput = newPlanForm.querySelector("#mcp-new-plan-name") as HTMLInputElement;
    const confirmBtn = newPlanForm.querySelector("#mcp-new-plan-confirm");
    confirmBtn?.addEventListener("click", async () => {
      const name = nameInput?.value.trim();
      if (!name) return;
      try {
        const content = `status: active\n\n# ${name}\n\n- [ ] First task\n- [ ] Second task\n- [ ] Third task`;
        await invoke("plan_create", { name, content });
        currentPlanName = name;
        await loadPlanList();
        if (planSelect) planSelect.value = name;
        await loadPlanContent(name);
        newPlanForm.classList.remove("active");
        if (nameInput) nameInput.value = "";
      } catch (e) {
        console.error("[mcp] create plan failed:", e);
        showErrorToast("Failed to create plan: " + (e as Error).message);
      }
    });
  }

  window.addEventListener("aurawrite:plan-changed", ((e: CustomEvent) => {
    console.log("[mcp] plan-changed event received", e.detail);
    const planName = e.detail?.planName as string | undefined;
    if (planName) {
      currentPlanName = planName;
    }
    loadPlanList().then(() => {
      if (currentPlanName) {
        const planSelect = document.getElementById("mcp-plan-select") as HTMLSelectElement | null;
        if (planSelect) planSelect.value = currentPlanName;
        loadPlanContent(currentPlanName);
      }
    });
    if (panel.classList.contains("hidden")) {
      setPanelOpen("mcp", true);
    }
  }) as EventListener);
}

function wireWikiSection(): void {
  const btnWikiRefresh = document.getElementById("mcp-wiki-refresh");
  const btnWikiNew = document.getElementById("mcp-wiki-new");
  const wikiNewForm = document.getElementById("mcp-wiki-new-form") as HTMLDivElement | null;

  btnWikiRefresh?.addEventListener("click", () => loadWikiList());

  btnWikiNew?.addEventListener("click", () => {
    if (wikiNewForm) {
      wikiNewForm.classList.toggle("active");
      const nameInput = wikiNewForm.querySelector("input");
      if (nameInput) nameInput.focus();
    }
  });

  const wikiNewConfirm = document.getElementById("mcp-wiki-new-confirm");
  const wikiNewNameInput = document.getElementById("mcp-wiki-new-name") as HTMLInputElement | null;

  wikiNewConfirm?.addEventListener("click", async () => {
    const name = wikiNewNameInput?.value.trim();
    if (!name) return;
    await createWikiPage(name);
    wikiNewForm?.classList.remove("active");
    if (wikiNewNameInput) wikiNewNameInput.value = "";
  });

  wikiNewNameInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      wikiNewConfirm?.click();
    }
  });

  window.addEventListener("aurawrite:wiki-changed", (() => {
    loadWikiList();
    loadMemoryStats();
    setPanelOpen("mcp", true);
  }) as EventListener);
}

function wireWebActivityEvent(): void {
  window.addEventListener("aurawrite:web-activity", ((e: CustomEvent) => {
    const { type, query } = e.detail as { type: "search" | "fetch" | "images"; query: string };
    logWebActivity(type, query);
    setPanelOpen("mcp", true);
  }) as EventListener);
}

function wireMemorySection(): void {
  // Memory section
  loadMemoryStats();
  const memoryGuide = document.getElementById("mcp-memory-guide") as HTMLDivElement | null;
  const memoryGuideToggle = document.getElementById("mcp-memory-guide-toggle");
  memoryGuideToggle?.addEventListener("click", async () => {
    if (!memoryGuide) return;
    const opening = memoryGuide.hidden;
    memoryGuide.hidden = !opening;
    if (opening && !memoryGuide.textContent) {
      try {
        const guide = await invoke<string>("wiki_read", { name: "guida-memoria", scope: null, scopeId: null, projectId: null });
        memoryGuide.textContent = guide.replace(/\[INSTRUCTION:.*?\]\s*/, "").trim();
      } catch (e) {
        memoryGuide.textContent = "Memory guide not available: " + (e as Error).message;
      }
    }
  });
}

function wireDataPrivacySection(): void {
  // Data & Privacy section
  loadDataPrivacyStats();

  document.getElementById("mcp-data-chat-delete")?.addEventListener("click", async () => {
    if (!(await showConfirmDialog("Delete chat history", "This deletes all chat messages and their semantic vectors. This cannot be undone."))) return;
    try {
      const result = await invoke<string>("chat_reset_all");
      showErrorToast(result);
      loadDataPrivacyStats();
      loadMemoryStats();
    } catch (e) {
      console.error("[mcp] chat reset failed:", e);
      showErrorToast("Failed to delete chat history: " + (e as Error).message);
    }
  });

  document.getElementById("mcp-data-rag-delete")?.addEventListener("click", async () => {
    if (!(await showConfirmDialog("Delete memory index", "This removes the semantic index of documents and wiki pages. Documents and wiki pages stay; documents are indexed again when saved. This cannot be undone."))) return;
    try {
      const result = await invoke<string>("rag_reset_all");
      showErrorToast(result);
      loadDataPrivacyStats();
      loadMemoryStats();
    } catch (e) {
      console.error("[mcp] memory reset failed:", e);
      showErrorToast("Failed to delete memory index: " + (e as Error).message);
    }
  });

  document.getElementById("mcp-data-wiki-delete")?.addEventListener("click", async () => {
    if (!(await showConfirmDialog("Delete wiki pages", "This deletes every wiki page and their semantic index. The guide, index and log are recreated. This cannot be undone."))) return;
    try {
      const result = await invoke<string>("wiki_reset_all");
      showErrorToast(result);
      loadDataPrivacyStats();
      loadMemoryStats();
      loadWikiList();
    } catch (e) {
      console.error("[mcp] wiki reset failed:", e);
      showErrorToast("Failed to delete wiki pages: " + (e as Error).message);
    }
  });

  document.getElementById("mcp-data-plans-delete")?.addEventListener("click", async () => {
    if (!(await showConfirmDialog("Delete plans", "This cannot be undone."))) return;
    try {
      const result = await invoke<string>("plan_reset_all");
      showErrorToast(result);
      loadDataPrivacyStats();
      loadMemoryStats();
      loadPlanList();
    } catch (e) {
      console.error("[mcp] plans reset failed:", e);
      showErrorToast("Failed to delete plans: " + (e as Error).message);
    }
  });

  document.getElementById("mcp-data-delete-all")?.addEventListener("click", async () => {
    const everything =
      "This includes chat history, memory index, wiki pages and plans. This CANNOT be undone.";
    if (!(await showConfirmDialog("Delete ALL AI data", everything))) return;
    try {
      const result = await invoke<string>("data_reset_all");
      showErrorToast(result);
      loadDataPrivacyStats();
      loadMemoryStats();
      loadPlanList();
      loadWikiList();
    } catch (e) {
      console.error("[mcp] data reset all failed:", e);
      showErrorToast("Failed to delete all AI data: " + (e as Error).message);
    }
  });
}

function planContentText(raw: string): string {
  if (!raw.startsWith("[INSTRUCTION:")) return raw;
  const marker = "Content summary: ";
  const markerAt = raw.indexOf(marker);
  return markerAt >= 0 ? raw.slice(markerAt + marker.length) : raw;
}

async function loadPlanList(): Promise<void> {
  const planSelect = document.getElementById("mcp-plan-select") as HTMLSelectElement | null;
  if (!planSelect) return;

  try {
    const plans = await invoke<string[]>("plan_list");
    const currentValue = planSelect.value;
    planSelect.innerHTML = '<option value="">— Select plan —</option>';
    for (const name of plans) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      planSelect.appendChild(opt);
    }
    if (currentValue && plans.includes(currentValue)) {
      planSelect.value = currentValue;
    } else if (currentPlanName && plans.includes(currentPlanName)) {
      planSelect.value = currentPlanName;
    }
  } catch (e) {
    console.error("[mcp] load plan list failed:", e);
  }
}

function clearPlanContent(): void {
  const list = document.getElementById("mcp-plan-list");
  const progress = document.getElementById("mcp-plan-progress");
  const progressText = document.getElementById("mcp-plan-progress-text");
  const progressFill = document.getElementById("mcp-plan-progress-fill");
  if (list) list.innerHTML = '<div class="mcp-plan-empty">No plan selected</div>';
  progress?.classList.add("hidden");
  if (progressText) progressText.textContent = "";
  if (progressFill) progressFill.style.width = "0%";
}

function createPlanHeading(text: string): HTMLDivElement {
  const heading = document.createElement("div");
  heading.className = "mcp-plan-heading";
  heading.textContent = text;
  return heading;
}

function createPlanTask(
  name: string,
  lineIndex: number,
  text: string,
  checked: boolean,
): HTMLDivElement {
  const taskDiv = document.createElement("div");
  taskDiv.className = "mcp-plan-task" + (checked ? " mcp-plan-task--done" : "");
  taskDiv.dataset.lineIndex = String(lineIndex);

  const checkbox = document.createElement("input");
  checkbox.dataset.cmd = "mcp-plan-check";
  checkbox.dataset.cmdKey = `${name}:${lineIndex}`;
  checkbox.type = "checkbox";
  checkbox.checked = checked;
  checkbox.setAttribute("aria-label", `Task: ${text}`);
  checkbox.addEventListener("change", () => {
    toggleTask(name, lineIndex, checkbox.checked);
  });

  const textSpan = document.createElement("span");
  textSpan.className = "mcp-plan-task-text";
  textSpan.contentEditable = "true";
  textSpan.textContent = text;
  textSpan.addEventListener("blur", () => {
    updateTaskText(name, lineIndex, textSpan.textContent || "");
  });
  textSpan.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      textSpan.blur();
    }
  });

  taskDiv.appendChild(checkbox);
  taskDiv.appendChild(textSpan);
  return taskDiv;
}

function createPlanTextLine(line: string): HTMLDivElement {
  const lineDiv = document.createElement("div");
  lineDiv.className = "mcp-plan-task";
  const lineText = document.createElement("span");
  lineText.className = "mcp-plan-task-text";
  lineText.contentEditable = "true";
  lineText.textContent = line;
  lineDiv.appendChild(lineText);
  return lineDiv;
}

async function loadPlanContent(name: string): Promise<void> {
  const list = document.getElementById("mcp-plan-list");
  const progress = document.getElementById("mcp-plan-progress");
  const progressText = document.getElementById("mcp-plan-progress-text");
  const progressFill = document.getElementById("mcp-plan-progress-fill");
  if (!list) return;

  try {
    const lines = await readPlanLines(name);
    list.innerHTML = "";

    let total = 0;
    let completed = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (line.match(/^status:/i)) continue;

      const headingMatch = line.match(/^(#{1,6})\s+(.+)/);
      if (headingMatch) {
        list.appendChild(createPlanHeading(headingMatch[2]));
        continue;
      }

      const taskMatch = line.match(/^- \[([ xX])\] (.+)/);
      if (taskMatch) {
        total++;
        const checked = taskMatch[1] !== " ";
        if (checked) completed++;
        list.appendChild(createPlanTask(name, i, taskMatch[2], checked));
        continue;
      }

      if (line.trim() === "") continue;

      list.appendChild(createPlanTextLine(line));
    }

    if (progress && progressText && progressFill) {
      progress.classList.toggle("hidden", total === 0);
      progressText.textContent = `${completed}/${total}`;
      progressFill.style.width = total > 0 ? `${(completed / total) * 100}%` : "0%";
    }
  } catch (e) {
    console.error("[mcp] load plan content failed:", e);
    list.innerHTML = '<div class="mcp-plan-empty">Error loading plan</div>';
  }
}

async function readPlanLines(planName: string): Promise<string[]> {
  const content = planContentText(await invoke<string>("plan_read", { name: planName }));
  return content.split("\n");
}

async function savePlanLines(planName: string, lines: string[]): Promise<void> {
  await invoke("plan_update", { name: planName, content: lines.join("\n") });
}

async function toggleTask(planName: string, lineIndex: number, checked: boolean): Promise<void> {
  try {
    const lines = await readPlanLines(planName);
    if (lineIndex >= 0 && lineIndex < lines.length) {
      if (checked) {
        lines[lineIndex] = lines[lineIndex].replace(/^- \[ \]/, "- [x]");
      } else {
        lines[lineIndex] = lines[lineIndex].replace(/^- \[[xX]\]/, "- [ ]");
      }
      await savePlanLines(planName, lines);
      await loadPlanContent(planName);
    }
  } catch (e) {
    console.error("[mcp] toggle task failed:", e);
  }
}

async function updateTaskText(planName: string, lineIndex: number, newText: string): Promise<void> {
  try {
    const lines = await readPlanLines(planName);
    if (lineIndex >= 0 && lineIndex < lines.length) {
      const line = lines[lineIndex];
      const taskMatch = line.match(/^- \[([ xX])\] (.+)/);
      if (taskMatch) {
        lines[lineIndex] = `- [${taskMatch[1]}] ${newText}`;
        await savePlanLines(planName, lines);
      }
    }
  } catch (e) {
    console.error("[mcp] update task text failed:", e);
  }
}

// ============================================================================
// Wiki Explorer
// ============================================================================

interface WikiPageSummary {
  name: string;
  scope: string;
  scope_id: string;
  binding: string | null;
  lines: number;
  rel_path: string;
}

async function loadWikiList(): Promise<void> {
  const wikiList = document.getElementById("mcp-wiki-list");
  if (!wikiList) return;

  try {
    wikiList.innerHTML = '<div class="mcp-plan-empty">Loading...</div>';
    const pages = await invoke<WikiPageSummary[]>("wiki_pages");
    if (pages.length === 0) {
      wikiList.innerHTML = '<div class="mcp-plan-empty">No wiki pages yet</div>';
      return;
    }

    wikiList.innerHTML = "";
    for (const page of pages) {
      const div = document.createElement("div");
      div.className = "mcp-plan-task";
      const label = `${escapeHtml(page.name)} <small>[${escapeHtml(page.scope)}, ${page.lines} lines]</small>`;
      div.innerHTML = `<span class="mcp-plan-task-text mcp-plan-task--clickable" title="Click to read"><svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 6h4" /><path d="M2 10h4" /><path d="M2 14h4" /><path d="M2 18h4" /><rect width="16" height="20" x="4" y="2" rx="2" /><path d="M9.5 8h5" /><path d="M9.5 12H16" /><path d="M9.5 16H14" /></svg> ${label}</span>`;
      div.addEventListener("click", () => readWikiPage(page));
      wikiList.appendChild(div);
    }
  } catch (e) {
    console.error("[mcp] load wiki list failed:", e);
    wikiList.innerHTML = '<div class="mcp-plan-empty">Error loading wiki</div>';
  }
}

async function readWikiPage(page: WikiPageSummary): Promise<void> {
  const wikiList = document.getElementById("mcp-wiki-list");
  if (!wikiList) return;

  try {
    const result = await invoke<string>("wiki_read", {
      name: page.name,
      scope: page.scope,
      scopeId: page.scope_id,
      projectId: null,
    });
    const cleanResult = result.replace(/\[INSTRUCTION:.*?\]\s*/, "").trim();
    wikiList.innerHTML = `<div class="mcp-plan-empty mcp-wiki-header">
      <button class="toolbar__btn" id="mcp-wiki-back"><svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></svg><span class="toolbar__btn-text">Back</span></button>
      <strong><svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 6h4" /><path d="M2 10h4" /><path d="M2 14h4" /><path d="M2 18h4" /><rect width="16" height="20" x="4" y="2" rx="2" /><path d="M9.5 8h5" /><path d="M9.5 12H16" /><path d="M9.5 16H14" /></svg> ${escapeHtml(page.name)} [${escapeHtml(page.scope)}]</strong>
    </div>`;

    const backBtn = document.getElementById("mcp-wiki-back");
    backBtn?.addEventListener("click", () => loadWikiList());

    const contentDiv = document.createElement("div");
    contentDiv.className = "mcp-wiki-content";
    const displayContent = cleanResult.length > 2000 ? cleanResult.slice(0, 2000) + "..." : cleanResult;
    contentDiv.textContent = displayContent;
    wikiList.appendChild(contentDiv);
  } catch (e) {
    console.error("[mcp] read wiki page failed:", e);
    wikiList.innerHTML = '<div class="mcp-plan-empty">Error reading page</div>';
  }
}

async function createWikiPage(name: string): Promise<void> {
  try {
    const content = `# ${name}\n\n`;
    await invoke<string>("wiki_write", {
      name,
      content,
      frontmatter: null,
      scope: "general",
      overwrite: false,
      projectId: null,
      sessionId: null,
    });
    await loadWikiList();
  } catch (e) {
    console.error("[mcp] create wiki page failed:", e);
    showErrorToast("Failed to create wiki page: " + (e as Error).message);
  }
}

// ============================================================================
// Web Activity
// ============================================================================

interface WebActivityEntry {
  type: "search" | "fetch" | "images";
  query: string;
  timestamp: number;
}

const webActivityLog: WebActivityEntry[] = [];
const MAX_WEB_ACTIVITY = 20;

export function logWebActivity(type: "search" | "fetch" | "images", query: string): void {
  webActivityLog.unshift({ type, query, timestamp: Date.now() });
  if (webActivityLog.length > MAX_WEB_ACTIVITY) {
    webActivityLog.pop();
  }
  renderWebActivity();
}

function renderWebActivity(): void {
  const container = document.getElementById("mcp-web-activity");
  if (!container) return;

  if (webActivityLog.length === 0) {
    container.innerHTML = '<div class="mcp-plan-empty">Web activity will appear here</div>';
    return;
  }

  // Il segno di una voce di cui non si conosce il tipo: due riquadri legati.
  const WEB_UNKNOWN_ICON =
    '<svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="9" width="6" height="6" rx="1" /><rect x="15" y="9" width="6" height="6" rx="1" /><path d="M9 12h6" /></svg>';
  const typeIcons: Record<string, string> = {
    search:
      '<svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m16 16 4.5 4.5" /><path d="M8 9h5" /><path d="M8 12h3" /></svg>',
    fetch:
      '<svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" /><path d="M2 12h20" /></svg>',
    images:
      '<svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m22 11-1.296-1.296a2.4 2.4 0 0 0-3.408 0L11 16" /><path d="M4 8a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2" /><circle cx="13" cy="7" r="1" fill="currentColor" /><rect x="8" y="2" width="14" height="14" rx="2" /></svg>',
  };

  container.innerHTML = "";
  for (const entry of webActivityLog) {
    const div = document.createElement("div");
    div.className = "mcp-plan-task";
    const timeStr = new Date(entry.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const shownQuery = entry.query.length > 60 ? entry.query.slice(0, 57) + "..." : entry.query;
    div.innerHTML = `<span class="mcp-plan-task-text">${typeIcons[entry.type] || WEB_UNKNOWN_ICON} <small>${timeStr}</small> ${escapeHtml(shownQuery)}</span>`;
    container.appendChild(div);
  }
}

interface MemoryStats {
  doc_documents: number;
  doc_chunks: number;
  wiki_sources: number;
  wiki_chunks: number;
  wiki_pages: number;
  wiki_pages_project: number;
  wiki_pages_chat: number;
  wiki_pages_user: number;
  wiki_pages_general: number;
  chat_sessions: number;
  chat_messages: number;
  chat_vectors: number;
  plans: number;
  last_updated: number;
}

async function loadMemoryStats(): Promise<void> {
  const container = document.getElementById("mcp-memory-stats");
  if (!container) return;
  try {
    const stats = await invoke<MemoryStats>("memory_stats");
    const updated = stats.last_updated > 0
      ? new Date(stats.last_updated * 1000).toLocaleString()
      : "never";
    const rows: Array<[string, string]> = [
      ["Documents", `${stats.doc_documents} indexed, ${stats.doc_chunks} chunks`],
      ["Conversations", `${stats.chat_sessions} sessions, ${stats.chat_messages} messages, ${stats.chat_vectors} vectors`],
      ["Wiki", `${stats.wiki_pages} pages (${stats.wiki_pages_project} project, ${stats.wiki_pages_chat} chat, ${stats.wiki_pages_user} user, ${stats.wiki_pages_general} general) · ${stats.wiki_chunks} chunks`],
      ["Plans", `${stats.plans} plans`],
      ["Last index update", updated],
    ];
    container.innerHTML = rows.map(([label, value]) =>
      `<div class="mcp-data-row"><span class="mcp-data-label">${escapeHtml(label)}</span><span class="mcp-data-count">${escapeHtml(value)}</span></div>`
    ).join("");
  } catch (e) {
    console.error("[mcp] failed to load memory stats:", e);
    container.innerHTML = '<div class="mcp-plan-empty">Memory stats unavailable</div>';
  }
}

async function loadDataPrivacyStats(): Promise<void> {
  try {
    const stats = await invoke<{
      chat_sessions: number;
      chat_messages: number;
      rag_entities: number;
      rag_chunks: number;
      wiki_pages: number;
      plans: number;
    }>("data_stats");

    const chatCount = document.getElementById("mcp-data-chat-count");
    const ragCount = document.getElementById("mcp-data-rag-count");
    const wikiCount = document.getElementById("mcp-data-wiki-count");
    const plansCount = document.getElementById("mcp-data-plans-count");

    if (chatCount) chatCount.textContent = `${stats.chat_sessions} sessions, ${stats.chat_messages} messages`;
    if (ragCount) ragCount.textContent = `${stats.rag_entities} sources, ${stats.rag_chunks} chunks`;
    if (wikiCount) wikiCount.textContent = `${stats.wiki_pages} pages`;
    if (plansCount) plansCount.textContent = `${stats.plans} plans`;
  } catch (e) {
    console.error("[mcp] failed to load data stats:", e);
  }
}