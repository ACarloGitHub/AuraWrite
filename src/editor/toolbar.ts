import { undo, redo } from "prosemirror-history";
import { toggleMark, wrapIn, lift, setBlockType } from "prosemirror-commands";
import type { EditorView } from "prosemirror-view";
import { TextSelection } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import type { NodeType } from "prosemirror-model";

import { toMarkdown, toMarkdownWithRewrites, fromMarkdown } from "../formats/markdown";
import { toPlainText, fromPlainText } from "../formats/txt";
import { toHTML } from "../formats/html";
import { IMAGE_EXTENSIONS, getImageMimeType } from "./image-uploader";
import { toDocx, fromDocx, Packer } from "../formats/docx";
import { setLoading as setLoadingState, isLoading as isLoadingState } from "../loading-state";
import { schema } from "./editor";
import { openLinkPopover } from "./link-plugin";
import { toggleTableDropdown, setupTableToolbar, hideDropdown as hideTableDropdown } from "./table-toolbar";
import { setupTableMenu, syncTableMenu } from "./table-menu";
import { isInTable } from "prosemirror-tables";
import { insertImageFromFile, getSelectedImage, setImageAspectLocked, setImageWidth, setImageHeight } from "./image-commands";
import { getSelectedElement } from "./element-commands";
import { ELEMENT_KINDS, elementTypeOf } from "./element-types";
import { applyDocumentJson, installDocument, installEmptyDocument } from "./document-loader";
import { effectiveDocumentLanguage, withDocumentLanguage } from "./document-language";
import { setupParagraphSpacing, syncParagraphSpacingInputs } from "./paragraph-spacing";
import { setupParagraphIndent, syncParagraphIndentInputs } from "./paragraph-indent";
import { getTabsMode, setTabsMode, setupParagraphTabs, syncParagraphTabsInputs } from "./paragraph-tabs";
import { setupFormattingMarks } from "./formatting-marks";
import { setupDropCapPanel, syncDropCapInputs } from "./drop-cap";
import { setupFieldPanel } from "./field-panel";
import { closeOnEscape, setSecondaryRowOpen } from "./secondary-bar";
import { setupRibbon, isCommandRow } from "./ribbon";
import { writeDocumentCrumbs } from "./doc-crumbs";

/** The document as it is saved: its content plus the language it declares. */
function currentDocumentJson(): string {
  return JSON.stringify(
    withDocumentLanguage(editorView.state.doc.toJSON() as Record<string, unknown>),
  );
}
import { freeElementWidth, freeLeftPx, parseFreeSpec } from "./free-layout";
import { textColumn } from "./free-style";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { showErrorToast, showInfoToast } from "../error-boundary";
import { getCassieMode, setCassieMode, getCassiePagedMode } from "./pagination-state";
import { toggleCassiePagedMode } from "./editor";
import { placeRowPanel } from "./row-panel";
import {
  currentProject,
  currentDocument,
  handleSaveToDatabase as saveProjectToDb,
  handleIndexDocument as indexSingleDocument,
  handleIndexProject as indexEntireProject,
} from "./project-panel";

let editorView: EditorView;

interface DocumentState {
  path: string | null;
  format: string | null;
  isDirty: boolean;
  lastSavedContent: string | null;
}

let documentState: DocumentState = {
  path: null,
  format: null,
  isDirty: false,
  lastSavedContent: null,
};

let incrementalTimer: ReturnType<typeof globalThis.setInterval> | null = null;

async function openImagePicker(view: EditorView): Promise<void> {
  try {
    const selected = await openDialog({
      multiple: false,
      filters: [
        {
          name: "Images",
          extensions: [...IMAGE_EXTENSIONS],
        },
      ],
    });
    if (!selected || typeof selected !== "string") return;
    const fileName = selected.split(/[\\/]/).pop() || "image";
    const base64 = await invoke<string>("load_binary_file", { path: selected });
    const mime = getImageMimeType(fileName);
    const fakeFile = makeFileLike(fileName, mime, base64);
    await insertImageFromFile(view, fakeFile);
  } catch (e) {
    console.error("[image] openImagePicker failed:", e);
  }
}

function makeFileLike(name: string, type: string, base64: string): File {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type });
  return new File([blob], name, { type });
}

export function setupToolbar(view: EditorView): void {
  editorView = view;

  setupUndoRedoButtons();
  setupFormattingButtons();
  setupHeadingControl();
  setupListControls();
  setupDecorControls();
  setupAlignmentControls();
  void setupStyleControls();
  setupTopLevelButtons();
  setupWidthControl();
  setupParagraphSpacing(() => editorView);
  setupParagraphIndent(() => editorView);
  setupParagraphTabs(() => editorView);
  setupTabsButton();
  setupRibbon();
  setupContextClose();
  setupFormattingMarks(editorView);
  setupFieldPanel(editorView);
  setupDropCapPanel(editorView);
  setupDirtyTracking();
  loadPreferences();
  updateDocumentTitleBar();
  setupOverflowMenu();
}

/**
 * E3: the Tabs button of the first bar. It is not a dropdown — it lights the
 * second bar's Tabs section (the strip, the exact fields, the × to close it),
 * and asking the secondary bar to sync again decides whether the bar stays.
 */
/**
 * La × della riga contestuale: chiudere l'ispezione vuol dire togliere la selezione
 * dell'oggetto. La riga non si spegne a forza, perché il prossimo movimento del cursore la
 * riaccenderebbe: si toglie la ragione per cui è accesa.
 */
function setupContextClose(): void {
  document.getElementById("context-close")?.addEventListener("click", () => {
    const { state, view } = { state: editorView.state, view: editorView };
    const tr = state.tr.setSelection(TextSelection.near(state.doc.resolve(state.selection.from > 0 ? state.selection.from : 0)));
    view.dispatch(tr);
    setTabsMode(false);
    syncSecondaryToolbar(view);
    view.focus();
  });
}

function setupTabsButton(): void {
  const closeTabs = (): void => {
    setTabsMode(false);
    syncSecondaryToolbar(editorView);
    editorView.focus();
  };
  document.getElementById("btn-tabs")?.addEventListener("click", () => {
    setTabsMode(!getTabsMode());
    syncSecondaryToolbar(editorView);
  });
  document.getElementById("btn-tab-close")?.addEventListener("click", closeTabs);
  // The same Esc as every other row and section of the secondary bar.
  closeOnEscape("tab-controls", "btn-tabs", () => {
    if (getTabsMode()) closeTabs();
  });
}

function setupDirtyTracking(): void {
  editorView.setProps({
    dispatchTransaction(transaction: Transaction) {
      const newState = editorView.state.apply(transaction);
      editorView.updateState(newState);

      if (transaction.docChanged) {
        const isLoading = isLoadingState();
        const newContent = currentDocumentJson();
        if (documentState.lastSavedContent !== newContent) {
          documentState.isDirty = true;
          updateWindowTitle();
          updateDocumentDirtyMark();

          if (!isLoading) {
            window.dispatchEvent(new CustomEvent("aurawrite:content-changed", {
              detail: { content: newContent }
            }));
          }
        }
      }

      updateAlignMenuSelection();
    },
  });
  updateAlignMenuSelection();

  // The document's language is part of the document but not of its text: a
  // change is still an unsaved change, even when no cell had a number to rewrite.
  window.addEventListener("aurawrite:document-language-changed", () => {
    documentState.isDirty = true;
    updateWindowTitle();
    updateDocumentDirtyMark();
    window.dispatchEvent(new CustomEvent("aurawrite:content-changed"));
  });
}

function updateWindowTitle(): void {
  const title = documentState.path
    ? documentState.path.split(/[/\\]/).pop() || "Untitled"
    : "Untitled";
  document.title = documentState.isDirty
    ? `${title} * - AuraWrite`
    : `${title} - AuraWrite`;
}

/**
 * Only the "modified" asterisk after the title (`#document-title.dirty`, the
 * ` *` of styles/03-window.css), never the text.
 *
 * Every content change reaches this line, and the text of the label belongs to
 * one of two memories that ignore each other: the file (File menu) or the
 * project document (refreshTitleBar). Writing the text here meant that opening
 * a project document showed `Progetto / Sezione / Documento` and the first
 * keystroke replaced it with `Untitled` - or with the name of a file opened
 * earlier in the session - for the rest of the writing.
 */
function updateDocumentDirtyMark(): void {
  const titleEl = document.getElementById("document-title");
  if (titleEl) titleEl.classList.toggle("dirty", documentState.isDirty);
  const saved = document.getElementById("doc-saved");
  if (saved) saved.textContent = documentState.isDirty ? "unsaved" : "saved";
}

/**
 * The label as the FILE sees it: the name of the open file, or `Untitled`.
 * Called only by file events (open, save with name, File > New, closing a file)
 * and once at start-up; typing no longer goes through here.
 */
function updateDocumentTitleBar(): void {
  const titleEl = document.getElementById("document-title");
  const formatEl = document.getElementById("document-format");

  if (!titleEl || !formatEl) return;

  const title = documentState.path
    ? documentState.path.split(/[/\\]/).pop() || "Untitled"
    : "Untitled";

  titleEl.textContent = title;
  updateDocumentDirtyMark();
  // Le briciole sopra il foglio dicono lo stesso documento del titolo: la stessa
  // funzione che usa il pannello Projects, così la riga segue sempre il documento
  // aperto (difetto 7). Un file aperto dal disco non ha progetto né sezione: c'è solo lui.
  writeDocumentCrumbs(documentState.path ? [title] : null);

  const formatNames: Record<string, string> = {
    json: "JSON",
    md: "Markdown",
    txt: "Plain Text",
    html: "HTML",
    docx: "Word Document",
  };
  formatEl.textContent = documentState.format
    ? formatNames[documentState.format] || documentState.format
    : "";
}

function markSaved(content: string, path: string, format: string): void {
  documentState.lastSavedContent = content;
  documentState.path = path;
  documentState.format = format;
  documentState.isDirty = false;
  updateWindowTitle();
  updateDocumentTitleBar();
}

function loadPreferences(): void {
  const prefs = localStorage.getItem("aurawrite-preferences");
  if (prefs) {
    try {
      const p = JSON.parse(prefs);
      if (p.incrementalEnabled) {
        startIncrementalSave(p.incrementalMax || 10);
      }
    } catch {
      // Ignore preference parse errors
    }
  }
}

function startIncrementalSave(_maxSaves: number): void {
  if (incrementalTimer) clearInterval(incrementalTimer);
  incrementalTimer = setInterval(() => {
    if (documentState.isDirty && documentState.path) {
      saveIncremental();
    }
  }, 30000);
}

async function saveIncremental(): Promise<void> {
  console.log("Incremental save triggered (placeholder for DB integration)");
}

function setupTopLevelButtons(): void {
  const fileMenuBtn = document.getElementById("btn-file-menu");
  const fileMenu = document.getElementById("file-menu");

  fileMenuBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (fileMenu?.classList.contains("hidden")) {
      positionDropdown(fileMenuBtn as HTMLElement, fileMenu);
      fileMenu?.classList.remove("hidden");
    } else {
      fileMenu?.classList.add("hidden");
    }
  });

  // Gli altri menu della riga: si aprono come quello di File, e ogni voce RIMANDA al
  // controllo vero della barra invece di duplicarne il cablaggio (una sola fonte per
  // comando). Un `data-proxy` che non trova il suo controllo non fa niente, e si vede.
  document.querySelectorAll<HTMLElement>(".menu-row [id$='-menu-group']").forEach((group) => {
    if (group.id === "file-dropdown") return;
    const trigger = group.querySelector<HTMLButtonElement>(".menu-row__word");
    const menu = group.querySelector<HTMLElement>(".dropdown-menu");
    if (!trigger || !menu) return;

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const eraAperto = !menu.classList.contains("hidden");
      document.querySelectorAll(".menu-row .dropdown-menu").forEach((other) => {
        other.classList.add("hidden");
      });
      if (!eraAperto) {
        positionDropdown(trigger, menu);
        menu.classList.remove("hidden");
      }
    });

  });

  // Un solo gestore per ogni `data-proxy`, dentro i menu e nel nastro: la voce preme il
  // comando vero. Chi non trova il suo controllo non fa niente, e si vede subito.
  document.addEventListener("click", (event) => {
    const item = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-proxy]");
    if (!item) return;
    event.preventDefault();
    document.querySelectorAll(".menu-row .dropdown-menu").forEach((menu) => {
      menu.classList.add("hidden");
    });
    document.querySelector<HTMLElement>(item.dataset.proxy ?? "")?.click();
  });

  document.addEventListener("click", (e) => {
    const dentro = (e.target as HTMLElement | null)?.closest(".menu-row");
    if (dentro) return;
    document.querySelectorAll(".menu-row .dropdown-menu").forEach((menu) => {
      menu.classList.add("hidden");
    });
  });

  fileMenu?.querySelectorAll(".dropdown-item").forEach((item) => {
    item.addEventListener("click", () => {
      const action = (item as HTMLElement).dataset.action;
      fileMenu?.classList.add("hidden");
      switch (action) {
        case "new":
          handleNew();
          break;
        case "save":
          handleSave();
          break;
        case "save-as":
          handleSaveAs();
          break;
        case "open":
          handleOpen();
          break;
        case "import-epub":
          void importEbookFromMenu();
          break;
        case "export":
          handleExport();
          break;
        case "export-project":
          handleExportProject();
          break;
        case "export-epub":
          void exportEbookFromMenu();
          break;
        case "export-ebook":
          void exportProjectEbookFromMenu();
          break;
        case "export-audiobook":
          void exportToAudiobookGeneratorFromMenu();
          break;
        case "save-project":
          handleSaveProject();
          break;
        case "print-preview":
          void handlePrintPreview();
          break;
        case "print":
          void handlePrintNow();
          break;
        case "index":
          handleIndexDocument();
          break;
        case "index-create":
          handleIndexAndCreateEntities();
          break;
      }
    });
  });

  document.addEventListener("click", () => {
    fileMenu?.classList.add("hidden");
  });

  const btnPrint = document.getElementById("btn-print");
  btnPrint?.addEventListener("click", () => {
    void handlePrintNow();
  });
}

/**
 * F1.5: "Print" goes straight to the system print dialog printing OUR
 * paginated document (never the app UI). Code mode has no paginated doc,
 * so it keeps the plain browser print.
 */
async function handlePrintNow(): Promise<void> {
  const { isCodeMirrorActive } = await import("./codemirror-editor");
  if (isCodeMirrorActive()) {
    window.print();
    return;
  }
  const { printDocumentNow } = await import("./print-preview");
  await printDocumentNow(editorView);
}

/** F1.5: opens the sibling print-preview window (view + zoom + print). */
async function handlePrintPreview(): Promise<void> {
  const { isCodeMirrorActive } = await import("./codemirror-editor");
  if (isCodeMirrorActive()) return;
  const { openPrintPreview } = await import("./print-preview");
  await openPrintPreview(editorView);
}

async function handleNew(): Promise<void> {
  const { closeCodeMirror } = await import("./codemirror-editor");
  closeCodeMirror();
  if (documentState.isDirty) {
    const { confirm } = await import("@tauri-apps/plugin-dialog");
    const ok = await confirm(
      "Ci sono modifiche non salvate. Vuoi davvero creare un nuovo documento? Le modifiche verranno perse.",
      { title: "AuraWrite", kind: "warning", okLabel: "Crea nuovo", cancelLabel: "Annulla" }
    );
    if (!ok) return;
  }

  setLoadingState(true);

  // File > New goes through the same door as an open: the empty document is
  // installed, and the space the free elements reserve is asked for again.
  installEmptyDocument(editorView);

  documentState.path = null;
  documentState.format = null;
  documentState.isDirty = false;
  documentState.lastSavedContent = currentDocumentJson();
  updateWindowTitle();
  updateDocumentTitleBar();

  setLoadingState(false);

  const { showToast } = await import("../error-boundary");
  showToast("New document created", "success", 2500);
}

async function handleSave(): Promise<void> {
  const { isCodeMirrorActive, saveCodeFile } = await import("./codemirror-editor");
  if (isCodeMirrorActive()) {
    await saveCodeFile();
    return;
  }

  if (documentState.path && !documentState.isDirty) {
    return;
  }

  if (documentState.path && documentState.format) {
    await saveToPath(documentState.path, documentState.format);
  } else {
    await handleSaveAs();
  }
}

async function handleSaveAs(): Promise<void> {
  const { isCodeMirrorActive, getCodeContent, getCodeFilePath } = await import(
    "./codemirror-editor"
  );
  if (isCodeMirrorActive()) {
    const content = getCodeContent();
    const currentPath = getCodeFilePath();
    if (content === null) return;
    const base = currentPath ? currentPath.split(/[\\/]/).pop() ?? "file" : "file";
    const { CODEMIRROR_FILTERS } = await import("./codemirror-languages");
    const path = await getFilePath({ save: true, filters: CODEMIRROR_FILTERS, defaultPath: base });
    if (!path) return;
    await saveFile(path, "txt", content);
    return;
  }

  const filters = [
    { name: "ProseMirror JSON", extensions: ["json"] },
    { name: "Markdown", extensions: ["md"] },
    { name: "HTML", extensions: ["html", "htm"] },
    { name: "Plain Text", extensions: ["txt"] },
    { name: "Word Document", extensions: ["docx"] },
  ];

  const path = await getFilePath({
    save: true,
    filters,
    defaultPath: "untitled.json",
  });

  if (!path) return;

  const format = path.split(".").pop() || "json";
  await saveToPath(path, format);
}

async function saveToPath(path: string, format: string): Promise<void> {
  const content = await getContentByFormat(format);
  await saveFile(path, format, content);
  markSaved(content, path, format);
}

async function getContentByFormat(format: string): Promise<string> {
  switch (format) {
    case "json":
      return JSON.stringify(
        withDocumentLanguage(editorView.state.doc.toJSON() as Record<string, unknown>),
        null,
        2,
      );
    case "md":
    case "markdown":
      return toMarkdown(editorView.state.doc);
    case "txt":
      return toPlainText(editorView.state.doc);
    case "html":
      return await toHTML(editorView.state.doc, { language: effectiveDocumentLanguage() });
    case "docx":
      return await docxToBase64(editorView.state.doc);
    default:
      return JSON.stringify(
        withDocumentLanguage(editorView.state.doc.toJSON() as Record<string, unknown>),
        null,
        2,
      );
  }
}

async function docxToBase64(doc: unknown): Promise<string> {
  const docxDoc = await toDocx(doc);
  return await Packer.toBase64String(docxDoc);
}

async function saveFile(
  path: string,
  format: string,
  content: string,
): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");

  if (format === "docx") {
    await invoke("save_binary_file", { path, base64Content: content });
  } else {
    await invoke("save_document", { path, content });
  }
}

async function handleOpen(): Promise<void> {
  const { closeCodeMirror } = await import("./codemirror-editor");
  closeCodeMirror();
  const filters = [
    { name: "Tutti i files supportati", extensions: ["json", "md", "txt", "html", "htm", "docx"] },
    { name: "AuraWrite JSON", extensions: ["json"] },
    { name: "Markdown", extensions: ["md"] },
    { name: "Word Document", extensions: ["docx"] },
    { name: "HTML", extensions: ["html", "htm"] },
    { name: "Plain Text", extensions: ["txt"] },
    { name: "Tutti i files", extensions: ["*"] },
  ];

  const path = await getFilePath({
    filters,
  });

  if (!path) return;

  const ext = path.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "json":
      await openJSON(path);
      break;
    case "md":
      await openMarkdown(path);
      break;
    case "docx":
      await openDOCX(path);
      break;
    case "txt":
      await openTXT(path);
      break;
    case "html":
    case "htm":
      await openHTML(path);
      break;
    default:
      alert(`Unsupported file format: .${ext || "unknown"}`);
  }
}

export async function openJSON(path: string): Promise<void> {
  const content = await loadFile(path);
  // The same text shape the project panel stores: the same door, no second copy
  // of the sequence (the migration and the re-measure live in the door).
  applyDocumentJson(editorView, content);
  markSaved(content, path, "json");
}

export async function openMarkdown(path: string): Promise<void> {
  const content = await loadFile(path);
  const json = fromMarkdown(content);

  const { Node } = await import("prosemirror-model");

  installDocument(editorView, Node.fromJSON(schema, json));
  markSaved(JSON.stringify(json), path, "md");
}

export async function openDOCX(path: string): Promise<void> {
  try {
    const arrayBuffer = await loadBinaryFile(path);
    const html = await fromDocx(arrayBuffer);

    const { parseHTML } = await import("./editor");

    installDocument(editorView, parseHTML(html));

    markSaved(JSON.stringify(editorView.state.doc.toJSON()), path, "docx");
  } catch (e) {
    console.error("DOCX import failed:", e);
    alert("Failed to import DOCX.");
  }
}

export async function openTXT(path: string): Promise<void> {
  const content = await loadFile(path);
  const json = fromPlainText(content);

  const { Node } = await import("prosemirror-model");

  installDocument(editorView, Node.fromJSON(schema, json));
  markSaved(JSON.stringify(json), path, "txt");
}

export async function openHTML(path: string, preprocess?: (html: string) => string): Promise<void> {
  try {
    const raw = await loadFile(path);
    const content = preprocess ? preprocess(raw) : raw;

    const { parseHTML } = await import("./editor");

    installDocument(editorView, parseHTML(content));

    markSaved(JSON.stringify(editorView.state.doc.toJSON()), path, "html");
  } catch (e) {
    console.error("HTML import failed:", e);
    alert("Failed to import HTML.");
  }
}

async function importEbookFromMenu(): Promise<void> {
  const { openEbookPanelAndImport } = await import("../ebook/panel");
  await openEbookPanelAndImport();
}

async function exportEbookFromMenu(): Promise<void> {
  const { exportEbookFromMenu: exportFromPanel } = await import("../ebook/panel");
  await exportFromPanel();
}

async function exportProjectEbookFromMenu(): Promise<void> {
  const { getCurrentProject } = await import("./project-panel");
  const project = getCurrentProject();
  if (!project) {
    alert("No project selected. Open a project from the Projects panel first.");
    return;
  }
  const { openExportEbookDialog } = await import("./export-ebook-dialog");
  await openExportEbookDialog(project.id);
}

async function exportToAudiobookGeneratorFromMenu(): Promise<void> {
  const { exportToAudiobookGenerator } = await import("../formats/audiobook-generator");
  await exportToAudiobookGenerator();
}

/**
 * If the currently open file lives inside `baseDir` (normalized path prefix),
 * clear the editor and reset the document state (used when an ebook working
 * folder is deleted). Returns whether a file was closed.
 */
export async function closeCurrentFileIfInside(baseDir: string): Promise<boolean> {
  if (!documentState.path) return false;
  const normalize = (p: string): string => p.replace(/\\/g, "/");
  const path = normalize(documentState.path);
  const base = normalize(baseDir);
  if (!path.startsWith(base)) return false;

  // Closing the file is an install too: the empty page must be measured again,
  // not left holding the reservations of the document that just went away.
  installEmptyDocument(editorView);

  documentState.path = null;
  documentState.format = null;
  documentState.isDirty = false;
  documentState.lastSavedContent = currentDocumentJson();
  updateWindowTitle();
  updateDocumentTitleBar();
  return true;
}

async function handleExport(): Promise<void> {
  const filters = [
    { name: "Markdown", extensions: ["md"] },
    { name: "HTML", extensions: ["html", "htm"] },
    { name: "Word Document", extensions: ["docx"] },
    { name: "Plain Text", extensions: ["txt"] },
    { name: "AuraWrite JSON", extensions: ["json"] },
  ];

  const path = await getFilePath({
    save: true,
    filters,
    defaultPath: "document.md",
  });

  if (!path) return;

  const ext = path.split(".").pop()?.toLowerCase();

  // Special path for Markdown: also copy images to a sibling _attachments
  // folder so the exported .md is self-contained.
  if (ext === "md" || ext === "markdown") {
    await handleExportMarkdownSingle(path);
    return;
  }

  const content = await getContentByFormat(ext || "md");
  await saveFile(path, ext || "md", content);
}

/**
 * Export a single document as a standalone .md file with images copied to a
 * sibling <doc-name>_attachments/ folder. Emits:
 *   <user-path>/my-doc.md
 *   <user-path>/my-doc_attachments/1781-foo.png
 *   <user-path>/my-doc_attachments/1782-bar.jpg
 * The .md uses relative paths to those copied images:
 *   ![alt](my-doc_attachments/1781-foo.png)
 *
 * This way the .md file is self-contained and can be opened standalone in
 * Obsidian, VS Code, or any markdown viewer.
 */
async function handleExportMarkdownSingle(mdPath: string): Promise<void> {
  const doc = editorView.state.doc;
  const docTitle =
    (typeof doc.firstChild?.attrs?.title === "string" && doc.firstChild.attrs.title) ||
    basenameWithoutExt(mdPath) ||
    "document";
  const safeDocTitle = sanitizeFilenameLocal(docTitle);
  const baseDir = dirnameLocal(mdPath);
  const attachmentsDir = joinPathLocal(baseDir, `${safeDocTitle}_attachments`);

  // Create the attachments dir up front
  try {
    await invoke("vault_create_dir", { path: attachmentsDir });
  } catch (e) {
    showErrorToast(
      `Could not create attachments folder: ${(e as Error).message}`
    );
    return;
  }

  // Walk the doc, collect image sources, copy each, rewrite paths
  const imageMap = new Map<string, string>(); // original src -> relative copied path
  await walkAndCopyImages(doc, attachmentsDir, baseDir, imageMap);

  // Generate markdown with rewritten image paths
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json: any = doc;
  const body = toMarkdownWithRewrites(json, {
    imagePathFor: (src: string) => {
      const rewritten = imageMap.get(src);
      if (rewritten) return rewritten;
      // If image wasn't copied (e.g. external http URL), keep original
      return null;
    },
  });

  // Write the .md
  await invoke("save_document", { path: mdPath, content: body });
  showInfoToast(
    `Exported to ${mdPath}${imageMap.size > 0 ? ` (${imageMap.size} image${imageMap.size === 1 ? "" : "s"} copied to ${safeDocTitle}_attachments/)` : ""}`
  );
}

async function walkAndCopyImages(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  node: any,
  attachmentsDir: string,
  baseDir: string,
  out: Map<string, string>
): Promise<void> {
  if (!node) return;
  if (node.type === "image" || (node.type && node.attrs?.src)) {
    const src: string = node.attrs?.src;
    if (src && !out.has(src)) {
      try {
        const fileName = await copyImageToDir(src, attachmentsDir, baseDir);
        if (fileName) {
          // Compute relative path from baseDir to attachmentsDir/fileName
          const rel = `${basenameLocal(attachmentsDir)}/${fileName}`;
          out.set(src, rel);
        }
      } catch (e) {
        console.warn(
          `[export-md-single] Could not copy image ${src}:`,
          (e as Error).message
        );
      }
    }
    return;
  }
  // node.content can be:
  //  - undefined (leaf node like "image" — already handled above)
  //  - a plain array (serialized ProseMirror JSON from the database)
  //  - a Fragment (live ProseMirror Node, has .forEach but no Symbol.iterator)
  //  - anything else (defensive: skip)
  const content = node.content;
  if (content && typeof content.forEach === "function") {
    // Fragment: collect via forEach
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const children: any[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    content.forEach((c: any) => children.push(c));
    for (const child of children) {
      await walkAndCopyImages(child, attachmentsDir, baseDir, out);
    }
  } else if (Array.isArray(content)) {
    for (const child of content) {
      await walkAndCopyImages(child, attachmentsDir, baseDir, out);
    }
  }
}

async function copyImageToDir(
  src: string,
  destDir: string,
  _baseDir: string
): Promise<string | null> {
  // Strip any query/hash
  const cleanSrc = src.split("?")[0].split("#")[0];

  if (cleanSrc.startsWith("images/")) {
    // Local app-data image
    const absPath = await invoke<string>("read_image_asset_path", {
      relativePath: cleanSrc,
    });
    const fileName = basenameLocal(absPath);
    const destPath = joinPathLocal(destDir, fileName);
    await invoke("vault_copy_file", { src: absPath, dest: destPath });
    return fileName;
  }

  if (cleanSrc.startsWith("asset://") || cleanSrc.startsWith("http://asset.localhost")) {
    // Tauri asset protocol URL: fetch + write via base64
    const response = await fetch(src);
    if (!response.ok) return null;
    const blob = await response.blob();
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(
        null,
        Array.from(bytes.subarray(i, i + chunk))
      );
    }
    const base64 = btoa(binary);
    // Derive a filename from the URL or fall back to "image-<n>"
    const urlFileName = cleanSrc.split("/").pop()?.split("?")[0] || "image";
    const fileName = sanitizeFilenameLocal(urlFileName) || "image";
    const destPath = joinPathLocal(destDir, fileName);
    await invoke("vault_write_file_bytes", { path: destPath, base64 });
    return fileName;
  }

  // data: URIs, http(s) URLs: skip (not safe to copy)
  return null;
}

// Local helpers (duplicated to keep this module self-contained)
function basenameWithoutExt(p: string): string {
  const lastSlash = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  const file = lastSlash >= 0 ? p.substring(lastSlash + 1) : p;
  const lastDot = file.lastIndexOf(".");
  return lastDot > 0 ? file.substring(0, lastDot) : file;
}

function dirnameLocal(p: string): string {
  const lastSlash = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return lastSlash >= 0 ? p.substring(0, lastSlash) : "";
}

function basenameLocal(p: string): string {
  const lastSlash = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return lastSlash >= 0 ? p.substring(lastSlash + 1) : p;
}

function joinPathLocal(...parts: string[]): string {
  const cleaned = parts
    .map((p) => p.replace(/^[\\/]+|[\\/]+$/g, ""))
    .filter((p) => p.length > 0);
  return cleaned.join("/");
}

function sanitizeFilenameLocal(name: string): string {
  if (!name) return "untitled";
  let s = name
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-") // eslint-disable-line no-control-regex
    .replace(/\s+/g, " ")
    .trim();
  s = s.replace(/[.\s]+$/, "");
  if (!s) s = "untitled";
  return s;
}

// ============================================================================
// EXPORT PROJECT (D1 — Obsidian vault export)
// ============================================================================

async function handleExportProject(): Promise<void> {
  // Need a project loaded. We import currentProject lazily to avoid a
  // circular import between toolbar.ts and project-panel.ts.
  const { currentProject } = await import("./project-panel");
  if (!currentProject) {
    showErrorToast(
      "No project selected. Open a project from the Projects panel first."
    );
    return;
  }
  const projectId: string = currentProject.id;

  const modal = document.getElementById("export-project-modal");
  const closeBtn = document.getElementById("export-project-close");
  const cancelBtn = document.getElementById("export-project-cancel");
  const browseBtn = document.getElementById("export-project-browse");
  const startBtn = document.getElementById("export-project-start");
  const vaultNameInput = document.getElementById(
    "export-project-vault-name"
  ) as HTMLInputElement | null;
  const targetDirLabel = document.getElementById("export-project-target-dir");
  const aiCheckbox = document.getElementById(
    "export-project-include-ai-index"
  ) as HTMLInputElement | null;
  const statusLabel = document.getElementById("export-project-status");
  const progressWrap = document.getElementById("export-project-progress-wrap");
  const progressBar = document.getElementById("export-project-progress-bar");

  if (
    !modal ||
    !closeBtn ||
    !cancelBtn ||
    !browseBtn ||
    !startBtn ||
    !vaultNameInput ||
    !targetDirLabel ||
    !aiCheckbox ||
    !statusLabel ||
    !progressWrap ||
    !progressBar
  ) {
    console.error("[export-project] modal elements not found");
    return;
  }

  // Pre-fill the vault name with the project name (best effort)
  try {
    const { getProject } = await import("../database/db");
    const project = await getProject(projectId);
    if (project && !vaultNameInput.value) {
      vaultNameInput.value = project.name || "AuraWrite Project";
    }
  } catch {
    // ignore
  }

  // Determine if AI is configured (best effort: check localStorage prefs key)
  let aiConfigured = false;
  try {
    const prefsRaw = localStorage.getItem("aurawrite-preferences");
    if (prefsRaw) {
      const prefs = JSON.parse(prefsRaw);
      if (prefs.aiProvider && prefs.aiProvider !== "none") {
        aiConfigured = true;
      }
    }
  } catch {
    // ignore
  }
  aiCheckbox.disabled = !aiConfigured;
  if (!aiConfigured) {
    aiCheckbox.checked = false;
  }

  // Reset state
  targetDirLabel.textContent = "(not selected)";
  statusLabel.textContent = "";
  statusLabel.style.color = "";
  progressWrap.style.display = "none";
  progressBar.style.width = "0%";
  let selectedTargetDir: string | null = null;

  const closeModal = () => {
    modal.classList.add("hidden");
  };

  const setStatus = (text: string, color?: string) => {
    statusLabel.textContent = text;
    if (color) statusLabel.style.color = color;
  };

  closeBtn.onclick = closeModal;
  cancelBtn.onclick = closeModal;

  browseBtn.onclick = async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({ directory: true, multiple: false });
      if (typeof picked === "string" && picked.length > 0) {
        selectedTargetDir = picked;
        targetDirLabel.textContent = picked;
      }
    } catch (e) {
      setStatus(`Could not open folder picker: ${(e as Error).message}`, "red");
    }
  };

  startBtn.onclick = async () => {
    const vaultName = vaultNameInput.value.trim();
    if (!vaultName) {
      setStatus("Please enter a vault name.", "red");
      return;
    }
    if (!selectedTargetDir) {
      setStatus("Please choose a target folder.", "red");
      return;
    }
    if (aiCheckbox.checked && !aiConfigured) {
      setStatus("AI is not configured. Uncheck the AI index option.", "red");
      return;
    }

    (startBtn as HTMLButtonElement).disabled = true;
    (cancelBtn as HTMLButtonElement).disabled = true;
    progressWrap.style.display = "block";
    progressBar.style.width = "0%";
    setStatus("Starting export...");
    try {
      const { exportProjectToVault } = await import("../formats/obsidian");
      const result = await exportProjectToVault({
        projectId,
        parentDir: selectedTargetDir,
        vaultName,
        failIfExists: true,
        onProgress: (fraction, message) => {
          progressBar.style.width = `${Math.round(fraction * 100)}%`;
          setStatus(message);
        },
      });
      setStatus(
        `Vault exported to ${result.vaultPath} (${result.filesWritten} files, ${result.imagesCopied} images).`,
        "green"
      );
      // Keep modal open so user can see the path; close after 3s
      setTimeout(() => {
        closeModal();
        (startBtn as HTMLButtonElement).disabled = false;
        (cancelBtn as HTMLButtonElement).disabled = false;
      }, 3000);
    } catch (e) {
      setStatus(`Export failed: ${(e as Error).message}`, "red");
      (startBtn as HTMLButtonElement).disabled = false;
      (cancelBtn as HTMLButtonElement).disabled = false;
    }
  };

  modal.classList.remove("hidden");
}

async function getFilePath(options: {
  save?: boolean;
  filters?: { name: string; extensions: string[] }[];
  defaultPath?: string;
}): Promise<string | null> {
  const { save, open } = await import("@tauri-apps/plugin-dialog");

  if (options.save) {
    return save({
      filters: options.filters,
      defaultPath: options.defaultPath,
    });
  } else {
    const result = await open({
      filters: options.filters,
      multiple: false,
    });
    return result as string | null;
  }
}

async function loadFile(path: string): Promise<string> {
  const { invoke } = await import("@tauri-apps/api/core");
  return await invoke<string>("load_document", { path });
}

async function loadBinaryFile(path: string): Promise<ArrayBuffer> {
  const { invoke } = await import("@tauri-apps/api/core");
  const base64 = await invoke<string>("load_binary_file", { path });
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// ============================================================================
// UNDO / REDO
// ============================================================================

function setupUndoRedoButtons(): void {
  const btnUndo = document.getElementById("btn-undo");
  const btnRedo = document.getElementById("btn-redo");

  btnUndo?.addEventListener("click", () => {
    undo(editorView.state, editorView.dispatch);
    editorView.focus();
  });

  btnRedo?.addEventListener("click", () => {
    redo(editorView.state, editorView.dispatch);
    editorView.focus();
  });
}

// ============================================================================
// FORMATTING — Bold, Italic, Underline, Strikethrough
// ============================================================================

function toggleMarkWithStored(markName: string): void {
  const { state } = editorView;
  const markType = state.schema.marks[markName];
  if (!markType) return;

  const { from, to } = state.selection;
  if (from === to) {
    const activeMarks = state.storedMarks || [];
    const hasMark = activeMarks.some((m) => m.type === markType);
    if (hasMark) {
      editorView.dispatch(
        state.tr.setStoredMarks(activeMarks.filter((m) => m.type !== markType))
      );
    } else {
      editorView.dispatch(
        state.tr.addStoredMark(markType.create())
      );
    }
  } else {
    toggleMark(markType)(state, editorView.dispatch);
  }
  editorView.focus();
}

function setupFormattingButtons(): void {
  const btnBold = document.getElementById("btn-bold");
  const btnItalic = document.getElementById("btn-italic");
  const btnUnderline = document.getElementById("btn-underline");
  const btnPageBreak = document.getElementById("btn-page-break");
  const btnLink = document.getElementById("btn-link");
  const btnTable = document.getElementById("btn-table");
  const btnImage = document.getElementById("btn-image");
  const btnNote = document.getElementById("btn-note");
  const btnTextBox = document.getElementById("btn-textbox");
  const btnShapes = document.getElementById("btn-shapes");
  const btnBubble = document.getElementById("btn-bubble");

  btnBold?.addEventListener("click", () => toggleMarkWithStored("strong"));
  btnItalic?.addEventListener("click", () => toggleMarkWithStored("em"));
  btnUnderline?.addEventListener("click", () => toggleMarkWithStored("underline"));
  btnLink?.addEventListener("click", () => openLinkPopover(editorView));
  btnTable?.addEventListener("click", () => toggleTableDropdown());
  btnImage?.addEventListener("click", () => openImagePicker(editorView));
  // Phase 1 (G2): box insertions — dynamic import, anti-bloat hook
  btnNote?.addEventListener("click", () => {
    void import("./box-commands").then((m) => m.insertStyledBox(editorView, "note"));
  });
  btnTextBox?.addEventListener("click", () => {
    void import("./box-commands").then((m) => m.insertStyledBox(editorView, "text"));
  });

  // Chapter A: the drawn shapes are inserted from the bar and then moved with
  // the mouse, like every other element (drawn-shapes-project §5). One button,
  // no menu: which shape it is gets chosen in the second bar after the insert.
  btnShapes?.addEventListener("click", () => {
    void import("./shape-commands").then((m) => m.insertShape(editorView, "arrow"));
  });
  // Chapter A, S6: the speech balloon is an element of its own, with text
  // inside — not an option of the box (Carlo's contract).
  btnBubble?.addEventListener("click", () => {
    void import("./bubble-commands").then((m) => m.insertBubble(editorView));
  });

  setupTableToolbar(editorView);
  setupTableMenu(editorView);
  setupImageToolbar(editorView);
  void import("./box-style-toolbar").then((m) => m.setupBoxToolbar(editorView));
  void import("./shape-toolbar").then((m) => m.setupShapeToolbar(editorView));
  void import("./bubble-toolbar").then((m) => m.setupBubbleToolbar(editorView));
  void import("./figure-toolbar").then((m) => m.setupFigureToolbar(editorView));
  // F3: the layers window belongs with the other floating surfaces, and it is
  // opened from the status bar - not from the main toolbar (contract §2.12).
  void import("./layers-panel").then((m) => m.setupLayersPanel(editorView));

  document.addEventListener("click", (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (!target.closest("#btn-table") && !target.closest(".table-dropdown")) {
      hideTableDropdown();
    }
  });

  btnPageBreak?.addEventListener("click", () => {
    togglePageBreak();
    editorView.focus();
  });

  const btnPagedMode = document.getElementById("btn-paged-mode");
  btnPagedMode?.addEventListener("click", () => {
    // Two commands that light each other (Carlo, 28-11): each button sets the
    // mode it names, never inverts its own state.
    handleSetCassiePagedMode(true);
  });
  const btnContinuousMode = document.getElementById("btn-continuous-mode");
  btnContinuousMode?.addEventListener("click", () => {
    handleSetCassiePagedMode(false);
  });
  updateCassiePagedModeButton();
  window.addEventListener("aurawrite:cassie-paged-changed", () => {
    updateCassiePagedModeButton();
  });

  const btnCassie = document.getElementById("btn-cassie-pagination");
  btnCassie?.addEventListener("click", () => {
    handleToggleCassieMode();
  });
  updateCassieModeButton();
  window.addEventListener("aurawrite:cassie-pagination-changed", () => {
    updateCassieModeButton();
  });
}

// ============================================================================
// HEADING DROPDOWN
// ============================================================================

function setupHeadingControl(): void {
  const sel = document.getElementById("sel-heading") as HTMLSelectElement | null;
  if (!sel) return;

  sel.addEventListener("change", () => {
    const level = parseInt(sel.value, 10);
    const state = editorView.state;

    if (level === 0) {
      // Set to paragraph
      const nodeType = state.schema.nodes.paragraph;
      if (!nodeType) return;
      setBlockType(nodeType)(state, editorView.dispatch);
    } else {
      const nodeType = state.schema.nodes.heading;
      if (!nodeType) return;
      setBlockType(nodeType, { level })(state, editorView.dispatch);
    }

    sel.blur();
    editorView.focus();
  });
}

// ============================================================================
// LIST CONTROLS
// ============================================================================

function setupListControls(): void {
  const btn = document.getElementById("btn-list-menu") as HTMLButtonElement | null;
  const menu = document.getElementById("list-menu") as HTMLElement | null;
  if (!btn || !menu) return;

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (menu.classList.contains("hidden")) {
      menu.classList.remove("hidden");
      positionDropdown(btn, menu);
    } else {
      menu.classList.add("hidden");
    }
  });

  document.addEventListener("click", (e: MouseEvent) => {
    // Una fila di comandi (elenchi appiattiti nel nastro) non si chiude: il suo pulsante
    // non c'è più, quindi chiuderia vorrebbe dire perderla.
    if (isCommandRow(menu)) return;
    if (!btn.contains(e.target as Node) && !menu.contains(e.target as Node)) {
      menu.classList.add("hidden");
    }
  });

  const bullet = document.getElementById("btn-bullet-list");
  const ordered = document.getElementById("btn-ordered-list");

  bullet?.addEventListener("click", () => {
    wrapInList(editorView.state.schema.nodes.bullet_list);
    if (!isCommandRow(menu)) menu.classList.add("hidden");
  });
  ordered?.addEventListener("click", () => {
    wrapInList(editorView.state.schema.nodes.ordered_list);
    if (!isCommandRow(menu)) menu.classList.add("hidden");
  });
}

function setupDecorControls(): void {
  const btn = document.getElementById("btn-decor-menu") as HTMLButtonElement | null;
  const menu = document.getElementById("decor-menu") as HTMLElement | null;
  if (!btn || !menu) return;

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (menu.classList.contains("hidden")) {
      menu.classList.remove("hidden");
      positionDropdown(btn, menu);
    } else {
      menu.classList.add("hidden");
    }
  });

  document.addEventListener("click", (e: MouseEvent) => {
    if (!btn.contains(e.target as Node) && !menu.contains(e.target as Node)) {
      menu.classList.add("hidden");
    }
  });

  const strike = document.getElementById("btn-strikethrough-decor");
  const quote = document.getElementById("btn-blockquote-decor");
  const code = document.getElementById("btn-code-block-decor");

  strike?.addEventListener("click", () => {
    toggleMarkWithStored("strikethrough");
    menu.classList.add("hidden");
  });
  quote?.addEventListener("click", () => {
    handleToggleBlockquote();
    menu.classList.add("hidden");
  });
  code?.addEventListener("click", () => {
    handleToggleCodeBlock();
    menu.classList.add("hidden");
  });
}

function handleToggleBlockquote(): void {
  const { state } = editorView;
  const blockquoteType = state.schema.nodes.blockquote;
  if (!blockquoteType) return;

  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type === blockquoteType) {
      lift(state, (tr: Transaction) => {
        editorView.dispatch(tr);
        editorView.focus();
      });
      return;
    }
  }

  wrapIn(blockquoteType)(state, (tr: Transaction) => {
    editorView.dispatch(tr);
    editorView.focus();
  });
}

function handleToggleCodeBlock(): void {
  const { state } = editorView;
  const codeBlockType = state.schema.nodes.code_block;
  const paragraphType = state.schema.nodes.paragraph;
  if (!codeBlockType || !paragraphType) return;

  const { $from } = state.selection;
  const node = $from.parent;
  if (node.type === codeBlockType) {
    setBlockType(paragraphType)(state, editorView.dispatch);
  } else {
    setBlockType(codeBlockType)(state, editorView.dispatch);
  }
  editorView.focus();
}

function wrapInList(listType?: NodeType): void {
  if (!listType) return;
  wrapIn(listType)(
    editorView.state,
    (tr: Transaction) => {
      editorView.dispatch(tr);
      editorView.focus();
    },
  );
}

function setupAlignmentControls(): void {
  const btn = document.getElementById("btn-align-menu") as HTMLButtonElement | null;
  const menu = document.getElementById("align-menu") as HTMLElement | null;
  if (!btn || !menu) return;

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (menu.classList.contains("hidden")) {
      menu.classList.remove("hidden");
      positionDropdown(btn, menu);
    } else {
      menu.classList.add("hidden");
    }
  });

  document.addEventListener("click", (e: MouseEvent) => {
    if (isCommandRow(menu)) return;
    if (!btn.contains(e.target as Node) && !menu.contains(e.target as Node)) {
      menu.classList.add("hidden");
    }
  });

  menu.querySelectorAll<HTMLButtonElement>("[data-align]").forEach((item) => {
    item.addEventListener("click", () => {
      const align = item.getAttribute("data-align") as
        | "left"
        | "center"
        | "right"
        | "justify";
      setAlignment(align);
      if (!isCommandRow(menu)) menu.classList.add("hidden");
    });
  });
}

function setAlignment(align: "left" | "center" | "right" | "justify"): void {
  const { state } = editorView;
  const tr = state.tr;
  const { from, to } = state.selection;

  let applied = false;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === "paragraph" || node.type.name === "heading") {
      tr.setNodeMarkup(pos, undefined, { ...(node.attrs || {}), align });
      applied = true;
    }
  });

  if (!applied) {
    const { $from } = state.selection;
    for (let d = $from.depth; d > 0; d--) {
      const node = $from.node(d);
      if (node.type.name === "paragraph" || node.type.name === "heading") {
        const pos = $from.before(d);
        tr.setNodeMarkup(pos, undefined, { ...(node.attrs || {}), align });
        applied = true;
        break;
      }
    }
  }

  if (applied) {
    editorView.dispatch(tr);
    editorView.focus();
  }
}

const VALID_ALIGN_VALUES = new Set(["left", "center", "right", "justify"]);

function getCurrentAlign(): "left" | "center" | "right" | "justify" {
  const { $from } = editorView.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === "paragraph" || node.type.name === "heading") {
      const align = node.attrs?.align;
      if (typeof align === "string" && VALID_ALIGN_VALUES.has(align)) {
        return align as "left" | "center" | "right" | "justify";
      }
      return "left";
    }
  }
  return "left";
}

function updateAlignMenuSelection(): void {
  const menu = document.getElementById("align-menu");
  if (!menu) return;
  const current = getCurrentAlign();
  menu.querySelectorAll<HTMLButtonElement>("[data-align]").forEach((item) => {
    if (item.getAttribute("data-align") === current) {
      item.classList.add("selected");
    } else {
      item.classList.remove("selected");
    }
  });
  const btn = document.getElementById("btn-align-menu");
  const btnText = btn?.querySelector(".toolbar__btn-text");
  if (btnText) {
    const label = current.charAt(0).toUpperCase() + current.slice(1);
    btnText.textContent = label === "Left" ? "Align" : `Align: ${label}`;
  }
}

// ============================================================================
// STYLE CONTROLS — Font, Size, Color, Highlight, Line Height
// ============================================================================

async function setupStyleControls(): Promise<void> {
  const selFont = document.getElementById("sel-font-family") as HTMLSelectElement | null;
  const selSize = document.getElementById("sel-font-size") as HTMLSelectElement | null;
  const btnTextColor = document.getElementById("btn-text-color") as HTMLInputElement | null;
  const btnHighlightToggle = document.getElementById("btn-highlight-toggle");
  const btnHighlightColor = document.getElementById("btn-highlight") as HTMLInputElement | null;
  const selLineHeight = document.getElementById("sel-line-height") as HTMLSelectElement | null;
  const fontPreview = document.getElementById("font-family-preview") as HTMLSpanElement | null;

  /**
   * Il campo del carattere è largo quanto il NOME CHE MOSTRA, non quanto la voce più lunga
   * dell'elenco (dettati.md, 26-11: «larghezza elastica sul contenuto»). Un <select> si
   * dimensiona sull'opzione più lunga: qui si misura il testo scelto e si fissa la larghezza.
   */
  const fitSelectToValue = (select: HTMLSelectElement): void => {
    const option = select.selectedOptions[0];
    if (!option) return;
    const style = getComputedStyle(select);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return;
    context.font = `${style.fontSize} ${style.fontFamily}`;
    const testo = option.textContent ?? "";
    const larghezza = Math.ceil(context.measureText(testo).width) + 24;
    select.style.width = `${Math.min(220, Math.max(64, larghezza))}px`;
  };

  const updateFontPreview = () => {
    if (!fontPreview || !selFont) return;
    const font = selFont.value;
    fontPreview.style.fontFamily = font || "inherit";
    fitSelectToValue(selFont);
  };
  updateFontPreview();
  selSize && fitSelectToValue(selSize);

  selFont?.addEventListener("change", () => {
    const font = selFont.value;
    if (!font) return;
    applyTextMarkOrStored("fontFamily", { font });
    updateFontPreview();
    selFont.blur();
    editorView.focus();
  });

  selSize?.addEventListener("change", () => {
    const size = selSize.value;
    if (!size) return;
    applyTextMarkOrStored("fontSize", { size });
    fitSelectToValue(selSize);
    selSize.blur();
    editorView.focus();
  });

  btnTextColor?.addEventListener("input", () => {
    const color = btnTextColor.value;
    if (!color) return;
    applyTextMarkOrStored("textColor", { color });
  });

  btnTextColor?.addEventListener("change", () => {
    editorView.focus();
  });

  btnHighlightToggle?.addEventListener("click", () => {
    const { state } = editorView;
    const markType = state.schema.marks.highlight;
    if (!markType) return;
    const color = btnHighlightColor?.value || "#ffff00";
    const { from, to } = state.selection;

    if (from === to) {
      const activeMarks = state.storedMarks || [];
      const hasHighlight = activeMarks.some((m) => m.type === markType);
      if (hasHighlight) {
        editorView.dispatch(state.tr.setStoredMarks(activeMarks.filter((m) => m.type !== markType)));
      } else {
        editorView.dispatch(state.tr.addStoredMark(markType.create({ color })));
      }
    } else {
      const hasHighlight = state.doc.rangeHasMark(from, to, markType);
      if (hasHighlight) {
        editorView.dispatch(state.tr.removeMark(from, to, markType));
      } else {
        editorView.dispatch(state.tr.addMark(from, to, markType.create({ color })));
      }
    }
    editorView.focus();
  });

  btnHighlightColor?.addEventListener("input", () => {
    const color = btnHighlightColor.value;
    if (!color) return;
    const { state } = editorView;
    const { from, to } = state.selection;
    const markType = state.schema.marks.highlight;
    if (!markType) return;
    if (from === to) return;
    const tr = state.tr.addMark(from, to, markType.create({ color }));
    editorView.dispatch(tr);
  });

  btnHighlightColor?.addEventListener("change", () => {
    editorView.focus();
  });

  selLineHeight?.addEventListener("change", () => {
    // "" = Default: the block goes back to the document's own rhythm.
    setLineHeight(selLineHeight.value);
    selLineHeight.blur();
    editorView.focus();
  });
}

function applyTextMarkOrStored(markName: string, attrs: Record<string, string>): void {
  const { state } = editorView;
  const markType = state.schema.marks[markName];
  if (!markType) return;

  const { from, to } = state.selection;
  if (from === to) {
    const activeMarks = state.storedMarks || [];
    const existing = activeMarks.find((m) => m.type === markType);
    if (existing) {
      const updated = activeMarks.filter((m) => m.type !== markType);
      updated.push(markType.create(attrs));
      editorView.dispatch(state.tr.setStoredMarks(updated));
    } else {
      editorView.dispatch(state.tr.addStoredMark(markType.create(attrs)));
    }
  } else {
    const tr = state.tr.addMark(from, to, markType.create(attrs));
    editorView.dispatch(tr);
  }
}

/**
 * The Word contract: line spacing is a PARAGRAPH attribute. It applies to
 * every paragraph and heading the selection touches (Ctrl+A = the whole
 * document); with a collapsed caret, to the block the caret sits in. Before,
 * only the selection's FIRST block changed — selecting a page and choosing
 * "2.0" moved one paragraph and looked like nothing had happened.
 */
function setLineHeight(lineHeight: string): void {
  const { state } = editorView;
  const { from, to, empty } = state.selection;
  const tr = state.tr;
  let changed = false;
  const value: string | null = lineHeight === "" ? null : lineHeight;
  const isTextBlock = (name: string): boolean => name === "paragraph" || name === "heading";

  if (empty) {
    const { $from } = state.selection;
    for (let d = $from.depth; d > 0; d--) {
      const node = $from.node(d);
      if (isTextBlock(node.type.name)) {
        if (node.attrs.lineHeight !== value) {
          tr.setNodeMarkup($from.before(d), undefined, { ...node.attrs, lineHeight: value });
          changed = true;
        }
        break;
      }
    }
  } else {
    // setNodeMarkup never changes sizes: the positions stay valid for the
    // whole walk, and one transaction means ONE recompute pass, not N.
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (isTextBlock(node.type.name)) {
        if (node.attrs.lineHeight !== value) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight: value });
          changed = true;
        }
        return false;
      }
      return true;
    });
  }
  if (changed) editorView.dispatch(tr);
}

/** The select says what the caret's block carries (Word does the same). */
export function syncLineHeightSelect(view: EditorView): void {
  const sel = document.getElementById("sel-line-height") as HTMLSelectElement | null;
  if (!sel) return;
  let { $from } = view.state.selection;
  // Ctrl+A (AllSelection) anchors at the document's edge: depth 0 sees no
  // block, and the select fell back to "Default" after every choice — the
  // value looked unselectable because it was already shown (no change event).
  // Step inside the selection's first block, as Word's ribbon reads it.
  if ($from.depth === 0) {
    const pos = Math.min(view.state.selection.from + 1, view.state.doc.content.size);
    $from = view.state.doc.resolve(pos);
  }
  let value = ""; // Default: the document's own rhythm (a null attr)
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === "paragraph" || node.type.name === "heading") {
      if (node.attrs.lineHeight != null && node.attrs.lineHeight !== "") {
        value = String(node.attrs.lineHeight);
      }
      break;
    }
  }
  if (sel.value !== value) sel.value = value;
}

// ============================================================================
// PAGE BREAK
// ============================================================================

function togglePageBreak(): void {
  const { from } = editorView.state.selection;
  const $pos = editorView.state.doc.resolve(from);

  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === "paragraph") {
      const pos = $pos.before(depth);
      const nodeAtPos = editorView.state.doc.nodeAt(pos);

      if (!nodeAtPos) continue;

      const currentValue = nodeAtPos.attrs.pageBreakBefore as boolean;
      const tr = editorView.state.tr;

      tr.setNodeMarkup(pos, undefined, {
        ...nodeAtPos.attrs,
        pageBreakBefore: !currentValue,
      });

      editorView.dispatch(tr);
      return;
    }
  }
}

function handleSetCassiePagedMode(paged: boolean): void {
  if (getCassiePagedMode() === paged) return;
  toggleCassiePagedMode(editorView);
  updateCassiePagedModeButton();
  editorView.focus();
}

function handleToggleCassieMode(): void {
  setCassieMode(!getCassieMode());
  // Force a re-measure by dispatching an empty transaction; the
  // plugin recomputes on the next doc-changing transaction, but
  // the user expects immediate visual feedback after toggling.
  const tr = editorView.state.tr;
  tr.setMeta("force-cassie-recompute", true);
  editorView.dispatch(tr);
  editorView.focus();
}

function updateCassieModeButton(): void {
  const btn = document.getElementById("btn-cassie-pagination") as HTMLButtonElement | null;
  if (!btn) return;
  btn.classList.toggle("toolbar__btn--active", getCassieMode());
  btn.disabled = getCassiePagedMode();
}

function updateCassiePagedModeButton(): void {
  const isPaged = getCassiePagedMode();
  const btnPaged = document.getElementById("btn-paged-mode") as HTMLButtonElement | null;
  const btnContinuous = document.getElementById("btn-continuous-mode") as HTMLButtonElement | null;
  if (btnPaged) {
    btnPaged.classList.toggle("toolbar__btn--active", isPaged);
    btnPaged.setAttribute("aria-pressed", String(isPaged));
  }
  if (btnContinuous) {
    btnContinuous.classList.toggle("toolbar__btn--active", !isPaged);
    btnContinuous.setAttribute("aria-pressed", String(!isPaged));
  }
  syncWidthGroupVisibility();
  updateCassieModeButton();
}

async function handleSaveProject(): Promise<void> {
  if (!currentProject) {
    alert("No project open. Open a project from the sidebar first.");
    return;
  }
  await saveProjectToDb();
}

async function handleIndexDocument(): Promise<void> {
  if (!currentProject) {
    alert("No project open.");
    return;
  }
  if (!currentDocument) {
    alert("No document selected. Select a document first.");
    return;
  }
  await indexSingleDocument(currentDocument);
}

async function handleIndexAndCreateEntities(): Promise<void> {
  if (!currentProject) {
    alert("No project open.");
    return;
  }
  await indexEntireProject(currentProject);
}

export function getEditorView(): EditorView {
  return editorView;
}

// ============================================================================
// EDITOR MARGIN CONTROL (4 independent margins)
// ============================================================================

import { getMargins, setMargins as setStateMargins } from "./pagination-state";
import {
  DEFAULT_PAGE_BORDER,
  DEFAULT_WATERMARK,
  getPageDecor,
  setPageDecor,
} from "./page-decor";
import type { PageMargins } from "./pagination-cassie";

let _editorStyleEl: HTMLStyleElement | null = null;
let _marginsPanel: HTMLElement | null = null;
let _marginsBtn: HTMLElement | null = null;

function applyEditorMargins(m: PageMargins): void {
  if (!_editorStyleEl) {
    _editorStyleEl = document.createElement("style");
    _editorStyleEl.id = "__aura-editor-margin";
    document.head.appendChild(_editorStyleEl);
  }

  _editorStyleEl.textContent = `
    .ProseMirror:not(.is-cassie-paged) {
      width: 95% !important;
      max-width: 95% !important;
      min-height: calc(100% - 40px) !important;
      margin: 20px auto !important;
      background: var(--color-paper, #fff) !important;
      box-shadow: var(--shadow-editor) !important;
      border-radius: 6px !important;
      padding-top: ${m.top}px !important;
      padding-bottom: ${m.bottom}px !important;
      padding-left: ${m.left}px !important;
      padding-right: ${m.right}px !important;
      box-sizing: border-box !important;
    }
    .ProseMirror:not(.is-cassie-paged) .pm-page {
      width: 100% !important;
      max-width: none !important;
      min-height: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      background: transparent !important;
      box-shadow: none !important;
      border: none !important;
      border-radius: 0 !important;
    }
    .ProseMirror:not(.is-cassie-paged) .pm-page-header,
    .ProseMirror:not(.is-cassie-paged) .pm-page-footer {
      display: none !important;
    }
    .ProseMirror.is-cassie-paged {
      padding-top: ${m.top}px !important;
      padding-bottom: ${m.bottom}px !important;
      padding-left: ${m.left}px !important;
      padding-right: ${m.right}px !important;
    }
  `;

  document.documentElement.style.setProperty("--editor-margin-h", `${m.left}px`);

  const inpTop = document.getElementById("inp-margin-top") as HTMLInputElement | null;
  const inpBottom = document.getElementById("inp-margin-bottom") as HTMLInputElement | null;
  const inpLeft = document.getElementById("inp-margin-left") as HTMLInputElement | null;
  const inpRight = document.getElementById("inp-margin-right") as HTMLInputElement | null;
  if (inpTop && inpTop.value !== String(m.top)) inpTop.value = String(m.top);
  if (inpBottom && inpBottom.value !== String(m.bottom)) inpBottom.value = String(m.bottom);
  if (inpLeft && inpLeft.value !== String(m.left)) inpLeft.value = String(m.left);
  if (inpRight && inpRight.value !== String(m.right)) inpRight.value = String(m.right);
}

function syncWidthGroupVisibility(): void {
  const group = document.getElementById("width-group");
  if (!group) return;
  group.classList.remove("hidden");
}

function syncInputFields(): void {
  const m = getMargins();
  const inpTop = document.getElementById("inp-margin-top") as HTMLInputElement | null;
  const inpBottom = document.getElementById("inp-margin-bottom") as HTMLInputElement | null;
  const inpLeft = document.getElementById("inp-margin-left") as HTMLInputElement | null;
  const inpRight = document.getElementById("inp-margin-right") as HTMLInputElement | null;
  if (inpTop) inpTop.value = String(m.top);
  if (inpBottom) inpBottom.value = String(m.bottom);
  if (inpLeft) inpLeft.value = String(m.left);
  if (inpRight) inpRight.value = String(m.right);
}

function toggleMarginsPanel(): void {
  if (!_marginsPanel || !_marginsBtn) return;
  if (_marginsPanel.classList.contains("visible")) {
    setSecondaryRowOpen("margins", false);
    return;
  }
  syncInputFields();
  syncDecorFields();
  placeRowPanel(_marginsPanel, _marginsBtn);
  setSecondaryRowOpen("margins", true);
}

function closeMarginsPanel(): void {
  setSecondaryRowOpen("margins", false);
}

function clampAndApply(field: "top" | "bottom" | "left" | "right", value: string): void {
  const n = parseInt(value, 10);
  if (isNaN(n)) return;
  const clamped = Math.max(0, Math.min(200, n));
  setStateMargins({ [field]: clamped });
}

function forceCassieRecompute(): void {
  const view = editorView;
  if (view) {
    const tr = view.state.tr.setMeta("force-cassie-recompute", true);
    view.dispatch(tr);
  }
}

// E8 — the page's own decoration (border and watermark). The panel is the page's
// panel: no new toolbar button, and the values live in page-decor.ts next to
// margins and format.

function decorField(id: string): HTMLInputElement | null {
  return document.getElementById(id) as HTMLInputElement | null;
}

function decorValue(id: string): string {
  return decorField(id)?.value ?? "";
}

function decorNumber(id: string, fallback: number): number {
  const value = parseFloat(decorValue(id));
  return Number.isFinite(value) ? value : fallback;
}

/** The panel shows what is stored (defaults when that decoration is off). */
function syncDecorFields(): void {
  const decor = getPageDecor();
  const border = decor.border ?? DEFAULT_PAGE_BORDER;
  const watermark = decor.watermark;
  const values: Array<[string, string]> = [
    ["inp-border-width", String(border.widthPt)],
    ["inp-border-color", border.color],
    ["inp-border-padding", String(border.paddingCm)],
    ["inp-watermark-text", watermark?.text ?? ""],
    ["inp-watermark-color", watermark?.color ?? DEFAULT_WATERMARK.color],
    ["inp-watermark-angle", String(watermark?.angle ?? DEFAULT_WATERMARK.angle)],
    ["inp-watermark-transparency", String(watermark?.transparency ?? DEFAULT_WATERMARK.transparency)],
  ];
  for (const [id, value] of values) {
    const input = decorField(id);
    if (input && input.value !== value) input.value = value;
  }
}

/** The border exists as soon as the writer touches one of its three fields. */
function applyBorderFromFields(): void {
  setPageDecor({
    border: {
      widthPt: decorNumber("inp-border-width", DEFAULT_PAGE_BORDER.widthPt),
      color: decorValue("inp-border-color") || DEFAULT_PAGE_BORDER.color,
      paddingCm: decorNumber("inp-border-padding", DEFAULT_PAGE_BORDER.paddingCm),
    },
  });
}

/** The watermark exists while its text is not empty; its font is kept. */
function applyWatermarkFromFields(): void {
  const text = decorValue("inp-watermark-text");
  setPageDecor({
    watermark: text.trim()
      ? {
          text,
          font: getPageDecor().watermark?.font ?? DEFAULT_WATERMARK.font,
          color: decorValue("inp-watermark-color") || DEFAULT_WATERMARK.color,
          angle: decorNumber("inp-watermark-angle", DEFAULT_WATERMARK.angle),
          transparency: decorNumber("inp-watermark-transparency", DEFAULT_WATERMARK.transparency),
        }
      : null,
  });
}

function setupPageDecorControl(): void {
  for (const id of ["inp-border-width", "inp-border-color", "inp-border-padding"]) {
    decorField(id)?.addEventListener("change", applyBorderFromFields);
  }
  for (const id of ["inp-watermark-text", "inp-watermark-color", "inp-watermark-angle", "inp-watermark-transparency"]) {
    decorField(id)?.addEventListener("change", applyWatermarkFromFields);
  }
  const watermarkText = decorField("inp-watermark-text");
  watermarkText?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") watermarkText.blur();
  });
  document.getElementById("btn-border-remove")?.addEventListener("click", (e) => {
    e.stopPropagation();
    setPageDecor({ border: null });
    syncDecorFields();
  });
  document.getElementById("btn-watermark-remove")?.addEventListener("click", (e) => {
    e.stopPropagation();
    setPageDecor({ watermark: null });
    syncDecorFields();
  });
}

function setupWidthControl(): void {
  applyEditorMargins(getMargins());
  syncWidthGroupVisibility();
  setupPageDecorControl();

  _marginsBtn = document.getElementById("btn-margins");
  _marginsPanel = document.getElementById("margins-panel");

  if (_marginsBtn) {
    _marginsBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMarginsPanel();
    });
  }

  if (_marginsPanel) {
    _marginsPanel.addEventListener("click", (e) => {
      e.stopPropagation();
    });
    // La × della riga e il tasto Esc: la stessa chiusura per tutte le righe.
    document.getElementById("margins-close")?.addEventListener("click", closeMarginsPanel);
    closeOnEscape("margins-panel", "btn-margins", closeMarginsPanel);

    document.addEventListener("click", (e) => {
      if (_marginsPanel && !_marginsPanel.contains(e.target as Node) && _marginsBtn && !_marginsBtn.contains(e.target as Node)) {
        closeMarginsPanel();
      }
    });
  }

  const fields: Array<{ id: string; field: "top" | "bottom" | "left" | "right" }> = [
    { id: "inp-margin-top", field: "top" },
    { id: "inp-margin-bottom", field: "bottom" },
    { id: "inp-margin-left", field: "left" },
    { id: "inp-margin-right", field: "right" },
  ];

  for (const { id, field } of fields) {
    const inp = document.getElementById(id) as HTMLInputElement | null;
    if (!inp) continue;
    inp.addEventListener("change", () => {
      clampAndApply(field, inp.value);
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
    });
  }

  window.addEventListener("aurawrite:margins-changed", (() => {
    applyEditorMargins(getMargins());
    forceCassieRecompute();
  }) as EventListener);
}

// ============================================================================
// DROPDOWN POSITIONING — position:fixed support for overflow:hidden toolbar
// ============================================================================

function positionDropdown(trigger: HTMLElement, menu: HTMLElement | null): void {
  if (!menu || !trigger) return;
  const rect = trigger.getBoundingClientRect();
  const menuWidth = menu.offsetWidth || 240;
  const vw = window.innerWidth;

  let left = rect.left;
  if (left + menuWidth > vw) {
    left = rect.right - menuWidth;
  }
  if (left < 0) left = 4;

  menu.style.top = `${rect.bottom}px`;
  menu.style.left = `${left}px`;
}

// ============================================================================
// OVERFLOW MENU — responsive toolbar items
// ============================================================================

// Groups that can overflow, in priority order (first to hide = lowest priority).
// width-group is first: it's least critical and already hides in paged mode.
// The ids are declared in `index.html`, one per group: they used to be assigned here by
// POSITION, which broke as soon as a group gained or lost an id of its own (a group with
// an explicit id was skipped, and every group after it took the wrong name — the page
// group ended up called `width-group`, and two elements shared that id).
const OVERFLOW_ORDER: string[] = [
  "width-group",
  "line-height-group",
  "spacing-group",
  "tabs-group",
  "page-group",
  "align-dropdown",
];

const GROUP_LABELS: Record<string, string> = {
  "style-group": "Style",
  "format-group": "Format",
  "align-dropdown": "Alignment",
  "line-height-group": "Line Height",
  "spacing-group": "Paragraph",
  "page-group": "Page",
  "width-group": "Margins",
  "misc-group": "Settings",
};

function setupOverflowMenu(): void {
  const btn = document.getElementById("btn-overflow-menu") as HTMLButtonElement;
  const menu = document.getElementById("overflow-menu") as HTMLElement;
  if (!btn || !menu) return;

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (menu?.classList.contains("hidden")) {
      forceRecalc();
      positionDropdown(btn, menu);
      menu?.classList.remove("hidden");
    } else {
      menu?.classList.add("hidden");
    }
  });

  document.addEventListener("click", (e) => {
    if (!btn.contains(e.target as Node) && !menu.contains(e.target as Node)) {
      menu.classList.add("hidden");
    }
  });

  const toolbar = document.querySelector(".toolbar") as HTMLElement;
  const overflowDropdown = document.getElementById("overflow-dropdown") as HTMLElement;
  if (!toolbar || !overflowDropdown) return;

  let pendingRaf = false;
  const scheduleRecalc = () => {
    if (pendingRaf) return;
    pendingRaf = true;
    requestAnimationFrame(() => {
      pendingRaf = false;
      recalcOverflow(toolbar, overflowDropdown, menu);
    });
  };

  const forceRecalc = () => {
    pendingRaf = false;
    recalcOverflow(toolbar, overflowDropdown, menu);
  };

  // Observe the toolbar itself — it must have overflow:hidden for clientWidth to work
  new ResizeObserver(scheduleRecalc).observe(toolbar);

  // Also observe body width changes (for window resize when toolbar doesn't shrink)
  new ResizeObserver(scheduleRecalc).observe(document.body);

  window.addEventListener("resize", scheduleRecalc);

  setTimeout(scheduleRecalc, 150);
  scheduleRecalc();
}

function recalcOverflow(toolbar: HTMLElement, overflowDropdown: HTMLElement, overflowMenu: HTMLElement): void {
  const isMenuOpen = !overflowMenu.classList.contains("hidden");

  // I gruppi da misurare: quelli della categoria accesa (dentro `.ribbon-cat`, che è
  // `display: contents`) più le azioni di finestra e il ricovero, che stanno nella barra.
  const activeCategory = toolbar.querySelector<HTMLElement>(":scope > .ribbon-cat:not(.hidden)");
  const allGroups = [
    ...Array.from(activeCategory?.querySelectorAll<HTMLElement>(":scope > .toolbar-group") ?? []),
    ...Array.from(toolbar.querySelectorAll<HTMLElement>(":scope > .toolbar-group")),
  ];
  for (const g of allGroups) {
    g.style.display = "";
  }

  if (!isMenuOpen) {
    overflowMenu.classList.add("hidden");
  }
  overflowDropdown.classList.remove("visible");

  void toolbar.offsetWidth;

  const toolbarWidth = toolbar.clientWidth;
  const gap = 8;
  let usedWidth = 0;
  for (const g of allGroups) {
    if (g.id === "overflow-dropdown") continue;
    // Skip groups hidden via CSS class (e.g. width-group in paged mode) —
    // their offsetWidth is 0 anyway, but the explicit skip is cleaner.
    if (g.classList.contains("hidden")) continue;
    usedWidth += g.offsetWidth + gap;
  }

  // Il budget è il 90% della larghezza (regola approvata il 2026-08-25, `02-anatomia.md`):
  // oltre, si ricovera — meglio un gruppo in meno che la barra che sborda.
  const budget = Math.floor(toolbarWidth * 0.9);
  if (usedWidth <= budget) {
    if (!isMenuOpen) {
      overflowMenu.innerHTML = "";
    }
    overflowDropdown.querySelector("#btn-overflow-menu")?.removeAttribute("data-count");
    return;
  }

  overflowDropdown.classList.add("visible");
  void overflowDropdown.offsetWidth;
  const overflowBtnWidth = overflowDropdown.offsetWidth + gap;

  const targetWidth = toolbarWidth - overflowBtnWidth;

  const targetWidthBudget = Math.min(targetWidth, budget);
  let currentWidth = usedWidth;
  let retreated = 0;
  for (const groupId of OVERFLOW_ORDER) {
    if (currentWidth <= targetWidthBudget) break;

    const group = allGroups.find((candidate) => candidate.id === groupId);
    if (!group) continue;

    currentWidth -= (group.offsetWidth + gap);
    group.style.display = "none";
    retreated += 1;
  }
  // Il conteggio si legge nei puntini: «⋯ 3» dice quanti gruppi sono scesi, non solo che
  // qualcosa è sceso.
  const overflowButton = overflowDropdown.querySelector<HTMLElement>("#btn-overflow-menu");
  if (overflowButton && retreated > 0) overflowButton.setAttribute("data-count", String(retreated));
  else overflowButton?.removeAttribute("data-count");

  overflowMenu.innerHTML = "";

  for (const groupId of OVERFLOW_ORDER) {
    const group = document.getElementById(groupId) as HTMLElement;
    if (!group || group.style.display !== "none") continue;

    const label = GROUP_LABELS[groupId] || "";
    if (label) {
      const sectionHeader = document.createElement("div");
      sectionHeader.className = "overflow-section-label";
      sectionHeader.textContent = label;
      overflowMenu.appendChild(sectionHeader);
    }

    // If the group is a margins-dropdown, replicate its input fields
    // with labels so the user can still adjust margins from the overflow menu.
    if (group.classList.contains("margins-dropdown")) {
      const panel = group.querySelector(".margins-dropdown__panel") as HTMLElement | null;
      if (panel) {
        const rows = panel.querySelectorAll<HTMLElement>(".margins-dropdown__row");
        for (const row of Array.from(rows)) {
          const proxyRow = document.createElement("div");
          proxyRow.className = "overflow-group-row";
          proxyRow.style.gap = "6px";
          proxyRow.style.alignItems = "center";
          proxyRow.style.paddingBottom = "4px";

          // Direct children only: a row's own label and unit are its own, not
          // the ones living inside a control (the tab strip's cm labels are
          // spans too, and stealing one left the marker without its number).
          const label = row.querySelector(":scope > label");
          const unit = row.querySelector(":scope > span");

          if (label && label.textContent?.trim()) {
            const proxyLabel = document.createElement("span");
            proxyLabel.textContent = label.textContent;
            proxyLabel.style.fontSize = "11px";
            proxyLabel.style.color = "var(--color-text-muted)";
            proxyLabel.style.minWidth = "48px";
            proxyRow.appendChild(proxyLabel);
          }

          // Every control of the row is mirrored, whatever kind it is: the
          // Paragraph panel holds numbers (spacing, indents), a text field and
          // selects (tab stops, E3), and their buttons. A drawn strip has no
          // proxy — the fields do the same job from here.
          for (const control of Array.from(row.children)) {
            if (control === label || control === unit) continue;
            const proxy = createProxyControl(control as HTMLElement);
            if (proxy) proxyRow.appendChild(proxy);
          }

          if (unit) {
            const proxyUnit = document.createElement("span");
            proxyUnit.textContent = unit.textContent;
            proxyUnit.style.fontSize = "10px";
            proxyUnit.style.color = "var(--color-text-muted)";
            proxyRow.appendChild(proxyUnit);
          }

          if (proxyRow.children.length > 0) overflowMenu.appendChild(proxyRow);
        }
      }

      const divider = document.createElement("div");
      divider.className = "dropdown-divider";
      overflowMenu.appendChild(divider);
      continue;
    }

    // If the group is a toolbar-dropdown (e.g. "List", "Align", "Decor"),
    // we replicate the dropdown items inline so the user can still
    // reach them. Without this, the user would see only the toggle
    // button with no way to access the items inside.
    if (group.classList.contains("toolbar-dropdown")) {
      const innerMenu = group.querySelector(".dropdown-menu") as HTMLElement | null;
      if (innerMenu) {
        const items = innerMenu.querySelectorAll<HTMLElement>(".dropdown-menu__item");
        for (const item of Array.from(items)) {
          const proxy = item.cloneNode(true) as HTMLElement;
          proxy.addEventListener("click", (e) => {
            e.stopPropagation();
            item.click();
            overflowMenu.classList.add("hidden");
          });
          overflowMenu.appendChild(proxy);
        }
      }
      const divider = document.createElement("div");
      divider.className = "dropdown-divider";
      overflowMenu.appendChild(divider);
      continue;
    }

    const row = document.createElement("div");
    row.className = "overflow-group-row";

    const children = Array.from(group.children);
    for (const child of children) {
      if (child.classList.contains("dropdown-menu") || child.classList.contains("margins-dropdown__panel")) continue;

      const proxy = createProxyButton(child as HTMLElement);
      if (proxy) row.appendChild(proxy);
    }

    if (row.children.length > 0) {
      overflowMenu.appendChild(row);
    }

    const divider = document.createElement("div");
    divider.className = "dropdown-divider";
    overflowMenu.appendChild(divider);
  }

  const lastChild = overflowMenu.lastElementChild;
  if (lastChild && lastChild.classList.contains("dropdown-divider")) {
    lastChild.remove();
  }

  if (isMenuOpen) {
    overflowMenu.classList.remove("hidden");
    positionDropdown(overflowDropdown.querySelector("#btn-overflow-menu") as HTMLElement, overflowMenu);
  }
}

/**
 * The mirror of ONE control of the Paragraph panel (or of any margins-dropdown
 * row) inside the overflow menu. Numbers, text, choices and buttons all travel;
 * anything else (the drawn strip of tab stops) is left to the fields.
 */
function createProxyControl(original: HTMLElement): HTMLElement | null {
  // A drawn strip (the tab stops of E3) is mirrored as a copy of itself: the
  // panel's own click handler is on the document, so the copy works as it is.
  if (original.classList.contains("tab-strip")) {
    const copy = original.cloneNode(true) as HTMLElement;
    // The copy lives beside the original: two elements with one id would make
    // `getElementById` pick the wrong strip.
    copy.removeAttribute("id");
    return copy;
  }

  if (original instanceof HTMLInputElement) {
    const input = document.createElement("input");
    input.type = original.type === "text" ? "text" : original.type;
    input.value = original.value;
    input.className = "toolbar__number-input";
    input.style.width = original.type === "text" ? "96px" : "56px";
    if (original.type === "number") {
      input.min = original.min;
      input.max = original.max;
      input.step = original.step;
    }
    input.placeholder = original.placeholder;
    input.setAttribute("aria-label", original.getAttribute("aria-label") || original.title || "");
    input.addEventListener("change", () => {
      original.value = input.value;
      original.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return input;
  }

  if (original instanceof HTMLSelectElement) {
    const select = document.createElement("select");
    select.className = "toolbar__select";
    for (const option of Array.from(original.options)) {
      const copy = document.createElement("option");
      copy.value = option.value;
      copy.textContent = option.textContent;
      select.appendChild(copy);
    }
    select.value = original.value;
    select.setAttribute("aria-label", original.getAttribute("aria-label") || original.title || "");
    select.addEventListener("change", () => {
      original.value = select.value;
      original.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return select;
  }

  if (original instanceof HTMLButtonElement) {
    const btn = document.createElement("button");
    btn.className = original.className;
    btn.title = original.title || "";
    btn.textContent = original.textContent?.trim() || "";
    for (const attr of Array.from(original.attributes)) {
      if (attr.name.startsWith("data-")) btn.setAttribute(attr.name, attr.value);
    }
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      original.click();
    });
    return btn;
  }

  return null;
}

function createProxyButton(original: HTMLElement): HTMLElement | null {
  if (original instanceof HTMLButtonElement) {
    const btn = document.createElement("button");
    btn.className = original.className;
    btn.title = original.title || "";
    if (original.classList.contains("active")) btn.classList.add("active");

    const icon = original.querySelector(".toolbar__btn-icon");
    const isIconOnly = original.classList.contains("toolbar__btn-icon-only");

    if (icon) {
      btn.appendChild(icon.cloneNode(true));
    } else if (isIconOnly) {
      btn.textContent = original.textContent?.trim() || "";
    } else {
      const txt = original.querySelector(".toolbar__btn-text");
      if (txt) btn.appendChild(txt.cloneNode(true));
    }

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      original.click();
      const m = document.getElementById("overflow-menu");
      if (m) m.classList.add("hidden");
    });

    return btn;
  }

  if (original instanceof HTMLSelectElement) {
    const select = original.cloneNode(true) as HTMLSelectElement;
    select.value = original.value;
    select.className = original.className;

    select.addEventListener("change", () => {
      original.value = select.value;
      original.dispatchEvent(new Event("change", { bubbles: true }));
    });

    return select;
  }

  if (original instanceof HTMLInputElement && original.type === "color") {
    const input = document.createElement("input");
    input.type = "color";
    input.value = original.value;
    input.className = original.className;
    input.title = original.title || "";
    input.setAttribute("aria-label", original.getAttribute("aria-label") || original.title || "");

    input.addEventListener("input", () => {
      original.value = input.value;
      original.dispatchEvent(new Event("input", { bubbles: true }));
    });

    return input;
  }

  if (original instanceof HTMLInputElement && original.type === "number") {
    const input = document.createElement("input");
    input.type = "number";
    if (original.min) input.min = original.min;
    if (original.max) input.max = original.max;
    if (original.step) input.step = original.step;
    input.value = original.value;
    input.className = original.className;
    input.title = original.title || "";
    input.setAttribute("aria-label", original.getAttribute("aria-label") || original.title || "");

    input.addEventListener("change", () => {
      original.value = input.value;
      original.dispatchEvent(new Event("change", { bubbles: true }));
    });

    return input;
  }

  return null;
}

/**
 * The image/figure section of the ONE secondary bar: the commands that are the
 * photo's own (size, aspect lock, the hand-set X/Y of a free element, style,
 * caption). The commands every element shares live in `element-bar.ts`.
 */
function setupImageToolbar(view: EditorView): void {
  const toolbar = document.getElementById("image-toolbar");
  if (!toolbar) return;

  toolbar.addEventListener("mousedown", (e) => {
    // Keep native controls interactive (text fields, dropdowns, color swatches)
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT") return;
    e.preventDefault();
  });
  toolbar.addEventListener("keydown", (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT") {
      e.stopPropagation();
    }
  });

  const btnAspectLock = document.getElementById("img-aspect-lock");
  const inputWidth = document.getElementById("img-width") as HTMLInputElement | null;
  const inputHeight = document.getElementById("img-height") as HTMLInputElement | null;
  const inputX = document.getElementById("img-x") as HTMLInputElement | null;
  const inputY = document.getElementById("img-y") as HTMLInputElement | null;

  btnAspectLock?.addEventListener("click", async () => {
    const info = await getSelectedImage(view);
    if (!info) return;
    void setImageAspectLocked(view, !info.node.attrs.aspectLocked);
  });

  inputWidth?.addEventListener("change", () => {
    const val = parseInt(inputWidth.value, 10);
    if (isNaN(val) || val < 20) return;
    void setImageWidth(view, val);
  });
  inputHeight?.addEventListener("change", () => {
    const val = parseInt(inputHeight.value, 10);
    if (isNaN(val) || val < 20) return;
    void setImageHeight(view, val);
  });

  // T1.5: X/Y position a FREE element by hand. X is the left edge measured
  // from the column's left; Y is the distance below the anchor block.
  inputX?.addEventListener("change", async () => {
    const v = parseFloat(inputX.value);
    if (!isFinite(v)) return;
    const { setFreePosition } = await import("./free-commands");
    setFreePosition(view, { xFrom: "left", xOff: v });
  });
  inputY?.addEventListener("change", async () => {
    const v = parseFloat(inputY.value);
    if (!isFinite(v)) return;
    const { setFreePosition } = await import("./free-commands");
    setFreePosition(view, { yOff: v });
  });
  // Live values while a free element is dragged on the canvas.
  window.addEventListener("aurawrite:free-position-preview", (e) => {
    const d = (e as CustomEvent).detail as { x: number; y: number } | undefined;
    if (!d) return;
    if (inputX) inputX.value = String(d.x);
    if (inputY) inputY.value = String(d.y);
  });

  // Phase 1 (enrichment): wire the "Style" section (dynamic, anti-bloat hook)
  void import("./image-style-toolbar").then((m) => m.setupImageStyleToolbar(view));
  // The commands every element shares, bound once for the whole bar.
  void import("./element-bar").then((m) => m.setupElementBar(view));
  void import("./element-shadow").then((m) => m.setupElementShadow(view));
}

/**
 * U4: the ONE secondary bar. It shows the common block plus the section of the
 * selected element's type; each module syncs the controls it owns.
 */
export function syncSecondaryToolbar(view: EditorView): void {
  // Cheap (one attr read, no geometry): the spacing select follows the caret.
  syncLineHeightSelect(view);
  syncParagraphSpacingInputs(view);
  syncParagraphIndentInputs(view);
  syncParagraphTabsInputs(view);
  syncDropCapInputs(view);
  const tableControls = document.getElementById("table-controls");
  const info = getSelectedElement(view, ELEMENT_KINDS);
  // A table is not an element: it gets its own block of controls, and it is the
  // reason the bar can be visible with nothing selected.
  const inTable = isInTable(view.state);
  // Set before any early return, so the block is not left shown behind a bar
  // that has just been hidden.
  if (tableControls) tableControls.hidden = !inTable;
  // These run on every transaction, also when the selection LEAVES an element.
  void import("./layers-panel").then((m) => m.syncLayersPanel(view));
  void import("./element-bar").then((m) => m.syncElementBar(view));
  void import("./element-shadow").then((m) => m.syncElementShadow(view));
  void import("./box-style-toolbar").then((m) => m.syncBoxToolbar(view));
  void import("./shape-toolbar").then((m) => m.syncShapeToolbar(view));
  void import("./bubble-toolbar").then((m) => m.syncBubbleToolbar(view));
  syncTableMenu(view);
  updateImageToolbar(view);
  const tabsOpen = getTabsMode();
  if (tabsOpen) syncParagraphTabsInputs(view);
  const tabControls = document.getElementById("tab-controls");
  if (tabControls) tabControls.hidden = !tabsOpen;
  // The contextual row is an inspector: it exists while there is something to
  // inspect. It is one of the secondary bar's rows, and its visibility has ONE
  // owner — `secondary-bar.ts` — so it never competes with find or OCR.
  const shown = !!info || inTable || tabsOpen;
  setSecondaryRowOpen("context", shown);
  if (!shown) return;
  // Which block of controls the bar shows comes from the element table: the
  // image/figure section, the box section or the shape section. Inside a table
  // there is no element, so no element section is shown.
  const section = info ? elementTypeOf(info.node)?.toolbarSection ?? "image" : null;
  const imageControls = document.getElementById("image-controls");
  const boxControls = document.getElementById("box-controls");
  const shapeControls = document.getElementById("shape-controls");
  const bubbleControls = document.getElementById("bubble-controls");
  // Il titolo della riga: che cosa si sta guardando, come «Image selected» nel modello.
  const contextTitle = document.getElementById("context-title");
  if (contextTitle) {
    const nome =
      section === "image"
        ? "Image"
        : section === "box"
          ? "Text box"
          : section === "shape"
            ? "Shape"
            : section === "bubble"
              ? "Speech balloon"
              : inTable
                ? "Table"
                : tabsOpen
                  ? "Tabs"
                  : "";
    contextTitle.innerHTML = nome ? `${nome} <small>selected</small>` : "";
    contextTitle.hidden = !nome;
  }
  if (imageControls) imageControls.hidden = section !== "image";
  if (boxControls) boxControls.hidden = section !== "box";
  if (shapeControls) shapeControls.hidden = section !== "shape";
  if (bubbleControls) bubbleControls.hidden = section !== "bubble";
}

export function updateImageToolbar(view: EditorView): void {
  const toolbar = document.getElementById("image-toolbar");
  if (!toolbar) return;

  void (async () => {
    // U4: the figure caption section follows every selection change.
    void import("./figure-toolbar").then((m) => m.syncFigureControls(view));
    const info = await getSelectedImage(view);
    if (!info) return;
    const attrs = info.node.attrs;
    // The shared commands (Free, alignment, condition, rotation, mirroring,
    // opacity, delete) are synced by `element-bar.ts`; here only what is the
    // photo's own.
    const isFree = !!attrs.free;
    const btnAspectLock = document.getElementById("img-aspect-lock");
    btnAspectLock?.classList.toggle("image-toolbar__btn--active", attrs.aspectLocked !== false);

    const inputWidth = document.getElementById("img-width") as HTMLInputElement | null;
    const inputHeight = document.getElementById("img-height") as HTMLInputElement | null;

    if (inputWidth) {
      const w = attrs.width as number | null;
      inputWidth.value = w ? String(w) : "";
    }
    if (inputHeight) {
      const h = attrs.height as number | null;
      inputHeight.value = h ? String(h) : "";
    }

    // T1.5: X/Y fields exist only in Free; they show the element's own position.
    const xField = document.getElementById("img-x-field");
    const yField = document.getElementById("img-y-field");
    const freeSpec = isFree ? parseFreeSpec(attrs.free) : null;
    if (xField instanceof HTMLElement) xField.hidden = !isFree;
    if (yField instanceof HTMLElement) yField.hidden = !isFree;
    const inputX = document.getElementById("img-x") as HTMLInputElement | null;
    const inputY = document.getElementById("img-y") as HTMLInputElement | null;
    if (isFree && freeSpec && inputX && inputY) {
      const nodeDom = view.nodeDOM(info.pos);
      const width =
        freeElementWidth(info.node) ??
        (nodeDom instanceof HTMLElement ? Math.round(nodeDom.offsetWidth) : 0);
      const column = textColumn(view.dom as HTMLElement);
      inputX.value = String(Math.round(freeLeftPx(column, freeSpec, width) - column.left));
      inputY.value = String(Math.round(freeSpec.yOff));
    }

    // Phase 1 (enrichment): sync the "Style" section (thin hook)
    void import("./image-style-toolbar").then((m) => m.syncImageStyleControls(view));
  })();
}
