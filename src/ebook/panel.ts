// Ebooks panel (F2) — the "Ebooks" tab.
//
// An ebook is not a Project: it lives in a dedicated working folder managed by
// the backend (see `src-tauri/src/ebook.rs`). This panel replicates the UX of
// the Projects panel (list, selection, back, delete with confirm, rename,
// colors) without touching the Projects code.

import { open, save } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import { closeCurrentFileIfInside } from "../editor/toolbar";
import { escapeHtml } from "../html-escape";
import { setPanelOpen, togglePanel } from "../ui/panels";
import { createColorBtn, openColorPicker } from "../editor/color-picker";
import {
  ebookListAll,
  ebookWorkDelete,
  ebookWorkDir,
  ebookWorkList,
  readEbookMeta,
  writeEbookMeta,
  importEpub,
  exportEpub,
  readFileText,
  writeFileText,
  sanitizeFolderName,
} from "./epub-io";
import { fileExtension, isOpenableFile } from "./tree";
import type { EbookEntry, EbookMeta } from "./types";
import {
  loadBinaryFile,
  pathStatus,
  readerBooksLoad,
  readerBooksSave,
  readerWorkDelete,
  readerStateLoad,
  extractReaderEpub,
} from "./reader-io";
import type { ReaderBook, ReaderBookState } from "./reader-io";
import { openReaderViewer, closeReaderViewer, isReaderViewerOpen } from "./reader-viewer";
import { showErrorToast } from "../error-boundary";

interface EbookItem {
  folder: string;
  meta: EbookMeta;
}

let ebooks: EbookItem[] = [];
let selectedFolder: string | null = null;
let selectedTree: EbookEntry[] = [];
let selectedWorkDir: string | null = null;
let openEntryAbsPath: string | null = null;

type EbookTab = "editor" | "reader";
let activeTab: EbookTab = "editor";
let readerBooks: ReaderBook[] = [];
let readerState: Record<string, ReaderBookState> = {};

function wireEbookPanelControls(): void {
  const btnEbooks = document.getElementById("btn-ebooks");
  btnEbooks?.addEventListener("click", () => {
    if (togglePanel("ebooks")) maybeShowEbookInfo();
  });

  document.getElementById("btn-ebook-import")?.addEventListener("click", () => void handleImport());
  document.getElementById("btn-ebook-export")?.addEventListener("click", () => void handleExport());
  document.getElementById("btn-ebook-audiobook")?.addEventListener("click", () => {
    const folder = selectedFolder;
    if (!folder) return;
    void import("../formats/audiobook-generator").then((m) =>
      m.exportToAudiobookGenerator({ folder })
    );
  });
  document.getElementById("btn-reader-import")?.addEventListener("click", () => void handleReaderImport());
  document.getElementById("btn-ebook-back")?.addEventListener("click", handleBack);
  document.getElementById("ebook-tab-editor")?.addEventListener("click", () => setActiveTab("editor"));
  document.getElementById("ebook-tab-reader")?.addEventListener("click", () => setActiveTab("reader"));
}

function wireEbookPanelEvents(): void {
  // Keep the active-file highlight in sync with the CodeMirror editor state.
  document.addEventListener("aurawrite:codemirror-changed", () => {
    void (async () => {
      const { getCodeFilePath } = await import("../editor/codemirror-editor");
      openEntryAbsPath = getCodeFilePath();
      if (selectedFolder) render();
    })();
  });

  // Refresh the reading summaries when the reader state changes (viewer).
  document.addEventListener("aurawrite:reader-state-changed", () => {
    void (async () => {
      readerState = await readerStateLoad();
      render();
    })();
  });
}

export function initEbookPanel(): void {
  wireEbookPanelControls();
  wireEbookPanelEvents();
  void loadEbooks();
  void loadReaderBooks();
}

function setActiveTab(tab: EbookTab): void {
  activeTab = tab;
  render();
}

/** Folder of the ebook currently selected in the Editor tab, if any. */
export function getSelectedEbookFolder(): string | null {
  return selectedFolder;
}

function handleBack(): void {
  selectedFolder = null;
  selectedTree = [];
  render();
}

/** Show the Ebooks panel and start the EPUB import flow (used by the File menu). */
export async function openEbookPanelAndImport(): Promise<void> {
  if (setPanelOpen("ebooks", true)) maybeShowEbookInfo();
  await handleImport();
}

/** Export the currently selected ebook (used by the File menu). */
export async function exportEbookFromMenu(): Promise<void> {
  await handleExport();
}

const EBOOK_INFO_KEY = "aurawrite-ebook-editor-info-seen";

function maybeShowEbookInfo(): void {
  if (localStorage.getItem(EBOOK_INFO_KEY)) return;
  showEbookInfoDialog();
}

/** First-time info dialog explaining how the Ebook Editor works. */
function showEbookInfoDialog(): void {
  const overlay = document.createElement("div");
  overlay.className = "ebook-info-overlay";
  overlay.innerHTML = `
    <div class="ebook-info-dialog">
      <h3>Ebook Editor</h3>
      <p>This panel lets you open and edit the files of an EPUB ebook.</p>
      <p>When you import an EPUB, its contents are decompressed into a working folder inside AuraWrite. You can edit the files there, in their original format. <strong>Save</strong> saves the current file to that folder. <strong>Export EPUB</strong> repacks the whole ebook into a new .epub file at a location you choose.</p>
      <p>Your original .epub file is never touched.</p>
      <label class="ebook-info-option">
        <input type="checkbox" id="ebook-info-dont-show" />
        Don't show again
      </label>
      <div class="ebook-info-buttons">
        <button class="ebook-info-ok">OK</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  overlay.querySelector(".ebook-info-ok")?.addEventListener("click", () => {
    const dontShow = (overlay.querySelector("#ebook-info-dont-show") as HTMLInputElement).checked;
    if (dontShow) localStorage.setItem(EBOOK_INFO_KEY, "1");
    overlay.remove();
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

async function loadEbooks(): Promise<void> {
  const folders = await ebookListAll();
  const items: EbookItem[] = [];
  for (const folder of folders) {
    const meta = await readEbookMeta(folder);
    items.push({ folder, meta: meta ?? { name: folder } });
  }
  ebooks = items;
  // Double-sense deletion: if the working folder disappeared, drop the item.
  if (selectedFolder && !folders.includes(selectedFolder)) {
    selectedFolder = null;
    selectedTree = [];
  }
  render();
}

function paintEbookHeader(): void {
  const btnBack = document.getElementById("btn-ebook-back") as HTMLButtonElement | null;
  const btnExport = document.getElementById("btn-ebook-export") as HTMLButtonElement | null;
  const btnImport = document.getElementById("btn-ebook-import") as HTMLButtonElement | null;
  const btnReaderImport = document.getElementById("btn-reader-import") as HTMLButtonElement | null;
  const btnAudiobook = document.getElementById("btn-ebook-audiobook") as HTMLButtonElement | null;
  const tabEditor = document.getElementById("ebook-tab-editor");
  const tabReader = document.getElementById("ebook-tab-reader");
  if (tabEditor) tabEditor.classList.toggle("ebook-tab--active", activeTab === "editor");
  if (tabReader) tabReader.classList.toggle("ebook-tab--active", activeTab === "reader");

  if (activeTab === "reader") {
    if (btnImport) btnImport.style.display = "none";
    if (btnReaderImport) btnReaderImport.style.display = "inline-flex";
    if (btnExport) btnExport.style.display = "none";
    if (btnBack) btnBack.style.display = "none";
    if (btnAudiobook) btnAudiobook.style.display = "none";
    return;
  }

  if (btnImport) btnImport.style.display = "inline-flex";
  if (btnReaderImport) btnReaderImport.style.display = "none";
  if (btnExport) btnExport.style.display = selectedFolder ? "inline-flex" : "none";
  if (btnBack) btnBack.style.display = selectedFolder ? "inline-flex" : "none";
  if (btnAudiobook) btnAudiobook.style.display = selectedFolder ? "inline-flex" : "none";
}

function render(): void {
  const container = document.getElementById("ebook-content");
  if (!container) return;
  paintEbookHeader();
  container.innerHTML = "";
  if (activeTab === "reader") {
    renderReaderList(container);
    return;
  }
  if (!selectedFolder) renderList(container);
  else renderTree(container);
}

async function loadReaderBooks(): Promise<void> {
  try {
    readerBooks = await readerBooksLoad();
  } catch (e) {
    console.error("[reader] failed to load books:", e);
    readerBooks = [];
  }
  try {
    readerState = await readerStateLoad();
  } catch (e) {
    console.error("[reader] failed to load reading state:", e);
    readerState = {};
  }
  render();
}

function renderReaderList(container: HTMLElement): void {
  container.innerHTML = "";
  if (readerBooks.length === 0) {
    container.innerHTML = `
      <div class="ebook-panel__empty">
        <p>No ebooks in Reader</p>
        <p class="hint">Click "+" to add an ebook (the original file is not copied)</p>
      </div>`;
    return;
  }
  for (const book of readerBooks) createReaderRow(book, container);
}

function readerSummaryText(state: ReaderBookState | undefined): string {
  if (state && state.chapterIndex > 0) {
    const pct = state.scrollRatio > 0 ? ` · ${Math.round(state.scrollRatio * 100)}%` : "";
    return `Chapter ${state.chapterIndex + 1}${pct}`;
  }
  if (state && state.scrollRatio > 0) {
    return `Chapter 1 · ${Math.round(state.scrollRatio * 100)}%`;
  }
  return "Not started";
}

function createReaderRow(book: ReaderBook, container: HTMLElement): void {
  const el = document.createElement("div");
  el.className = "ebook-item";
  el.style.background = book.color ?? "#252525";
  el.style.color = book.textColor ?? "#ffffff";
  el.addEventListener("click", () => void openBookInViewer(book));

  const main = document.createElement("div");
  main.className = "ebook-item__main";

  const nameEl = document.createElement("span");
  nameEl.className = "ebook-item__name";
  nameEl.textContent = book.name;
  nameEl.title = book.path;
  nameEl.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    startInlineRename(nameEl, book.name, async (newName) => {
      book.name = newName;
      await readerBooksSave(readerBooks);
      renderReaderList(container);
    });
  });
  main.appendChild(nameEl);

  const summaryEl = document.createElement("span");
  summaryEl.className = "ebook-item__summary";
  summaryEl.textContent = readerSummaryText(readerState[book.id]);
  main.appendChild(summaryEl);

  el.appendChild(main);

  if (typeof book.path !== "string") {
    summaryEl.textContent = "File not found";
    summaryEl.classList.add("ebook-item__summary--missing");
  } else {
    void pathStatus(book.path)
      .then((status) => {
        if (status !== "file") {
          summaryEl.textContent = "File not found";
          summaryEl.classList.add("ebook-item__summary--missing");
        }
      })
      .catch(() => {});
  }

  const colorBtn = createColorBtn("reader-customize");
  colorBtn.dataset.cmdKey = book.name;
  colorBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openColorPicker({
      itemType: "reader",
      itemId: book.id,
      currentName: book.name,
      currentBg: book.color,
      currentText: book.textColor,
      onSave: async (newName, bg, text) => {
        book.name = newName;
        book.color = bg;
        book.textColor = text;
        await readerBooksSave(readerBooks);
        renderReaderList(container);
      },
      onReset: async () => {
        book.color = undefined;
        book.textColor = undefined;
        await readerBooksSave(readerBooks);
        renderReaderList(container);
      },
    });
  });
  el.appendChild(colorBtn);

  const delBtn = document.createElement("button");
  // Ruolo + la riga che cancella: senza chiave, sulla seconda riga non si sa
  // quale si sta premendo.
  delBtn.dataset.cmd = "ebook-delete";
  delBtn.dataset.cmdKey = book.name;
  delBtn.className = "delete-btn";
  delBtn.textContent = "×";
  delBtn.title = "Remove from Reader";
  delBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    void handleReaderDelete(book);
  });
  el.appendChild(delBtn);

  container.appendChild(el);
}

/** Unpack the book (on the fly) and open it in the reader viewer. */
async function openBookInViewer(book: ReaderBook): Promise<void> {
  const status = await pathStatus(book.path);
  if (status !== "file") {
    showErrorToast("The ebook file is not found on disk.");
    return;
  }
  try {
    const data = await loadBinaryFile(book.path);
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    await extractReaderEpub(buffer, book.id);
    await openReaderViewer(book);
  } catch (e) {
    console.error("[reader] failed to open book:", e);
    showErrorToast("Failed to open ebook.");
  }
}

async function chooseEpubFile(): Promise<string | null> {
  const picked = await open({
    multiple: false,
    filters: [{ name: "EPUB", extensions: ["epub"] }],
  });
  if (!picked || typeof picked !== "string") return null;
  return picked;
}

function ebookBaseName(picked: string): string {
  return (picked.split(/[\\/]/).pop() ?? "ebook").replace(/\.epub$/i, "");
}

async function handleReaderImport(): Promise<void> {
  const picked = await chooseEpubFile();
  if (!picked) return;
  const base = ebookBaseName(picked);
  const book: ReaderBook = { id: `r${Date.now().toString(36)}`, path: picked, name: base || "ebook" };
  try {
    readerBooks.push(book);
    await readerBooksSave(readerBooks);
  } catch (e) {
    console.error("[reader] failed to save books:", e);
  }
  render();
}

async function handleReaderDelete(book: ReaderBook): Promise<void> {
  const ok = await showConfirmDialog(
    `Remove "${book.name}" from Reader?`,
    "The original ebook file is not deleted."
  );
  if (!ok) return;
  readerBooks = readerBooks.filter((b) => b.id !== book.id);
  await readerBooksSave(readerBooks);
  if (isReaderViewerOpen()) closeReaderViewer();
  await readerWorkDelete(book.id).catch(() => {});
  render();
}

function renderList(container: HTMLElement): void {
  container.innerHTML = "";
  if (ebooks.length === 0) {
    container.innerHTML = `
      <div class="ebook-panel__empty">
        <p>No ebooks</p>
        <p class="hint">Click "+" to import an EPUB</p>
      </div>`;
    return;
  }
  for (const item of ebooks) createEbookRow(item, container);
}

function createEbookRow(item: EbookItem, container: HTMLElement): void {
  const el = document.createElement("div");
  el.className = "ebook-item";
  el.style.background = item.meta.color ?? "#252525";
  el.style.color = item.meta.textColor ?? "#ffffff";
  el.addEventListener("click", () => void selectEbook(item.folder));

  const nameEl = document.createElement("span");
  nameEl.className = "ebook-item__name";
  nameEl.textContent = item.meta.name;
  nameEl.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    startInlineRename(nameEl, item.meta.name, async (newName) => {
      await writeEbookMeta(item.folder, { ...item.meta, name: newName });
      item.meta.name = newName;
      renderList(container);
    });
  });
  el.appendChild(nameEl);

  const colorBtn = createColorBtn("ebook-customize");
  colorBtn.dataset.cmdKey = item.meta.name;
  colorBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openColorPicker({
      itemType: "ebook",
      itemId: item.folder,
      currentName: item.meta.name,
      currentBg: item.meta.color,
      currentText: item.meta.textColor,
      onSave: async (newName, bg, text) => {
        await writeEbookMeta(item.folder, { name: newName, color: bg, textColor: text });
        item.meta.name = newName;
        item.meta.color = bg;
        item.meta.textColor = text;
        renderList(container);
      },
      onReset: async () => {
        await writeEbookMeta(item.folder, {
          name: item.meta.name,
          color: undefined,
          textColor: undefined,
        });
        item.meta.color = undefined;
        item.meta.textColor = undefined;
        renderList(container);
      },
    });
  });
  el.appendChild(colorBtn);

  const delBtn = document.createElement("button");
  // Ruolo + la riga che cancella: senza chiave, sulla seconda riga non si sa
  // quale si sta premendo.
  delBtn.dataset.cmd = "ebook-delete";
  delBtn.dataset.cmdKey = item.meta.name;
  delBtn.className = "delete-btn";
  delBtn.textContent = "×";
  delBtn.title = "Delete ebook";
  delBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    void handleDelete(item);
  });
  el.appendChild(delBtn);

  container.appendChild(el);
}

async function selectEbook(folder: string): Promise<void> {
  selectedFolder = folder;
  selectedTree = await ebookWorkList(folder);
  selectedWorkDir = await ebookWorkDir(folder);
  render();
}

function renderTree(container: HTMLElement): void {
  container.innerHTML = "";
  const header = document.createElement("div");
  header.className = "ebook-panel__list-header";
  header.innerHTML = `<span class="ebook-panel__list-title">${escapeHtml(selectedFolder ?? "")}</span>`;
  container.appendChild(header);

  const ul = document.createElement("div");
  ul.className = "ebook-tree";
  for (const entry of selectedTree) renderEntry(entry, ul, 0);
  container.appendChild(ul);
}

function isActiveEntry(entry: EbookEntry): boolean {
  if (!selectedWorkDir || !openEntryAbsPath) return false;
  const norm = (p: string) => p.replace(/\\/g, "/");
  return norm(openEntryAbsPath) === norm(`${selectedWorkDir}/${entry.relative_path}`);
}

function createEntryRow(entry: EbookEntry, depth: number): HTMLElement {
  const row = document.createElement("div");
  row.className = entry.is_dir
    ? "ebook-tree__row ebook-tree__row--dir"
    : "ebook-tree__row ebook-tree__row--file";
  row.style.paddingLeft = `${12 + depth * 16}px`;
  row.textContent = `${entry.is_dir ? "📁" : "📄"} ${entry.name}`;

  if (!entry.is_dir && isOpenableFile(entry)) {
    row.classList.add("ebook-tree__row--openable");
    row.addEventListener("click", () => void openEntry(entry));
  }

  // Highlight the row of the file currently open in CodeMirror.
  if (isActiveEntry(entry)) row.classList.add("ebook-tree__row--active");
  return row;
}

function renderEntry(entry: EbookEntry, parent: HTMLElement, depth: number): void {
  parent.appendChild(createEntryRow(entry, depth));
  if (entry.is_dir) {
    for (const child of entry.children) renderEntry(child, parent, depth + 1);
  }
}

async function openEntry(entry: EbookEntry): Promise<void> {
  if (!selectedFolder) return;
  const workDir = await ebookWorkDir(selectedFolder);
  const absPath = `${workDir}/${entry.relative_path}`;
  const ext = fileExtension(entry.relative_path);

  const { openFileInCodeMirror } = await import("../editor/codemirror-editor");
  const content = await readFileText(absPath);
  openFileInCodeMirror(absPath, content, ext, async (path, newContent) => {
    await writeFileText(path, newContent);
  });
  openEntryAbsPath = absPath;
  render();
}

async function handleImport(): Promise<void> {
  const picked = await chooseEpubFile();
  if (!picked) return;
  try {
    const data = await readFile(picked);
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    const base = ebookBaseName(picked);
    const baseFolder = sanitizeFolderName(base) || "ebook";

    const existing = new Set(await ebookListAll());
    let folder = baseFolder;
    let n = 2;
    while (existing.has(folder)) {
      folder = `${baseFolder}_${n}`;
      n++;
    }

    const result = await importEpub(buffer, folder);
    await loadEbooks();
    await selectEbook(result.folder);
  } catch (e) {
    console.error("[ebooks] import failed:", e);
    showErrorToast("Failed to import EPUB.");
  }
}

async function handleExport(): Promise<void> {
  if (!selectedFolder) return;
  const dest = await save({
    defaultPath: `${selectedFolder}.epub`,
    filters: [{ name: "EPUB", extensions: ["epub"] }],
  });
  if (!dest) return;
  try {
    await exportEpub(selectedFolder, dest);
    showErrorToast("EPUB exported.");
  } catch (e) {
    console.error("[ebooks] export failed:", e);
    showErrorToast("Failed to export EPUB.");
  }
}

async function closeEditorsInWorkDir(workDir: string): Promise<void> {
  const { isCodeMirrorActive, getCodeFilePath, closeCodeMirror } = await import(
    "../editor/codemirror-editor"
  );
  if (isCodeMirrorActive()) {
    const norm = (p: string) => p.replace(/\\/g, "/");
    const codePath = getCodeFilePath();
    if (codePath && norm(codePath).startsWith(norm(workDir))) {
      closeCodeMirror();
    }
  }
  await closeCurrentFileIfInside(workDir);
}

async function handleDelete(item: EbookItem): Promise<void> {
  const ok = await showConfirmDialog(
    `Delete ebook "${item.meta.name}"?`,
    "This will delete its working folder."
  );
  if (!ok) return;
  try {
    const workDir = await ebookWorkDir(item.folder);
    await closeEditorsInWorkDir(workDir);
    await ebookWorkDelete(item.folder);
    if (selectedFolder === item.folder) {
      selectedFolder = null;
      selectedTree = [];
    }
    await loadEbooks();
  } catch (e) {
    console.error("[ebooks] delete failed:", e);
  }
}

/**
 * Custom confirm dialog (same pattern as the Projects panel). Uses an overlay
 * so the confirmation is always shown before any destructive action and
 * cancelling really prevents it. `window.confirm` is unreliable in Tauri.
 */
function showConfirmDialog(title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "save-dialog-overlay";
    overlay.innerHTML = `
      <div class="save-dialog">
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(message)}</p>
        <div class="save-dialog-buttons">
          <button class="save-dialog-btn" data-action="cancel">Cancel</button>
          <button class="save-dialog-btn danger" data-action="confirm">Delete</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    overlay.querySelectorAll(".save-dialog-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = btn.getAttribute("data-action");
        overlay.remove();
        resolve(action === "confirm");
      });
    });

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) {
        overlay.remove();
        resolve(false);
      }
    });

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        overlay.remove();
        resolve(false);
        document.removeEventListener("keydown", handleEscape);
      }
    };
    document.addEventListener("keydown", handleEscape);
  });
}

function startInlineRename(
  el: HTMLElement,
  current: string,
  onSave: (name: string) => Promise<void>
): void {
  const input = document.createElement("input");
  input.dataset.cmd = "ebook-rename";
  input.dataset.cmdKey = current;
  input.type = "text";
  input.value = current;
  input.className = "inline-rename-input";
  input.setAttribute("aria-label", "Rename");
  el.textContent = "";
  el.appendChild(input);
  input.focus();
  input.select();

  const finish = () => {
    const value = input.value.trim();
    if (value && value !== current) void onSave(value);
    else el.textContent = current;
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      finish();
    }
    if (e.key === "Escape") el.textContent = current;
  });
  input.addEventListener("blur", finish);
}

