import type { EditorView } from "prosemirror-view";
import { DOMParser as PMDOMParser } from "prosemirror-model";
import { invoke } from "@tauri-apps/api/core";
import type { AIContext, Attachment } from "./providers";
import mammoth from "mammoth";
import { initAI, sendToAI, isAIProcessing, setProcessing, buildContextWithTools, handlePreferencesChanged, stopAI, wasStoppedByUser, clearStoppedFlag } from "./ai-manager";
import { selectionHighlightPluginKey } from "../editor/selection-highlight";
import { showSynonymPopup } from "../editor/synonym-popup";
import {
  splitIntoChunks,
  getChunkSettings,
  saveChunkSettings,
  estimateTokenCount,
  type Chunk,
} from "./chunks";
import {
  updateChunkDecorations,
  clearChunkDecorations,
} from "../editor/chunk-decorations";
import { getEditorContent } from "../editor/editor";
import { IMAGE_EXTENSIONS, getImageMimeType, isImageFilename } from "../editor/image-uploader";
import { toolFlagsFrom } from "../preferences/types";
import { applyAuraEdit } from "./edit-executor";
import { parseToolCalls, executeTool, type ToolCall, type ToolResult } from "./tools";
import { currentProject, currentSection, currentDocument } from "../editor/project-panel";
import { resolveWritingStyleFragment } from "../templates/apply";
import { updateContextFooter } from "./context-footer";
import { saveChatMessage, getCurrentSessionId, resetSessionId } from "./chat-storage";
import { shouldCompact, compactConversation, getCompactionSystemContext, clearCompactionSummary } from "./compaction";
import { setPanelOpen, isPanelOpen } from "../ui/panels";
import { resetSessionUsage, incrementCompactionCount, resetCompactionCount } from "./chat-session-usage";

const MAX_TOOL_ITERATIONS = 10;

const AI_REQUEST_TIMEOUT_MS = 180_000;
const COMPACTION_TIMEOUT_MS = 60_000;

function updateStopButton(): void {
  const aiStop = document.getElementById("ai-stop");
  const aiSend = document.getElementById("ai-send");
  if (!aiStop || !aiSend) return;
  const processing = isAIProcessing();
  (aiStop as HTMLElement).style.display = processing ? "flex" : "none";
  (aiSend as HTMLElement).style.display = processing ? "none" : "flex";
}

function finishProcessing(): void {
  setProcessing(false);
  updateStopButton();
}

function showPlaceholderError(placeholder: HTMLDivElement | null, text: string): void {
  if (!placeholder) return;
  placeholder.textContent = text;
  placeholder.classList.add("ai-message--error");
}

interface Message {
  role: "user" | "assistant" | "system" | "tool_result";
  content: string;
  timestamp: number;
  attachments?: Attachment[];
}

let pendingAttachments: Attachment[] = [];

const DOCUMENT_EXTENSIONS = ["txt", "md", "json", "csv", "html", "xml", "log", "ts", "js", "py", "rs", "go", "java", "c", "cpp", "h"];
const DOCX_EXTENSIONS = ["docx"];
const MAX_IMAGE_SIZE = 2 * 1024 * 1024;
const MAX_DOCUMENT_SIZE = 500 * 1024;
const MAX_DOCX_SIZE = 10 * 1024 * 1024;

async function resolveImageSrcToAttachment(src: string): Promise<Attachment | undefined> {
  try {
    const base64: string = await invoke("read_image_asset_base64", { relativePath: src });
    const filename = src.split("/").pop() || src.split("\\").pop() || "image";
    const mimeType = getImageMimeType(filename);
    return {
      id: `sel-img-${Date.now()}`,
      kind: "image",
      mimeType,
      filename,
      data: base64,
      size: Math.round(base64.length * 3 / 4),
    };
  } catch (e) {
    console.warn("[chat] resolveImageSrcToAttachment failed:", e);
    return undefined;
  }
}

function isDocumentFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return DOCUMENT_EXTENSIONS.some((ext) => lower.endsWith("." + ext));
}

function isDocxFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return DOCX_EXTENSIONS.some((ext) => lower.endsWith("." + ext));
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.substring(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function addDocxAttachment(file: File): Promise<void> {
  if (file.size > MAX_DOCX_SIZE) {
    console.warn(`[attachments] DOCX ${file.name} is ${(file.size / 1024 / 1024).toFixed(1)}MB, exceeds ${MAX_DOCX_SIZE / 1024 / 1024}MB limit`);
    return;
  }

  const arrayBuffer = await file.arrayBuffer();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mammothInput: any = (globalThis as { Buffer?: unknown }).Buffer
    ? { buffer: (globalThis as { Buffer: { from: (ab: ArrayBuffer) => unknown } }).Buffer.from(arrayBuffer) }
    : { arrayBuffer };

  const textResult = await mammoth.extractRawText(mammothInput);
  const text = textResult.value;

  if (!text.trim()) {
    console.warn(`[attachments] DOCX ${file.name} has no extractable text`);
    return;
  }

  const htmlResult = await mammoth.convertToHtml(mammothInput);

  pendingAttachments.push({
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind: "document",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    filename: file.name,
    data: text,
    html: htmlResult.value,
    size: text.length,
  });
}

async function addAttachmentFromFile(file: File): Promise<void> {
  const filename = file.name;

  if (isImageFilename(filename)) {
    if (file.size > MAX_IMAGE_SIZE) {
      console.warn(`[attachments] Image ${filename} is ${(file.size / 1024 / 1024).toFixed(1)}MB, exceeds ${MAX_IMAGE_SIZE / 1024 / 1024}MB limit`);
      return;
    }
    const base64 = await readFileAsBase64(file);
    pendingAttachments.push({
      id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: "image",
      mimeType: getImageMimeType(filename),
      filename,
      data: base64,
      size: file.size,
    });
  } else if (isDocxFile(filename)) {
    await addDocxAttachment(file);
  } else if (isDocumentFile(filename)) {
    if (file.size > MAX_DOCUMENT_SIZE) {
      console.warn(`[attachments] Document ${filename} is ${(file.size / 1024).toFixed(0)}KB, exceeds ${MAX_DOCUMENT_SIZE / 1024}KB limit`);
      return;
    }
    const text = await file.text();
    pendingAttachments.push({
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: "document",
      mimeType: "text/plain",
      filename,
      data: text,
      size: file.size,
    });
  }
}

function insertDocumentIntoEditor(text: string, html?: string): void {
  if (!editorViewRef) return;
  const view = editorViewRef;
  const { state } = view;
  const { schema, selection } = state;

  let nodes: import("prosemirror-model").Node[];

  if (html && html.trim()) {
    const div = document.createElement("div");
    div.innerHTML = html;
    const parser = PMDOMParser.fromSchema(schema);
    const parsedDoc = parser.parse(div);
    const collected: import("prosemirror-model").Node[] = [];
    parsedDoc.content.forEach((node) => collected.push(node));
    nodes = collected;
  } else {
    const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter((b) => b.length > 0);
    if (blocks.length === 0) return;
    nodes = blocks.map((block) => {
      const cleanText = block.replace(/\n/g, " ");
      return schema.nodes.paragraph.create({}, schema.text(cleanText));
    });
  }

  if (nodes.length === 0) return;

  const insertPos = selection.$to.after();
  let tr = state.tr;
  let pos = insertPos;
  for (const node of nodes) {
    tr = tr.insert(pos, node);
    pos += node.nodeSize;
  }
  tr = tr.scrollIntoView();
  view.dispatch(tr);
  view.focus();
}

function renderAttachmentPreviews(): void {
  const container = document.getElementById("ai-attachments-preview");
  if (!container) return;

  if (pendingAttachments.length === 0) {
    container.innerHTML = "";
    container.classList.remove("active");
    return;
  }

  container.classList.add("active");
  container.innerHTML = "";

  for (const att of pendingAttachments) {
    const chip = document.createElement("div");
    chip.className = `ai-attachment-chip ai-attachment-chip--${att.kind}`;

    if (att.kind === "image") {
      const img = document.createElement("img");
      img.src = `data:${att.mimeType};base64,${att.data}`;
      img.alt = att.filename;
      img.className = "ai-attachment-chip__thumb";
      chip.appendChild(img);
    } else {
      const icon = document.createElement("span");
      icon.className = "ai-attachment-chip__icon";
      icon.textContent = "📄";
      chip.appendChild(icon);
    }

    const label = document.createElement("span");
    label.className = "ai-attachment-chip__name";
    label.textContent = att.filename;
    chip.appendChild(label);

    if (att.kind === "document") {
      const insertBtn = document.createElement("button");
      insertBtn.dataset.cmd = "attach-insert";
      insertBtn.dataset.cmdKey = att.filename;
      insertBtn.className = "ai-attachment-chip__insert";
      insertBtn.textContent = "\u21A7";
      insertBtn.title = "Insert into editor";
      insertBtn.addEventListener("click", () => {
        insertDocumentIntoEditor(att.data, att.html);
      });
      chip.appendChild(insertBtn);
    }

    const removeBtn = document.createElement("button");
    removeBtn.dataset.cmd = "attach-remove";
    removeBtn.dataset.cmdKey = att.filename;
    removeBtn.className = "ai-attachment-chip__remove";
    removeBtn.textContent = "✕";
    removeBtn.title = "Remove attachment";
    removeBtn.addEventListener("click", () => {
      pendingAttachments = pendingAttachments.filter((a) => a.id !== att.id);
      renderAttachmentPreviews();
    });
    chip.appendChild(removeBtn);

    container.appendChild(chip);
  }
}

function openAttachDialog(): void {
  const input = document.createElement("input");
  input.dataset.cmd = "attach-picker";
  input.type = "file";
  input.multiple = true;
  input.setAttribute("aria-label", "Attach file");
  const exts = [...IMAGE_EXTENSIONS, ...DOCUMENT_EXTENSIONS, ...DOCX_EXTENSIONS].join(",");
  input.accept = `image/*,.${exts.split(",").join(",.")}`;
  input.onchange = async () => {
    const files = input.files;
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      try {
        await addAttachmentFromFile(file);
      } catch (e) {
        console.error(`[attachments] Failed to read ${file.name}:`, e);
      }
    }
    renderAttachmentPreviews();
  };
  input.click();
}

interface SelectionRange {
  from: number;
  to: number;
  text: string;
  selectedImageSrc?: string;
}

interface Preferences {
  aiContextInterval: number;
  aiAssistantPrompt: string;
  deselectOnDocumentClick: boolean;
  aiInterfaceLanguage: string;
  aiWritingLanguage: string;
  aiAssistantName: string;
  aiUserName: string;
  plannerEnabled: boolean;
  webSearchEnabled: boolean;
  fileSystemEnabled: boolean;
  shellExecEnabled: boolean;
}

let messages: Message[] = [];
let currentSelection: SelectionRange | null = null;
let editorViewRef: EditorView | null = null;
let highlighted: boolean = false;
let chunks: Chunk[] = [];
let selectedChunkId: string | null = null;
let documentChunksComputed: boolean = false;

const PREFERENCES_KEY = "aurawrite-preferences";
const DEFAULT_CONTEXT_INTERVAL = 30;

function getPreferences(): Preferences {
  const saved = localStorage.getItem(PREFERENCES_KEY);
  if (saved) {
    const prefs = JSON.parse(saved);
    return {
      aiContextInterval: prefs.aiContextInterval || DEFAULT_CONTEXT_INTERVAL,
      aiAssistantPrompt: prefs.aiAssistantPrompt || "",
      deselectOnDocumentClick: prefs.deselectOnDocumentClick ?? true,
      aiInterfaceLanguage: prefs.aiInterfaceLanguage || "English",
      aiWritingLanguage: prefs.aiWritingLanguage || "English",
      aiAssistantName: prefs.aiAssistantName || "Aura",
      aiUserName: prefs.aiUserName || "",
      ...toolFlagsFrom(prefs),
    };
  }
  return {
    aiContextInterval: DEFAULT_CONTEXT_INTERVAL,
    aiAssistantPrompt: "",
    deselectOnDocumentClick: true,
    aiInterfaceLanguage: "English",
    aiWritingLanguage: "English",
    aiAssistantName: "Aura",
    aiUserName: "",
    ...toolFlagsFrom({}),
  };
}

export function setupAIPanel(view: EditorView): void {
  editorViewRef = view;
  initAI();
  setupPanelEvents(view);
  setupEditorClickListener(view);
  setupEditorSelectionListener(view);
  setupChatInputResizePersistence();
  window.addEventListener("aurawrite:preferences-changed", handlePreferencesChanged);
  // Phase 1 of chat compaction: initialize the session_id on panel boot.
  // The id is generated lazily on first call and cached in localStorage.
  getCurrentSessionId();
}

const CHAT_INPUT_HEIGHT_KEY = "aurawrite-chat-input-height";
const CHAT_INPUT_MIN_HEIGHT = 60;
const CHAT_INPUT_MAX_HEIGHT_RATIO = 0.5;

function setupChatInputResizePersistence(): void {
  const ta = document.getElementById("ai-input") as HTMLTextAreaElement | null;
  const handle = document.getElementById("ai-input-resize-handle") as HTMLElement | null;
  if (!ta) return;

  const saved = localStorage.getItem(CHAT_INPUT_HEIGHT_KEY);
  if (saved) {
    const height = parseInt(saved, 10);
    if (!isNaN(height) && height > 0) {
      ta.style.height = `${height}px`;
    }
  }

  let resizeTimer: number | null = null;
  const saveHeight = () => {
    if (resizeTimer !== null) {
      window.clearTimeout(resizeTimer);
    }
    resizeTimer = window.setTimeout(() => {
      localStorage.setItem(CHAT_INPUT_HEIGHT_KEY, String(ta.offsetHeight));
    }, 250);
  };

  ta.addEventListener("mouseup", saveHeight);

  if (handle) {
    let startY = 0;
    let startHeight = 0;
    let dragging = false;

    const onMouseMove = (e: MouseEvent) => {
      if (!dragging) return;
      const delta = startY - e.clientY;
      const maxHeight = Math.floor(window.innerHeight * CHAT_INPUT_MAX_HEIGHT_RATIO);
      const newHeight = Math.max(CHAT_INPUT_MIN_HEIGHT, Math.min(maxHeight, startHeight + delta));
      ta.style.height = `${newHeight}px`;
    };

    const onMouseUp = () => {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove("dragging");
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      saveHeight();
    };

    handle.addEventListener("mousedown", (e: MouseEvent) => {
      e.preventDefault();
      dragging = true;
      startY = e.clientY;
      startHeight = ta.offsetHeight;
      handle.classList.add("dragging");
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    });
  }
}

// Track selection only while the editor is focused, so the stored value
// survives when focus moves to the AI panel.
function setupEditorSelectionListener(view: EditorView): void {
  document.addEventListener("selectionchange", () => {
    // Defer one frame so ProseMirror has time to process the event
    // (e.g. double-click word selection updates PM state asynchronously)
    requestAnimationFrame(() => {
      if (!editorViewRef) return;
      const active = document.activeElement;
      const editorFocused = active === view.dom || view.dom.contains(active);
      if (!editorFocused) return;
      currentSelection = getSelectionRange(editorViewRef);
      updateSynonymsButton();
      // Update the "Selected: ..." display in real time while the panel is open
      if (isPanelOpen("ai")) updateContextDisplay();
    });
  });
}

function updateSynonymsButton(): void {
  const btn = document.getElementById("ai-synonyms") as HTMLButtonElement | null;
  if (!btn) return;
  // Button is always enabled — works on selected text or on word at cursor.
  btn.disabled = false;
  const word = currentSelection?.text.trim().split(/\s+/)[0];
  btn.title = word
    ? `Synonyms for "${word}"`
    : "Synonyms — looks up word at cursor";
}

function setupEditorClickListener(view: EditorView): void {
  const editorEl = view.dom;
  editorEl.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target.closest(".ProseMirror")) {
      const prefs = getPreferences();
      if (prefs.deselectOnDocumentClick && highlighted) {
        const selection = getSelectionRange(view);
        if (!selection) {
          clearSelectionHighlight(view);
          currentSelection = null;
          updateContextDisplay();
        }
      }
    }
  });
}

function applySelectionHighlight(
  view: EditorView,
  selection: SelectionRange,
): void {
  clearSelectionHighlight(view);

  const flashTr = view.state.tr.setMeta(selectionHighlightPluginKey, {
    from: selection.from,
    to: selection.to,
    flash: true,
  });
  view.dispatch(flashTr);
  highlighted = true;

  setTimeout(() => {
    const steadyTr = view.state.tr.setMeta(selectionHighlightPluginKey, {
      from: selection.from,
      to: selection.to,
      flash: false,
    });
    view.dispatch(steadyTr);
  }, 600);
}

function clearSelectionHighlight(view: EditorView): void {
  const tr = view.state.tr.setMeta(selectionHighlightPluginKey, "clear");
  view.dispatch(tr);
  highlighted = false;
}

function setupPanelEvents(view: EditorView): void {
  const btnAI = document.getElementById("btn-ai");
  const aiPanel = document.getElementById("ai-panel");
  const aiClose = document.getElementById("ai-close");
  const aiNewChat = document.getElementById("ai-new-chat");
  const aiSend = document.getElementById("ai-send");
  const aiStop = document.getElementById("ai-stop");
  const aiInput = document.getElementById("ai-input") as HTMLTextAreaElement;
  const aiAttach = document.getElementById("ai-attach");

  const aiIngest = document.getElementById("ai-ingest");
  const syncIngestState = (): void => {
    const t = editorViewRef ? editorViewRef.state.doc.textContent.trim() : "";
    if (aiIngest) aiIngest.toggleAttribute("disabled", t === "");
  };
  aiIngest?.addEventListener("click", () => {
    if (!editorViewRef) return;
    const text = editorViewRef.state.doc.textContent.trim();
    if (!text) return;
    sendProgrammaticMessage(`Here is the content of the document currently in the editor, for your reference:\n\n"""\n${text}\n"""`);
  });
  syncIngestState();
  window.addEventListener("aurawrite:content-changed", syncIngestState);

  btnAI?.addEventListener("click", () => {
    if (!isPanelOpen("ai")) {
      const selection = getSelectionRange(view);
      if (selection) {
        currentSelection = selection;
        applySelectionHighlight(view, selection);
      }
      setPanelOpen("ai", true);

      if (!documentChunksComputed) {
        computeDocumentChunks();
        documentChunksComputed = true;
      }

      updateContextDisplay();
      updateChunkSelector();
      aiInput?.focus();
    } else {
      setPanelOpen("ai", false);
      if (currentSelection && editorViewRef) {
        clearSelectionHighlight(editorViewRef);
      }
      currentSelection = null;
      updateContextDisplay();
    }
  });

  // mousedown fires before focus — capture stored selection before editor loses it.
  aiPanel?.addEventListener("mousedown", (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (editorViewRef && currentSelection && !highlighted) {
      applySelectionHighlight(editorViewRef, currentSelection);
      updateContextDisplay();
    }
    // Prevent default only for non-input elements so the editor keeps its
    // DOM selection alive long enough for selectionchange to have fired.
    // But allow text selection inside AI messages.
    const isMessage = (e.target as HTMLElement).closest(".ai-message");
    if (tag !== "TEXTAREA" && tag !== "INPUT" && tag !== "SELECT" && !isMessage) {
      e.preventDefault();
    }
  });

  // When the textarea gets focus, use the stored selection (never live-read
  // the editor — it has already lost focus at this point).
  aiInput?.addEventListener("focus", () => {
    if (editorViewRef && currentSelection && !highlighted) {
      applySelectionHighlight(editorViewRef, currentSelection);
      updateContextDisplay();
    }
  });

  aiClose?.addEventListener("click", () => {
    setPanelOpen("ai", false);
    if (currentSelection && editorViewRef) {
      clearSelectionHighlight(editorViewRef);
    }
    currentSelection = null;
    updateContextDisplay();
    updateSynonymsButton();
  });

  // Nuova chat: chiude la sessione attiva e ne apre una vuota. La vecchia
  // sessione resta salvata e ritrovabile dall'AI via chat_search. Disattivato
  // durante una generazione in corso. (Carlo, 2026-06-26.)
  aiNewChat?.addEventListener("click", () => {
    if (isAIProcessing()) return;
    clearMessages();
    resetSessionId();
    updateContextDisplay();
  });

  // Synonyms button — show popup above the selected word
  const aiSynonyms = document.getElementById("ai-synonyms") as HTMLButtonElement | null;
  aiSynonyms?.addEventListener("click", () => {
    if (!editorViewRef) return;
    // Ensure the selection is highlighted before opening the popup
    if (currentSelection && !highlighted) {
      applySelectionHighlight(editorViewRef, currentSelection);
      updateContextDisplay();
    }
    showSynonymPopup(editorViewRef, currentSelection);
  });

  aiAttach?.addEventListener("click", () => {
    openAttachDialog();
  });

  aiSend?.addEventListener("click", () => {
    const text = aiInput?.value.trim();
    if (!text && pendingAttachments.length === 0) return;
    if (editorViewRef && currentSelection && !highlighted) {
      applySelectionHighlight(editorViewRef, currentSelection);
      updateContextDisplay();
    }
    sendMessage(text, [...pendingAttachments]);
  });

  aiStop?.addEventListener("click", () => {
    stopAI();
    updateStopButton();
  });

  aiInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (isAIProcessing()) return;
      const text = aiInput.value.trim();
      if (!text && pendingAttachments.length === 0) return;
      if (editorViewRef && currentSelection && !highlighted) {
        applySelectionHighlight(editorViewRef, currentSelection);
        updateContextDisplay();
      }
      sendMessage(text, [...pendingAttachments]);
    } else if (e.key === "Escape" && isAIProcessing()) {
      e.preventDefault();
      stopAI();
      updateStopButton();
    }
  });
}

function computeDocumentChunks(): void {
  if (!editorViewRef) return;

  const documentText = getEditorContent(editorViewRef);
  const documentTitle = document.title.replace(" - AuraWrite", "");
  const settings = getChunkSettings();

  chunks = splitIntoChunks(
    documentText,
    documentTitle,
    settings.tokensPerChunk,
  );
  selectedChunkId = chunks.length > 0 ? chunks[0].id : null;

  updateChunkDecorations(editorViewRef, chunks, selectedChunkId);
}

function updateChunkSelector(): void {
  const chunkSelector = document.getElementById("ai-chunk-selector");
  if (!chunkSelector) return;

  if (chunks.length <= 1) {
    chunkSelector.innerHTML = "";
    return;
  }

  const settings = getChunkSettings();
  const totalTokens = estimateTokenCount(getEditorContent(editorViewRef!));

  chunkSelector.innerHTML = `
    <div class="ai-chunk-selector">
      <div class="ai-chunk-selector__header">
        <span>Document Chunks (${chunks.length})</span>
        <span class="ai-chunk-selector__tokens">~${totalTokens} tokens</span>
      </div>
      <select id="ai-chunk-select" class="ai-chunk-selector__select">
        ${chunks
          .map(
            (c) => `
          <option value="${c.id}" ${c.id === selectedChunkId ? "selected" : ""}>
            ${c.title} (~${estimateTokenCount(c.content)} tokens)
          </option>
        `,
          )
          .join("")}
      </select>
      <div class="ai-chunk-selector__settings">
        <label>
          Max tokens per chunk:
          <input type="number" id="ai-chunk-tokens" value="${settings.tokensPerChunk}" min="1000" max="100000" step="1000" />
        </label>
        <button id="ai-chunk-apply" class="ai-chunk-selector__apply">Apply</button>
      </div>
    </div>
  `;

  document
    .getElementById("ai-chunk-select")
    ?.addEventListener("change", (e) => {
      selectedChunkId = (e.target as HTMLSelectElement).value;
      if (editorViewRef) {
        updateChunkDecorations(editorViewRef, chunks, selectedChunkId);
      }
      updateContextDisplay();
    });

  document.getElementById("ai-chunk-apply")?.addEventListener("click", () => {
    const tokensInput = document.getElementById(
      "ai-chunk-tokens",
    ) as HTMLInputElement;
    const newTokens = parseInt(tokensInput.value, 10);
    if (newTokens >= 1000 && newTokens <= 100000) {
      saveChunkSettings({ ...settings, tokensPerChunk: newTokens });
      computeDocumentChunks();
      updateChunkSelector();
    }
  });
}

function getSelectionRange(view: EditorView): SelectionRange | null {
  const sel = view.state.selection;
  const { from, to } = sel;

  const nodeSelected = (sel as { node?: import("prosemirror-model").Node }).node;
  if (nodeSelected && nodeSelected.type.name === "image") {
    const src = String(nodeSelected.attrs.src || "");
    if (src && !src.startsWith("http://") && !src.startsWith("https://") && !src.startsWith("data:")) {
      return { from, to, text: "", selectedImageSrc: src };
    }
  }

  if (sel.empty) {
    const nodeAfter = sel.$from.nodeAfter;
    if (nodeAfter && nodeAfter.type.name === "image") {
      const src = String(nodeAfter.attrs.src || "");
      if (src && !src.startsWith("http://") && !src.startsWith("https://") && !src.startsWith("data:")) {
        return { from: sel.$from.pos, to: sel.$from.pos + nodeAfter.nodeSize, text: "", selectedImageSrc: src };
      }
    }
    return null;
  }

  const text = view.state.doc.textBetween(from, to);
  if (!text.trim()) {
    const nodeAfter = sel.$from.nodeAfter;
    if (nodeAfter && nodeAfter.type.name === "image") {
      const src = String(nodeAfter.attrs.src || "");
      if (src && !src.startsWith("http://") && !src.startsWith("https://") && !src.startsWith("data:")) {
        return { from, to, text: "", selectedImageSrc: src };
      }
    }
    return null;
  }
  return { from, to, text };
}

function updateContextDisplay(): void {
  const contextEl = document.getElementById("ai-context");
  if (!contextEl) return;

  const parts: string[] = [];

  if (currentSelection) {
    if (currentSelection.selectedImageSrc) {
      const imgName = currentSelection.selectedImageSrc.split("/").pop() || "image";
      parts.push(`<div class="ai-panel__context-selection">
        <div class="ai-panel__context-label">Selected image:</div>
        <div class="ai-panel__context-text">📷 ${truncateText(imgName, 60)}</div>
        <button id="ai-clear-selection" class="ai-panel__clear-btn" title="Clear selection">✕</button>
      </div>`);
    } else if (currentSelection.text.trim()) {
      parts.push(`<div class="ai-panel__context-selection">
        <div class="ai-panel__context-label">Selected:</div>
        <div class="ai-panel__context-text">"${truncateText(currentSelection.text, 100)}"</div>
        <button id="ai-clear-selection" class="ai-panel__clear-btn" title="Clear selection">✕</button>
      </div>`);
    }
  }

  if (selectedChunkId && chunks.length > 1) {
    const chunk = chunks.find((c) => c.id === selectedChunkId);
    if (chunk) {
      parts.push(`<div class="ai-panel__context-label">Chunk:</div>
        <div class="ai-panel__context-text">${chunk.title}</div>`);
    }
  }

  if (currentProject && currentProject.id) {
    parts.push(`<div class="ai-panel__context-label">Project: ${currentProject.name}</div>`);
  }

  if (parts.length > 0) {
    contextEl.classList.add("active");
    contextEl.innerHTML = parts.join("");

    const clearBtn = document.getElementById("ai-clear-selection");
    clearBtn?.addEventListener("click", () => {
      clearCurrentSelection();
    });
  } else {
    contextEl.classList.remove("active");
    contextEl.innerHTML = "";
  }
}

function clearCurrentSelection(): void {
  if (editorViewRef && highlighted) {
    clearSelectionHighlight(editorViewRef);
  }
  currentSelection = null;
  updateContextDisplay();
  updateSynonymsButton();
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.substring(0, maxLength) + "...";
}

function getDocumentText(): string {
  if (!editorViewRef) return "";
  return getEditorContent(editorViewRef);
}

function getSelectedChunkText(): string | null {
  if (!selectedChunkId || chunks.length === 0) return null;
  const chunk = chunks.find((c) => c.id === selectedChunkId);
  return chunk?.content || null;
}

function toolCallIndicatorHtml(label: string): string {
  return `
    <span class="tool-call-indicator">
      <span class="tool-call-dots">
        <span class="dot"></span>
        <span class="dot"></span>
        <span class="dot"></span>
      </span>
      ${label}
    </span>
  `;
}

function showToolCallIndicator(): HTMLDivElement | null {
  const historyEl = document.querySelector(".ai-panel__history");
  if (!historyEl) return null;

  const indicator = document.createElement("div");
  indicator.className = "ai-message ai-message--tool-call";
  indicator.innerHTML = toolCallIndicatorHtml("Searching database...");
  historyEl.appendChild(indicator);
  historyEl.scrollTop = historyEl.scrollHeight;
  return indicator;
}

function updateToolCallIndicator(
  indicator: HTMLDivElement,
  toolNames: string[],
  iteration: number = 1,
): void {
  const iterationLabel = iteration > 1 ? ` (step ${iteration})` : "";
  indicator.innerHTML = toolCallIndicatorHtml(`Querying: ${toolNames.join(", ")}${iterationLabel}`);
}

function removeToolCallIndicator(indicator: HTMLDivElement): void {
  indicator.remove();
}
const TOOL_RESULT_ICONS: Record<string, string> = {
  plan_create: "📄",
  plan_read: "📖",
  plan_update: "✏️",
  plan_delete: "🗑️",
  plan_next: "✅",
  plan_status: "📊",
  plan_list: "📋",
  web_search: "🔍",
  web_fetch: "🌐",
  web_search_images: "🖼️",
  wiki_search: "📝",
  wiki_read: "📖",
  wiki_write: "✏️",
  wiki_list: "📋",
  wiki_ingest: "📥",
  wiki_delete: "🗑️",
  wiki_semantic_search: "🔎",
  file_read: "📂",
  file_write: "💾",
  file_list: "📁",
  file_edit: "✏️",
  ui_command: "🎛️",
};

function toolResultIcon(toolName: string): string {
  return TOOL_RESULT_ICONS[toolName] || "🧩";
}

function toolResultCardText(result: string): string {
  const cleanResult = result.replace(/\[INSTRUCTION:.*?\]\s*/, "").trim();
  return cleanResult.length > 120 ? cleanResult.slice(0, 117) + "..." : cleanResult;
}

function showToolResultCard(
  toolName: string,
  result: string,
): void {
  const historyEl = document.querySelector(".ai-panel__history");
  if (!historyEl) return;

  const card = document.createElement("div");
  card.className = "ai-message ai-message--planner-card";

  const icon = toolResultIcon(toolName);
  const displayResult = toolResultCardText(result);

  card.innerHTML = `
    <span class="planner-tool-card">
      <span class="planner-tool-card__icon">${icon}</span>
      <span class="planner-tool-card__text">${displayResult}</span>
    </span>
  `;
  historyEl.appendChild(card);
  historyEl.scrollTop = historyEl.scrollHeight;
}

/**
 * sendMessage decomposition (refactoring plan Phase 2, 2026-08-21).
 * The original ~485-line function was split into focused helpers; the
 * orchestrator below preserves the exact execution order and error paths:
 *   displayUserTurn()             — user message + input/attachments reset
 *   compactConversationIfNeeded() — pre-turn context compaction
 *   buildChatContext()            — AIContext assembly (chunk/doc, prefs, history)
 *   resolveContextAttachments()   — attachments incl. selected image
 *   sendWithTimeoutGuard()        — sendToAI + 3-minute timeout guard
 *   runToolCallingLoop()          — tool parse/execute/follow-up iterations
 *   renderFinalAssistantContent() — AURA_EDIT application + final rendering
 */
function displayUserTurn(text: string, sentAttachments: Attachment[] | undefined): void {
  const aiInput = document.getElementById("ai-input") as HTMLTextAreaElement;
  const historyEl = document.querySelector(".ai-panel__history");

  appendMessage("user", text, sentAttachments);
  if (aiInput) aiInput.value = "";

  if (sentAttachments) {
    pendingAttachments = [];
    renderAttachmentPreviews();
  }

  if (historyEl) {
    historyEl.scrollTop = historyEl.scrollHeight;
  }
}

function conversationTail(allMessages: Message[], count: number = 6): Message[] {
  const tailStart = Math.max(0, allMessages.length - count);
  return allMessages.slice(tailStart);
}

function applyCompactionSummary(
  allMessages: Message[],
  compactionResult: { summary?: string; messagesRemoved?: number },
): void {
  // Keep the tail (most recent messages) and prepend a system summary.
  const tail = conversationTail(allMessages);
  const historyEl2 = document.querySelector(".ai-panel__history");
  if (historyEl2) {
    const existingMessages = historyEl2.querySelectorAll(".ai-message");
    existingMessages.forEach((el) => el.remove());
    const notice = document.createElement("div");
    notice.className = "ai-message ai-message--system";
    notice.textContent = `[Previous context summarized — ${compactionResult.messagesRemoved} messages compacted]`;
    historyEl2.appendChild(notice);
    for (const msg of tail) {
      if (msg.role === "user" || msg.role === "assistant") {
        const msgEl = document.createElement("div");
        msgEl.className = `ai-message ai-message--${msg.role}`;
        msgEl.textContent = msg.content;
        historyEl2.appendChild(msgEl);
      }
    }
    historyEl2.scrollTop = historyEl2.scrollHeight;
  }
  // Reset in-memory messages to: [system summary] + tail
  messages.length = 0;
  messages.push({
    role: "system",
    content: `[Context summary]\n\n${compactionResult.summary}`,
    timestamp: Date.now(),
  });
  for (const msg of tail) {
    if (msg.role === "user" || msg.role === "assistant") {
      messages.push(msg);
    }
  }
  // Critical: reset the usage tracker so the ratio drops below threshold
  // (otherwise every subsequent turn would re-trigger compaction), and
  // advance the per-session counter toward MAX_COMPACTIONS_PER_SESSION.
  resetSessionUsage();
  incrementCompactionCount();
  updateContextFooter();
}

async function compactConversationIfNeeded(): Promise<void> {
  // COMPACTION: if the session is near the 65% threshold, compact BEFORE
  // building the context. This is important — previously compaction ran in the
  // finally block (after the AI had already answered), so the snapshot in
  // context.messageHistory was built from the pre-compaction messages and the
  // freed space only took effect on the NEXT turn. Running it here means this
  // very turn answers on the compacted history. Opening messages (greetings
  // etc.) are NOT pinned: only the summary + the most recent tail are kept.
  if (shouldCompact() && !wasStoppedByUser()) {
    try {
      const allMessages = getMessages();
      const compactionPromise = compactConversation(
        allMessages.filter((m) => m.role === "user" || m.role === "assistant"),
      );

      // Guard against a hanging summarization call (sendToAI under the hood).
      const compactionResult = await Promise.race([
        compactionPromise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), COMPACTION_TIMEOUT_MS)),
      ]);

      if (compactionResult && compactionResult.compacted && compactionResult.summary) {
        applyCompactionSummary(allMessages, compactionResult);
      }
    } catch (err) {
      console.warn("[compaction] Compaction failed, continuing with full history:", err);
    }
  }
}

function historyForModel(allMessages: Message[]): NonNullable<AIContext["messageHistory"]> {
  return allMessages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(0, -1)
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
      ...(m.attachments ? { attachments: m.attachments } : {}),
    }));
}

function documentContextText(
  chunkText: string | null,
  documentText: string,
): { hasDocumentContent: boolean; effectiveDocumentText: string | undefined } {
  // Se l'editor è vuoto, NON passiamo documentText: l'AI tenderebbe a
  // rispondere attingendo dalla history della chat, replicando la risposta
  // precedente. Passando undefined, l'AI sa che non c'è contesto testo
  // e si affida solo ai tool del database (se c'è un progetto aperto).
  const hasDocumentContent = documentText.trim().length > 0;
  const effectiveDocumentText = chunkText
    ? chunkText
    : hasDocumentContent
    ? documentText
    : undefined;
  return { hasDocumentContent, effectiveDocumentText };
}

function prependCompactionContext(context: AIContext): AIContext {
  const compactionContext = getCompactionSystemContext();
  if (!compactionContext) return context;
  const existingHistory = context.messageHistory || [];
  return {
    ...context,
    messageHistory: [
      { role: "user" as const, content: compactionContext },
      ...existingHistory,
    ],
  };
}

function buildChatContext(prefs: Preferences): { context: AIContext; hasDocumentContent: boolean } {
  const chunkText = getSelectedChunkText();
  const documentText = getDocumentText();
  const { hasDocumentContent, effectiveDocumentText } = documentContextText(chunkText, documentText);

  let context: AIContext = {
    selectedText: currentSelection?.text || undefined,
    documentTitle: document.title.replace(" - AuraWrite", ""),
    documentText: effectiveDocumentText,
    projectId: currentProject?.id || undefined,
    assistantName: prefs.aiAssistantName || undefined,
    userName: prefs.aiUserName || undefined,
    interfaceLanguage: prefs.aiInterfaceLanguage || undefined,
    writingLanguage: prefs.aiWritingLanguage || undefined,
    customAssistantPrompt:
      (currentProject?.chat_prompt_override || undefined) ||
      prefs.aiAssistantPrompt ||
      undefined,
    writingStyleFragment: currentProject && currentSection
      ? resolveWritingStyleFragment(currentSection, currentProject, currentDocument)
      : undefined,
    messageHistory: historyForModel(messages),
  };

  context = buildContextWithTools(context);
  context = prependCompactionContext(context);

  return { context, hasDocumentContent };
}

async function resolveContextAttachments(sentAttachments: Attachment[] | undefined): Promise<Attachment[] | undefined> {
  let selectedImageAttachment: Attachment | undefined;
  if (currentSelection?.selectedImageSrc) {
    try {
      selectedImageAttachment = await resolveImageSrcToAttachment(currentSelection.selectedImageSrc);
    } catch (e) {
      console.warn("[chat] resolveImageSrcToAttachment failed:", e);
    }
  }

  const allAttachments = [
    ...(sentAttachments || []),
    ...(selectedImageAttachment ? [selectedImageAttachment] : []),
  ];
  return allAttachments.length > 0 ? allAttachments : undefined;
}

async function sendWithTimeoutGuard(
  prompt: string,
  context: AIContext,
): Promise<{ response: import("./providers").AIResponse; timedOut: boolean }> {
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    stopAI();
  }, AI_REQUEST_TIMEOUT_MS);

  let response: import("./providers").AIResponse;
  try {
    response = await sendToAI(prompt, context);
  } finally {
    clearTimeout(timeoutId);
  }
  return { response, timedOut };
}

interface ToolLoopOutcome {
  /** Final AI content (each follow-up replaces it). May still contain tool tags when stopped mid-loop. */
  aiContent: string;
  /** True when an error/timeout/stop path already handled the UI: the caller must NOT apply AURA_EDIT. */
  exitEarly: boolean;
  hadError: boolean;
  /** Partial content worth persisting (early-exit paths). */
  contentToPersist: string | null;
}

function failToolLoop(
  placeholder: HTMLDivElement | null,
  message: string,
  aiContent: string,
  contentToPersist: string,
): ToolLoopOutcome {
  showPlaceholderError(placeholder, message);
  finishProcessing();
  return { aiContent, exitEarly: true, hadError: true, contentToPersist };
}

/**
 * Remove the command blocks (`<tool name="...">{...}</tool>`) from an answer:
 * they are the program's own request, not something the chat or the stored
 * history should show.
 *
 * ONE rule, called from the five places that used to carry their own copy of it
 * (two in `runToolCallingLoop`, three in `renderFinalAssistantContent`). The
 * five copies were byte-identical, compared on 2026-09-29, and nothing kept
 * them that way: a pattern changed in one of them would leak raw tags into the
 * chat exactly on the path where nobody looks twice.
 */
function stripToolTags(text: string): string {
  return text.replace(/<tool[^>]*>.*?<\/tool>/gs, "").trim();
}

function toolCallStatusText(toolNames: string[]): string {
  const hasWebTool = toolNames.some((n) => n.startsWith("web_"));
  const hasDbTool = toolNames.some((n) => n.startsWith("search_") || n.startsWith("get_") || n.startsWith("list_") || n === "semantic_search");
  const hasPlanTool = toolNames.some((n) => n.startsWith("plan_"));
  const hasFileTool = toolNames.some((n) => n.startsWith("file_"));
  if (hasWebTool) return "Searching the web...";
  if (hasDbTool) return "Reading project data...";
  if (hasPlanTool) return "Updating plan...";
  if (hasFileTool) return "Reading files...";
  return "Using tools...";
}

function enrichToolCallsForProject(toolCalls: ToolCall[], projectId: string | undefined): ToolCall[] {
  return toolCalls.map((call) => {
    // Planner and editor tools are not project-scoped; do not inject project_id.
    if (call.name.startsWith("plan_") || call.name.startsWith("editor_") || call.name.startsWith("ui_")) {
      return call;
    }
    return {
      ...call,
      arguments: {
        project_id: projectId,
        ...call.arguments,
      },
    };
  });
}

function toolCallProjectError(call: ToolCall, projectId: string | undefined): string | null {
  const args = call.arguments as Record<string, unknown>;
  const isGlobalTool = call.name.startsWith("plan_");
  if (isGlobalTool || args.project_id === undefined) return null;
  if (
    typeof args.project_id !== "string" ||
    args.project_id.trim() === "" ||
    (projectId && args.project_id !== projectId)
  ) {
    return (
      "Tool call refused: project_id is missing, empty, or does not match the currently open project. " +
      "This prevents leaking entities from other projects."
    );
  }
  return null;
}

function dispatchToolResultEvents(result: ToolResult, call: ToolCall): void {
  if (result.tool && result.tool.startsWith("plan_") && !result.error) {
    const planName = (call.arguments as Record<string, unknown>)?.name as string | undefined;
    window.dispatchEvent(new CustomEvent("aurawrite:plan-changed", { detail: { planName } }));
  }
  if (result.tool && result.tool.startsWith("wiki_") && !result.error) {
    window.dispatchEvent(new CustomEvent("aurawrite:wiki-changed", { detail: { tool: result.tool } }));
  }
  if (result.tool && result.tool.startsWith("web_") && !result.error) {
    const query = (call.arguments as Record<string, unknown>)?.query as string || (call.arguments as Record<string, unknown>)?.url as string || "";
    window.dispatchEvent(new CustomEvent("aurawrite:web-activity", { detail: { type: result.tool === "web_search" ? "search" : result.tool === "web_search_images" ? "images" : "fetch", query } }));
  }
}

function formatToolResultEntry(result: ToolResult): string {
  if (result.error) {
    return `\n[Error with ${result.tool}: ${result.error}]\n`;
  }
  if (typeof result.result === "string" && result.result.startsWith("[INSTRUCTION:")) {
    // Tool Result Injection pattern: pass the full result including instructions
    return `\n[Result from ${result.tool}: ${result.result}]\n`;
  }
  if (result.tool && result.tool.startsWith("plan_")) {
    return `\n[Result from ${result.tool}: ${result.result}]\n`;
  }
  return `\n[Result from ${result.tool}: ${JSON.stringify(result.result, null, 2)}]\n`;
}

function buildFollowUpPrompt(input: {
  userText: string;
  toolNames: string[];
  toolResults: ToolResult[];
  hasPlannerTools: boolean;
  hasDocumentContent: boolean;
}): string {
  if (input.hasPlannerTools && input.toolResults.every((r) => r.tool && r.tool.startsWith("plan_"))) {
    return `The user asked: "${input.userText}"

You called planner tool(s): ${input.toolNames.join(", ")}

The tool results are shown to the user in the MCP panel. Your text response must be exactly ONE brief sentence confirming what was done. Do NOT repeat any plan content, task lists, or status details. The user can see everything in the MCP panel.`;
  }
  const toolResultsText = input.toolResults.map(formatToolResultEntry).join("");
  return `The user originally asked: "${input.userText}"

You called the following tool(s):
${input.toolNames.map((n) => `- ${n}`).join("\n")}

Here are the results:
${toolResultsText}

Based on these results, provide your final response to the user's question. ${input.hasDocumentContent ? "You may also reference the document text that was provided." : ""}`;
}

async function runToolCallingLoop(
  text: string,
  context: AIContext,
  placeholder: HTMLDivElement | null,
  prefs: Preferences,
  hasDocumentContent: boolean,
  initialContent: string,
): Promise<ToolLoopOutcome> {
  let aiContent = initialContent;
  let hadError = false;
  let iteration = 0;

  while (iteration < MAX_TOOL_ITERATIONS) {
    if (wasStoppedByUser()) {
      if (placeholder) {
        placeholder.textContent = "Stopped by user.";
        placeholder.classList.add("ai-message--error");
      }
      hadError = true;
      break;
    }

    const toolCalls = parseToolCalls(aiContent);

    if (toolCalls.length === 0) {
      break;
    }

    const toolNames = toolCalls.map((tc) => tc.name);
    const indicator = showToolCallIndicator();
    if (indicator) {
      updateToolCallIndicator(indicator, toolNames, iteration + 1);
    }
    if (placeholder) {
      placeholder.textContent = toolCallStatusText(toolNames);
    }

    const enrichedToolCalls = enrichToolCallsForProject(toolCalls, context.projectId);

    const toolResults: ToolResult[] = [];
    for (const call of enrichedToolCalls) {
      const args = call.arguments as Record<string, unknown>;
      const projectError = toolCallProjectError(call, context.projectId);
      if (projectError) {
        console.warn(
          `[tools] refused call '${call.name}' with project_id=${JSON.stringify(args.project_id)} (expected ${context.projectId})`
        );
        toolResults.push({
          tool: call.name,
          result: "",
          error: projectError,
        });
        continue;
      }
      const result = await executeTool(call, {
        plannerEnabled: prefs.plannerEnabled,
        webSearchEnabled: prefs.webSearchEnabled,
        fileSystemEnabled: prefs.fileSystemEnabled,
        shellExecEnabled: prefs.shellExecEnabled,
        projectId: context.projectId,
        sessionId: getCurrentSessionId(),
        editorView: editorViewRef ?? undefined,
        selection: currentSelection ?? undefined,
      });
      toolResults.push(result);
      if (wasStoppedByUser()) break;
      if (result.tool && !result.error) {
        showToolResultCard(result.tool, String(result.result));
      }
      dispatchToolResultEvents(result, call);
    }

    const hasPlannerTools = toolResults.some((r) => r.tool && r.tool.startsWith("plan_"));
    if (indicator) {
      removeToolCallIndicator(indicator);
    }

    const cleanResponse = stripToolTags(aiContent);
    const followUpPrompt = buildFollowUpPrompt({
      userText: text,
      toolNames,
      toolResults,
      hasPlannerTools,
      hasDocumentContent,
    });

    iteration++;

    const followUpContext = { ...context };

    if (placeholder) placeholder.textContent = "Generating response...";

    const { response: followUpResponse, timedOut: followUpTimedOut } = await sendWithTimeoutGuard(followUpPrompt, followUpContext);

    if (followUpTimedOut) {
      return failToolLoop(
        placeholder,
        `${cleanResponse}\n\n[Request timed out during tool follow-up. The AI provider did not respond in time.]`,
        aiContent,
        cleanResponse || aiContent,
      );
    }

    if (wasStoppedByUser()) {
      const stoppedContent = stripToolTags(aiContent);
      return failToolLoop(
        placeholder,
        stoppedContent || "Stopped by user.",
        aiContent,
        cleanResponse || aiContent,
      );
    }

    if (followUpResponse.error) {
      return failToolLoop(
        placeholder,
        `${cleanResponse}\n\n[Tool error: ${followUpResponse.error}]`,
        aiContent,
        cleanResponse || aiContent,
      );
    }

    aiContent = followUpResponse.content;
  }

  return { aiContent, exitEarly: false, hadError, contentToPersist: null };
}

function renderWithAuraEdit(aiContent: string, cleanedContent: string, placeholder: HTMLDivElement): string {
  const editResult = applyAuraEdit(
    aiContent,
    editorViewRef!,
    currentSelection,
  );

  if (editResult.operationsApplied > 0) {
    placeholder.textContent = `✓ ${editResult.operationsApplied} edit(s) applied`;
    if (editResult.operationsFailed > 0) {
      placeholder.textContent += `, ${editResult.operationsFailed} failed`;
    }
    // For edit operations the full AI content (stripped of tool tags)
    // is what the user cares about for future RAG, not the summary line.
    return cleanedContent || aiContent;
  }
  if (editResult.error) {
    placeholder.textContent = aiContent;
    return cleanedContent || aiContent;
  }
  placeholder.textContent = cleanedContent || aiContent;
  return cleanedContent || aiContent;
}

function renderFinalAssistantContent(aiContent: string, placeholder: HTMLDivElement | null): string | null {
  if (!placeholder) return null;
  if (!aiContent) {
    placeholder.textContent = "The AI returned an empty response. Try rephrasing the question.";
    return null;
  }
  // The answer we show and the answer we store are the answer WITHOUT the
  // command blocks: computed once here, the three branches below only
  // choose what goes on screen.
  const cleanedContent = stripToolTags(aiContent);
  return renderWithAuraEdit(aiContent, cleanedContent, placeholder);
}

function persistAssistantTurn(content: string): void {
  void saveChatMessage(
    "assistant",
    content,
    undefined,
    currentProject?.id,
  );
}

async function sendMessage(text: string, attachments?: Attachment[]): Promise<void> {
  const historyEl = document.querySelector(".ai-panel__history");

  if (isAIProcessing()) {
    return;
  }

  const sentAttachments = attachments && attachments.length > 0 ? attachments : undefined;
  displayUserTurn(text, sentAttachments);

  await compactConversationIfNeeded();

  const prefs = getPreferences();
  const { context, hasDocumentContent } = buildChatContext(prefs);

  const placeholder = appendMessage("assistant", "Connecting...");
  const assistantMessage = placeholder ? messages[messages.length - 1] : null;

  let persistedAssistantContent: string | null = null;
  let hadError = false;

  try {
    clearStoppedFlag();
    setProcessing(true);
    updateStopButton();

    if (placeholder) placeholder.textContent = "Thinking...";

    const contextAttachments = await resolveContextAttachments(sentAttachments);
    const contextWithImage: AIContext = contextAttachments
      ? { ...context, attachments: contextAttachments }
      : context;

    const { response, timedOut } = await sendWithTimeoutGuard(text, contextWithImage);

    if (timedOut) {
      showPlaceholderError(
        placeholder,
        "Request timed out after 3 minutes. The AI provider did not respond in time.",
      );
      hadError = true;
      finishProcessing();
      return;
    }

    if (wasStoppedByUser()) {
      showPlaceholderError(placeholder, "Stopped by user.");
      hadError = true;
      finishProcessing();
      return;
    }

    if (placeholder) {
      if (response.error) {
        showPlaceholderError(placeholder, `Error: ${response.error}`);
        hadError = true;
        finishProcessing();
        return;
      }
    }

    if (response.content) {
      const outcome = await runToolCallingLoop(text, context, placeholder, prefs, hasDocumentContent, response.content);
      hadError = hadError || outcome.hadError;
      if (outcome.exitEarly) {
        if (outcome.contentToPersist !== null) {
          persistedAssistantContent = outcome.contentToPersist;
        }
        // Error/timeout/stop path: the loop already updated the UI; skip
        // AURA_EDIT (the finally block still runs below).
        return;
      }
      persistedAssistantContent = renderFinalAssistantContent(outcome.aiContent, placeholder);
    
    } else {
      // Empty (but non-error) response: show an explicit message instead of
      // leaving the Connecting/Thinking placeholder stuck forever.
      if (placeholder) {
        placeholder.textContent = "The AI returned an empty response. Try rephrasing the question.";
      }}
  } catch (error) {
    if (placeholder) {
      showPlaceholderError(placeholder, `Error: ${error instanceof Error ? error.message : "Unknown error"}`);
      hadError = true;
    }
  } finally {
    // Move the assistant placeholder to the END of the chat history so the
    // agent's final answer (or error/status) always appears BELOW any
    // tool-result cards (web searches, DB reads, plan updates). The placeholder
    // was created before the tool loop, so without this it stays above the
    // cards and gets scrolled out of view as they stream in.
    if (placeholder && historyEl && placeholder.parentElement === historyEl) {
      historyEl.appendChild(placeholder);
    }
    finishProcessing();
    updateContextFooter();
    // The in-memory history (used for the next turn) must carry the actual
    // answer, not the "Connecting..." placeholder created at the start.
    if (placeholder && assistantMessage) {
      assistantMessage.content =
        persistedAssistantContent ?? placeholder.textContent ?? assistantMessage.content;
    }
    // Persist the assistant turn using the actual AI content (stripped of
    // tool tags), NOT the display text. The placeholder may show a summary
    // like "✓ 2 edits applied" but the DB must store the real content for
    // future RAG search. Errors are NOT persisted — they are ephemeral.
    if (persistedAssistantContent && !hadError) {
      persistAssistantTurn(persistedAssistantContent);
    }

    // Compaction now runs BEFORE context construction at the top of sendMessage,
    // so the snapshot sent to the AI already reflects the compacted state and
    // this turn itself benefits from the freed space. Nothing to do here.
  }

  if (historyEl) {
    historyEl.scrollTop = historyEl.scrollHeight;
  }
}


function appendMessage(
  role: "user" | "assistant" | "system" | "tool_result",
  content: string,
  attachments?: Attachment[],
): HTMLDivElement | null {
  const historyEl = document.querySelector(".ai-panel__history");
  if (!historyEl) return null;

  messages.push({ role, content, timestamp: Date.now(), ...(attachments ? { attachments } : {}) });

  // Phase 1 of chat compaction: only user turns are persisted here.
  // Assistant turns are persisted by `sendMessage` in its `finally`
  // block, using the final placeholder text after the response has
  // arrived (see comment there). system/tool_result messages stay in
  // memory only — they're internal noise for the future RAG.
  if (role === "user") {
    void saveChatMessage(
      role,
      content,
      attachments,
      currentProject?.id,
    );
  }

  const msgEl = messageElement(role, content, attachments);
  historyEl.appendChild(msgEl);
  return msgEl;
}

function messageElement(
  role: "user" | "assistant" | "system" | "tool_result",
  content: string,
  attachments?: Attachment[],
): HTMLDivElement {
  const msgEl = document.createElement("div");
  msgEl.className = `ai-message ai-message--${role === "tool_result" ? "system" : role}`;

  if (attachments && attachments.length > 0) {
    const textNode = document.createElement("span");
    textNode.textContent = content;
    msgEl.appendChild(textNode);

    const previewWrap = document.createElement("div");
    previewWrap.className = "ai-message__attachments";
    for (const att of attachments) {
      if (att.kind === "image") {
        const img = document.createElement("img");
        img.src = `data:${att.mimeType};base64,${att.data}`;
        img.alt = att.filename;
        img.className = "ai-message__attachment-img";
        previewWrap.appendChild(img);
      } else {
        const chip = document.createElement("span");
        chip.className = "ai-message__attachment-doc";
        chip.textContent = `📄 ${att.filename}`;
        previewWrap.appendChild(chip);
      }
    }
    msgEl.appendChild(previewWrap);
  } else {
    msgEl.textContent = content;
  }

  return msgEl;
}

export function getMessages(): Message[] {
  return [...messages];
}

export function clearMessages(): void {
  messages = [];
  // Reset all compaction-related state so a "clear chat" starts truly fresh:
  // the token usage tracker, the per-session compaction counter, and any
  // cached summary that would otherwise be re-injected into the new session.
  resetSessionUsage();
  resetCompactionCount();
  clearCompactionSummary();
  updateContextFooter();
  const historyEl = document.querySelector(".ai-panel__history");
  if (historyEl) {
    historyEl.innerHTML = "";
  }
}

export function sendProgrammaticMessage(text: string): void {
  if (!isPanelOpen("ai")) {
    setPanelOpen("ai", true);
    if (!documentChunksComputed && editorViewRef) {
      computeDocumentChunks();
      documentChunksComputed = true;
    }
    updateContextDisplay();
    updateChunkSelector();
  }
  const aiInput = document.getElementById("ai-input") as HTMLTextAreaElement;
  if (aiInput) aiInput.value = "";
  sendMessage(text);
}

export function getCurrentSelection(): SelectionRange | null {
  return currentSelection;
}

export function getChunks(): Chunk[] {
  return [...chunks];
}

export function getSelectedChunk(): string | null {
  return selectedChunkId;
}

export function resetChatChunks(): void {
  documentChunksComputed = false;
  chunks = [];
  selectedChunkId = null;
  clearChunkDecorations(editorViewRef!);
}