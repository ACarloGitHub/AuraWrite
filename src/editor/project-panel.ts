// ============================================================================
// Project Panel - Sidebar for projects/sections/documents
// ============================================================================

import {
  getProjects,
  getSections,
  getDocuments,
  getDocument,
  createProjectWithDefaults,
  createSection,
  createDocument,
  deleteProject,
  deleteSection,
  updateDocument,
  deleteDocument,
  saveDocumentVersion,
  getLatestVersion,
} from "../database/db";
import type { Project, Section, Document } from "../types/database";
import { sendProgrammaticMessage } from "../ai-panel/chat";
import { setLoading as setLoadingState } from "../loading-state";
import { showErrorToast } from "../error-boundary";
import { createProjectFromTemplate } from "../templates/apply";
import { documentLanguageOverride, languageFromDocumentJson } from "./document-language";
import { togglePanel } from "../ui/panels";
import {
  currentProject,
  currentSection,
  currentDocument,
  expandedSections,
  projects,
  sections,
  documents,
  setCurrentProject,
  setCurrentSection,
  setCurrentDocument,
  setProjects,
  setSections,
  setDocuments,
  computeDepth,
} from "./project-state";
import {
  showSaveDialog,
  showDiscardConfirmDialog,
  showTemplateDialog,
  showNameDialog,
  showProjectAISettingsDialog,
  showConfirmDialog,
} from "./project-dialogs";
import type { TemplateDialogResult } from "./project-dialogs";
import {
  extractTextFromContent,
  countWordsInContent,
  indexDocumentForSearch,
  updateIndexIndicators,
} from "./project-indexing";
import { renderProjectsList, refreshActiveHighlight, refreshTitleBar } from "./project-render";
import { MAX_DEPTH } from "./project-dnd";

// Live re-exports (ESM live bindings): external consumers keep seeing fresh
// state. Never replace with copies (`const x = ...` would freeze the value).
export {
  currentProject,
  currentSection,
  currentDocument,
  expandedSections,
  projects,
  sections,
  documents,
} from "./project-state";

// Core-local state
let lastSavedContent: string | null = null;
let saveTimeout: ReturnType<typeof setTimeout> | null = null;

// Multibranch drag & drop state (pendingChild, MAX_DEPTH, instances, engine)
// lives in ./project-dnd.ts since phase 3 steps 5a/5b.

// Callbacks (set by main.ts)
let onDocumentSelect: ((doc: Document) => void) | null = null;
let onProjectChange: ((project: Project | null) => void) | null = null;
let getEditorContent: (() => string | null) | null = null;

// Config
const SAVE_DEBOUNCE_MS = 12000; // 12 seconds of inactivity

// ============================================================================
// INITIALIZATION
// ============================================================================

/** Current open project, if any. Exposed for the ebook export dialog. */
export function getCurrentProject(): Project | null {
  return currentProject;
}

export function initProjectPanel(
  callbacks: {
    onDocumentSelect?: (doc: Document) => void;
    onProjectChange?: (project: Project | null) => void;
    getEditorContent?: () => string | null;
  } = {}
): void {
  onDocumentSelect = callbacks.onDocumentSelect || null;
  onProjectChange = callbacks.onProjectChange || null;
  getEditorContent = callbacks.getEditorContent || null;

  const btnNewProject = document.getElementById("btn-new-project");
  btnNewProject?.addEventListener("click", handleNewProject);

  const btnBackProjects = document.getElementById("btn-back-projects");
  btnBackProjects?.addEventListener("click", async () => {
    const action = await handleCloseDocument();
    if (action === 'proceed') {
      setCurrentProject(null);
      setCurrentSection(null);
      setCurrentDocument(null);
      lastSavedContent = null;
      clearEditor();
      refreshTitleBar();
      renderProjectsList();
    }
  });

  const btnSaveDb = document.getElementById("btn-save-db");
  btnSaveDb?.addEventListener("click", handleSaveToDatabase);

  const btnReadProject = document.getElementById("btn-read-project");
  btnReadProject?.addEventListener("click", () => {
    if (!currentProject) return;
    sendProgrammaticMessage(`Read all documents in the project "${currentProject.name}" (project_id: "${currentProject.id}"). Use the read_project tool.`);
  });

  const btnAiSettings = document.getElementById("btn-ai-settings");
  btnAiSettings?.addEventListener("click", () => {
    if (currentProject) showProjectAISettingsDialog(currentProject);
  });

  const btnProjects = document.getElementById("btn-projects");
  btnProjects?.addEventListener("click", () => togglePanel("projects"));

  // Ascolta evento di modifica contenuto per auto-salvataggio
  window.addEventListener("aurawrite:content-changed", () => {
    scheduleAutoSave();
  });

  loadProjects();
}

// ============================================================================
// SAVE STATUS
// ============================================================================

function hasDocumentLanguageChanged(): boolean {
  if (!lastSavedContent) return false;
  const savedLanguage = languageFromDocumentJson(lastSavedContent);
  return (savedLanguage ?? null) !== documentLanguageOverride();
}

/**
 * Mostra dialog per chiedere se salvare le modifiche
 * @returns 'save' | 'dont-save' | 'cancel'
 */
function checkUnsavedChanges(): boolean {
  if (!currentDocument) return false;
  const currentContent = getEditorContent ? getEditorContent() : null;
  if (!currentContent) return false;

  // Compare extracted plain text, not raw JSON. ProseMirror normalizes the
  // loaded doc (adds attrs, reorders content) so editorView.state.doc.toJSON()
  // often differs in shape from the stored content_json, even when the text
  // is identical. Comparing text avoids false-positive "unsaved changes"
  // dialogs when the user navigates between template documents.
  const currentText = extractTextFromContent(currentContent).trim();
  const lastSavedText = lastSavedContent
    ? extractTextFromContent(lastSavedContent).trim()
    : null;

  // The document's language is part of the document even when not a character
  // moved: choosing it must reach the database with the next save.
  if (hasDocumentLanguageChanged()) return true;

  if (lastSavedText === null) {
    // No prior saved snapshot: editor has been loaded with a fresh doc that
    // has text content. Treat as "saved" — the user hasn't typed anything
    // and shouldn't be prompted on next switch.
    return currentText.length > 0;
  }

  return currentText !== lastSavedText;
}

function markContentSaved(content: string): void {
  lastSavedContent = content;
  updateSaveStatus();
  // The title block keeps its own copy of the same fact ("what the saved copy
  // is"), and nothing else tells it: without this signal it keeps saying
  // "unsaved" after the database has the current text. The block ignores it
  // when what the writer sees is a file rather than a project document.
  window.dispatchEvent(
    new CustomEvent("aurawrite:document-saved", { detail: { content } })
  );
}

function updateSaveStatus(): void {
  const hasUnsaved = checkUnsavedChanges();
  const statusEl = document.getElementById("save-status");
  if (statusEl) {
    statusEl.textContent = hasUnsaved ? "Unsaved..." : "Saved ✓";
    statusEl.className = hasUnsaved ? "save-status unsaved" : "save-status saved";
  }
}

function scheduleAutoSave(): void {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
  }
  saveTimeout = setTimeout(async () => {
    if (checkUnsavedChanges() && currentDocument) {
      console.log("Auto-saving document...");
      const content = getEditorContent ? getEditorContent() : null;
      if (content) {
        // Auto-salvataggio: salva senza creare versione
        await saveCurrentDocument(content, false);
      }
    }
  }, SAVE_DEBOUNCE_MS);
}

function documentWithContent(doc: Document, content: string): Document {
  return {
    ...doc,
    content_json: content,
    word_count: countWordsInContent(content),
    updated_at: Date.now(),
  };
}

/**
 * Salva il documento nel database
 * @param content Il contenuto JSON da salvare
 * @param createVersion Se true, crea una versione (salvataggio manuale)
 */
async function saveCurrentDocument(content: string, createVersion: boolean = false): Promise<boolean> {
  if (!currentDocument || !currentProject) return false;

  try {
    const updatedDoc: Document = documentWithContent(currentDocument, content);
    
    // Se è salvataggio manuale, crea prima una versione
    if (createVersion) {
      await saveDocumentVersion(updatedDoc);
    }
    
    await updateDocument(updatedDoc);
    setCurrentDocument(updatedDoc);
    markContentSaved(content);
    console.log(createVersion ? "Document saved (with version)" : "Document auto-saved");
    
    // Index for semantic search
    await indexDocumentForSearch(currentProject.id, updatedDoc.id, content);

    // Aggiorna gli indicatori di indicizzazione (rosso/giallo/verde).
    // try/catch separato: un errore qui non deve bloccare il save del documento.
    try {
      await updateIndexIndicators();
    } catch (statusError) {
      console.warn("Failed to update index indicators:", statusError);
    }

    return true;
  } catch (error) {
    console.error("Failed to save document:", error);
    showError("Could not save document");
    return false;
  }
}

async function saveSectionDocuments(projectId: string): Promise<{ saved: number; indexed: number }> {
  let saved = 0;
  let indexed = 0;

  // Save all documents that have content in the DB
  for (const section of sections) {
    const sectionDocs = await getDocuments(section.id);
    for (const doc of sectionDocs) {
      // Skip current doc — already saved above
      if (currentDocument && doc.id === currentDocument.id) continue;
      // Only save docs that have content
      if (doc.content_json && doc.content_json.trim() !== "") {
        try {
          await updateDocument(doc);
          saved++;
          // Index for semantic search
          await indexDocumentForSearch(projectId, doc.id, doc.content_json);
          indexed++;
        } catch (error) {
          console.error("Failed to save document:", doc.title, error);
        }
      }
    }
  }

  return { saved, indexed };
}

async function handleSaveToDatabase(): Promise<void> {
  if (!currentProject) {
    console.warn("No project selected");
    showError("No project selected");
    return;
  }

  let savedCount = 0;
  let indexedCount = 0;

  // Save current document content from editor first
  if (currentDocument && getEditorContent) {
    const content = getEditorContent();
    if (content) {
      const updatedDoc: Document = documentWithContent(currentDocument, content);
      try {
        await saveDocumentVersion(updatedDoc);
        await updateDocument(updatedDoc);
        setCurrentDocument(updatedDoc);
        markContentSaved(content);
        savedCount++;
        // Index for semantic search
        await indexDocumentForSearch(currentProject.id, updatedDoc.id, content);
        indexedCount++;
      } catch (error) {
        console.error("Failed to save current document:", error);
      }
    }
  }

  const rest = await saveSectionDocuments(currentProject.id);
  savedCount += rest.saved;
  indexedCount += rest.indexed;

  if (savedCount > 0) {
    showNotification(`Project saved (${savedCount} document${savedCount !== 1 ? "s" : ""}, ${indexedCount} indexed)`, "success");
  } else {
    showNotification("Nothing to save", "error");
  }

  // Aggiorna gli indicatori di indicizzazione per riflettere lo stato reale del DB.
  // try/catch separato: un errore qui non deve mascherare l'esito del save.
  try {
    await updateIndexIndicators();
  } catch (statusError) {
    console.warn("Failed to update index indicators:", statusError);
  }
}

// Text extraction / word counting / semantic indexing moved to
// ./project-indexing.ts (phase 3, step 3).

export async function handleSaveDocument(doc: Document): Promise<void> {
  if (currentDocument?.id === doc.id) {
    await handleSaveToDatabase();
    return;
  }

  const content = getEditorContent ? getEditorContent() : null;
  if (content && currentDocument) {
    const updatedDoc: Document = documentWithContent(currentDocument, content);
    try {
      await saveDocumentVersion(updatedDoc);
      await updateDocument(updatedDoc);
      markContentSaved(content);
    } catch (error) {
      console.error("Failed to save current document:", error);
    }
  }

  await selectDocument(doc);
  await handleSaveToDatabase();
}

export function showNotification(message: string, type: "success" | "error" | "indexing" | "info" = "success"): void {
  if (type === "indexing") {
    document.querySelectorAll(".project-toast.indexing").forEach((t) => t.remove());
  } else {
    document.querySelectorAll(".project-toast").forEach((t) => t.remove());
  }

  const toast = document.createElement("div");
  toast.className = `project-toast ${type}`;
  toast.textContent = message;
  const bgMap: Record<string, string> = {
    success: "#228822",
    error: "#cc0000",
    indexing: "#0066cc",
    info: "#d4a017",
  };
  toast.style.cssText = `
    position: fixed;
    bottom: 60px;
    left: 50%;
    transform: translateX(-50%);
    padding: 8px 16px;
    border-radius: 4px;
    font-size: 13px;
    z-index: 1000;
    background: ${bgMap[type] || bgMap.success};
    color: white;
    white-space: nowrap;
  `;
  document.body.appendChild(toast);
  if (type !== "indexing") {
    setTimeout(() => {
      if (toast.parentNode) {
        toast.remove();
      }
    }, 5000);
  }
}

function clearEditor(): void {
  const event = new CustomEvent("aurawrite:clear-editor");
  window.dispatchEvent(event);
}

async function revertDocumentToSaved(doc: Document): Promise<boolean> {
  try {
    const latestVersion = await getLatestVersion(doc.id);
    if (latestVersion && latestVersion.content_json) {
      // Ripristina il contenuto dal DB
      doc.content_json = latestVersion.content_json;
      // Aggiorna il documento nel DB
      await updateDocument(doc);
      console.log("Document reverted to last saved version");
    } else {
      // Nessuna versione salvata, documento vuoto
      doc.content_json = "";
      await updateDocument(doc);
    }
    return true;
  } catch (error) {
    console.error("Failed to revert document:", error);
    return false;
  }
}

/**
 * Gestisce la chiusura di un documento con modifiche non salvate
 * Mostra i dialog e gestisce le azioni
 * @returns 'proceed' se si può procedere, 'cancel' se l'utente annulla
 */
export async function handleCloseDocument(): Promise<'proceed' | 'cancel'> {
  const hasUnsaved = checkUnsavedChanges();
  
  if (!hasUnsaved) {
    return 'proceed';
  }
  
  // Mostra primo dialog
  const choice = await showSaveDialog();
  
  if (choice === 'cancel') {
    return 'cancel';
  }
  
  if (choice === 'save') {
    // Salva con versione
    const content = getEditorContent ? getEditorContent() : null;
    if (content && currentDocument) {
      const saved = await saveCurrentDocument(content, true);
      if (!saved) {
        return 'cancel'; // Salvataggio fallito
      }
    }
    return 'proceed';
  }
  
  if (choice === 'dont-save') {
    // Mostra secondo dialog di conferma
    const confirmed = await showDiscardConfirmDialog();
    
    if (!confirmed) {
      return 'cancel'; // Utente ha cliccato Go Back
    }
    
    // Carica l'ultima versione dal database
    if (currentDocument) {
      if (!(await revertDocumentToSaved(currentDocument))) {
        return 'cancel';
      }
    }
    return 'proceed';
  }
  
  return 'cancel';
}

// ============================================================================
// DATABASE OPERATIONS
// ============================================================================

async function loadProjects(): Promise<void> {
  try {
    setProjects(await getProjects());
    console.log("Projects from DB:", projects);
    console.log("Number of projects:", projects.length);
    renderProjectsList();
  } catch (error) {
    console.error("Failed to load projects:", error);
    showError("Could not load projects from database");
  }
}

async function loadDocumentsForSections(): Promise<void> {
  setDocuments([]);
  for (const section of sections) {
    const sectionDocs = await getDocuments(section.id);
    documents.push(...sectionDocs);
  }
}

/** Reloads a project's tree from the database: its sections and the documents
 *  of every one of them, then redraws the panel. The whole-panel state is
 *  built here and nowhere else — callers that write rows behind the panel's
 *  back (Extend to children) come back through this door. */
export async function loadSections(projectId: string): Promise<void> {
  try {
    setSections(await getSections(projectId));
    await loadDocumentsForSections();
    // Lo stato di espansione è deciso interamente dall'utente tramite
    // il toggle ▼/▶ o il click sulla sezione. Non forziamo nulla qui.
    // Al primo caricamento di un progetto le sezioni appaiono collassate.
    renderProjectsList();
  } catch (error) {
    console.error("Failed to load sections:", error);
  }
}

async function createProjectForChoice(
  result: TemplateDialogResult
): Promise<{ project: Project; sections: Section[] }> {
  if (result.templateType === "custom") {
    // Custom: use the legacy createProjectWithDefaults (empty project)
    const customResult = await createProjectWithDefaults(result.name, "custom");
    return { project: customResult.project, sections: [] };
  }
  // Template-based: use the new applyTemplate flow
  return createProjectFromTemplate({
    name: result.name,
    templateType: result.templateType,
    chefVariant: result.chefVariant,
    selectedStyle: result.selectedStyle,
    createSections: result.createSections,
    createDocuments: result.createDocuments,
  });
}

async function handleNewProject(): Promise<void> {
  const action = await handleCloseDocument();
  if (action === 'cancel') {
    return; // Utente ha annullato
  }

  // Show template dialog
  const result = await showTemplateDialog();
  if (!result) return;

  try {
    const projectResult = await createProjectForChoice(result);
    projects.push(projectResult.project);
    setCurrentProject(projectResult.project);
    setCurrentSection(null);
    setCurrentDocument(null);
    refreshTitleBar();
    setSections(projectResult.sections || []);
    // Load documents for all sections created by the template
    await loadDocumentsForSections();
    lastSavedContent = null;
    expandedSections.clear();
    clearEditor();
    renderProjectsList();

    if (onProjectChange) {
      onProjectChange(projectResult.project);
    }

    showNotification(`Project "${projectResult.project.name}" created!`, "success");
  } catch (error) {
    console.error("Failed to create project:", error);
    showNotification("Could not create project", "error");
  }
}

export async function handleDeleteProject(project: Project): Promise<void> {
  const confirmed = await showConfirmDialog(
    `Delete project "${project.name}"?`,
    "This will delete the project and all its sections, documents, and data. This action cannot be undone."
  );

  if (!confirmed) return;

  try {
    await deleteProject(project.id);
    setProjects(projects.filter(p => p.id !== project.id));
    if (currentProject?.id === project.id) {
      setCurrentProject(null);
      setCurrentSection(null);
      setCurrentDocument(null);
      refreshTitleBar();
    }
    renderProjectsList();
    console.log("Deleted project:", project.name);
  } catch (error) {
    console.error("Failed to delete project:", error);
    showError("Could not delete project");
  }
}

export async function handleDeleteSection(section: Section): Promise<void> {
  const confirmed = await showConfirmDialog(
    `Delete section "${section.name}"?`,
    "This will delete the section and all its documents. This action cannot be undone."
  );

  if (!confirmed) return;

  try {
    await deleteSection(section.id);
    setSections(sections.filter(s => s.id !== section.id));
    setDocuments(documents.filter(d => d.section_id !== section.id));
    if (currentSection?.id === section.id) {
      setCurrentSection(null);
      setCurrentDocument(null);
      refreshTitleBar();
    }
    renderProjectsList();
    console.log("Deleted section:", section.name);
  } catch (error) {
    console.error("Failed to delete section:", error);
    showError("Could not delete section");
  }
}

export async function handleDeleteDocument(doc: Document): Promise<void> {
  const confirmed = await showConfirmDialog(
    `Delete document "${doc.title}"?`,
    "This document will be permanently deleted. This action cannot be undone."
  );

  if (!confirmed) return;

  try {
    await deleteDocument(doc.id);
    setDocuments(documents.filter(d => d.id !== doc.id));
    if (currentDocument?.id === doc.id) {
      setCurrentDocument(null);
      clearEditor();
      refreshTitleBar();
    }
    renderProjectsList();
    console.log("Deleted document:", doc.title);
  } catch (error) {
    console.error("Failed to delete document:", error);
    showError("Could not delete document");
  }
}

// ENTITY INDEXING moved to ./project-indexing.ts (phase 3, step 3):
// isIndexing flag, handleIndexDocument/Section/Project, updateIndexIndicators,
// applyIndexStatus.

function newEntityId(): string {
  return `${Date.now()}-${crypto.randomUUID().slice(0, 9)}`;
}

export async function handleNewSection(projectId: string, parentId?: string): Promise<void> {
  // Limite di profondita': una sezione gia' al livello massimo non puo' avere
  // figli (coerente con il drag & drop multibranch, vedi computeDepth).
  if (parentId && computeDepth(parentId) >= MAX_DEPTH) {
    showNotification(
      `Cannot nest deeper: maximum depth is ${MAX_DEPTH} levels.`,
      "error",
    );
    return;
  }

  const name = await showNameDialog({
    title: "New section",
    label: "Section name",
    confirm: "Create",
  });
  if (!name) return;

  try {
    // order_index tra i fratelli dello stesso genitore (non su tutto il progetto)
    const orderIndex = sections.filter(
      (s) => (s.parent_id ?? null) === (parentId ?? null),
    ).length;

    const section: Section = {
      id: newEntityId(),
      project_id: projectId,
      parent_id: (parentId ?? null) as any, // null per sezioni top-level
      name,
      order_index: orderIndex,
      created_at: Date.now(),
      updated_at: Date.now(),
    };

    await createSection(section);
    sections.push(section);
    // La nuova sezione nasce aperta; se e' annidata espande anche il genitore
    // cosi' il figlio e' subito visibile.
    expandedSections.add(section.id);
    if (parentId) expandedSections.add(parentId);
    renderProjectsList();

    console.log("Created section:", section.name, parentId ? `(child of ${parentId})` : "(top-level)");
  } catch (error) {
    console.error("Failed to create section:", error);
    showError("Could not create section");
  }
}

export async function handleNewDocument(sectionId: string): Promise<void> {
  const title = await showNameDialog({
    title: "New document",
    label: "Document title",
    confirm: "Create",
  });
  if (!title) return;

  try {
    const document: Document = {
      id: newEntityId(),
      section_id: sectionId,
      title,
      content_json: "",
      status: undefined,
      word_count: 0,
      tags: undefined,
      order_index: documents.filter((d) => d.section_id === sectionId).length,
      created_at: Date.now(),
      updated_at: Date.now(),
    };

    await createDocument(document);
    documents.push(document);
    // Espande la sezione padre: il nuovo documento deve essere visibile.
    expandedSections.add(sectionId);
    renderProjectsList();

    console.log("Created document:", document.title);
  } catch (error) {
    console.error("Failed to create document:", error);
    showError("Could not create document");
  }
}

export async function selectDocument(doc: Document): Promise<void> {
  setLoadingState(true);
  setCurrentDocument(doc);
  // Sincronizza currentSection con la sezione del doc, così il title bar
  // e altre UI non restano con un currentSection stantio.
  const docSection = sections.find((s) => s.id === doc.section_id) || null;
  if (docSection) setCurrentSection(docSection);
  // Espone globalmente per debug
  (window as any).auraDocument = doc;
  // Read fresh document from DB to get latest content
  try {
    const freshDoc = await getDocument(doc.id);
    if (freshDoc) {
      setCurrentDocument(freshDoc);
      (window as any).auraDocument = freshDoc;
      lastSavedContent = freshDoc.content_json || null;
    } else {
      lastSavedContent = doc.content_json || null;
    }
  } catch (error) {
    console.error("Failed to load document from DB:", error);
    lastSavedContent = doc.content_json || null;
  }
  if (onDocumentSelect) {
    onDocumentSelect(currentDocument!);
  }
  refreshTitleBar();
  // Aggiorna subito la cornice di selezione (documento + sezione che lo
  // contiene) senza ricostruire tutta la lista: preserva scroll e istanze
  // SortableJS. (Bug del ritardo evidenziato da Carlo, 2026-06-26.)
  refreshActiveHighlight(currentDocument!.id, currentSection?.id ?? null);
  setTimeout(() => {
    setLoadingState(false);
  }, 100);
}

// RENDERING moved to ./project-render.ts (phase 3, step 4):
// refreshActiveHighlight, renderProjectsList, createActiveProjectElement,
// createProjectElement, createSectionElement, createDocumentElement,
// startInlineRename, closeAddMenus (+ its global click/Escape listeners).

// INLINE RENAME moved to ./project-render.ts (phase 3, step 4).

// MULTIBRANCH tree helpers (sectionById, childSectionsOf, computeDepth,
// subtreeHeight, isDescendantOf) live in ./project-state since step 1 of the
// refactoring plan.

// DnD persistence moved to ./project-dnd.ts (phase 3, step 5a):
// clearDropIndicators, flashSection, persistMove (DB order writes).
// DnD engine moved to ./project-dnd.ts (phase 3, step 5b):
// initSortable + onStart/onMove/onEnd, drag label, instances, pendingChild.

// Menu "+" dropdown global close listeners moved to ./project-render.ts
// (phase 3, step 4).

// DnD engine (initSortable + handlers + drag label + instances) moved to
// ./project-dnd.ts (phase 3, step 5b). renderProjectsList calls it via
// ./project-render.

export function selectProject(project: Project): void {
  setCurrentProject(project);
  setCurrentSection(null);
  setCurrentDocument(null);
  lastSavedContent = null; // Reset per nuovo progetto
  // Pulisce lo stato di espansione per evitare ID orfani di un progetto
  // precedente che colliderebbero con sezioni del nuovo progetto.
  expandedSections.clear();
  // Espone globalmente per debug
  (window as any).auraProject = project;
  (window as any).auraSection = null;
  (window as any).auraDocument = null;

  loadSections(project.id);

  if (onProjectChange) {
    onProjectChange(project);
  }

  refreshTitleBar();
}

export function toggleAndSelectSection(section: Section): void {
  // La "selezione" (cornice blu) di una sezione deriva esclusivamente dal
  // documento aperto al suo interno: aprire/chiudere una sezione NON la
  // seleziona. Qui si fa solo il toggle di espansione. (Carlo, 2026-06-26.)
  if (expandedSections.has(section.id)) {
    expandedSections.delete(section.id);
  } else {
    expandedSections.add(section.id);
  }

  renderProjectsList();
}

// ============================================================================
// HELPERS
// ============================================================================

function showError(message: string): void {
  // Un `alert` blocca la finestra e una persona deve chiuderlo: l'errore si dice
  // con il toast dell'app, che non ferma niente e sparisce da solo.
  showErrorToast(message);
}

// ============================================================================
// EXPORTS
// ============================================================================

function triggerSaveStatusCheck(): void {
  // Chiamato quando l'editor cambia — aggiorna solo lo stato visivo
  updateSaveStatus();
}

// Shared state (currentProject, currentSection, currentDocument, projects,
// sections, documents, expandedSections) is re-exported live from
// ./project-state — see the export block at the top of this file.
// Indexing handlers moved to ./project-indexing.ts and are re-exported to
// keep the public surface unchanged (toolbar.ts imports them from here).

export { triggerSaveStatusCheck, handleSaveToDatabase };
export { handleIndexDocument, handleIndexProject } from "./project-indexing";