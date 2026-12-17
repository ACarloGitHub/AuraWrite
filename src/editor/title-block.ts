// ============================================================================
// The title block: name, format badge, saved mark.
//
// The block top-left is written by two doors that say different things: a file
// on disk has a name and a format, a document living in the project database has
// project / section / document. Name and breadcrumbs stay with their own door.
// What is the same for both is the format badge and the saved mark, and those
// live here: one writer each, so the two doors cannot tell two different truths
// about the same document.
//
// No imports on purpose: the file door (toolbar.ts) already imports the project
// door (project-panel.ts), so a module imported by both must import neither.
// ============================================================================

export interface DocumentState {
  path: string | null;
  format: string | null;
  isDirty: boolean;
  lastSavedContent: string | null;
  /** Where the saved copy of what the writer sees lives: nowhere yet, on disk, in a project. */
  savedIn: "none" | "file" | "project";
}

export const documentState: DocumentState = {
  path: null,
  format: null,
  isDirty: false,
  lastSavedContent: null,
  savedIn: "none",
};

const FORMAT_NAMES: Record<string, string> = {
  json: "JSON",
  md: "Markdown",
  txt: "Plain Text",
  html: "HTML",
  docx: "Word Document",
};

/**
 * The one writer of `#document-format`.
 *
 * The badge says what the saved copy is. A file has a format, and the word comes
 * from its extension. A document living in the project has no extension: the
 * badge says where it lives. Nothing saved yet: no badge, because there is
 * nothing to describe.
 */
function formatBadgeText(): string {
  if (documentState.savedIn === "project") return "Project";
  return documentState.savedIn === "file" && documentState.format
    ? FORMAT_NAMES[documentState.format] || documentState.format
    : "";
}

export function writeDocumentFormat(): void {
  const formatEl = document.getElementById("document-format");
  if (!formatEl) return;
  formatEl.textContent = formatBadgeText();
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
function savedMarkText(): string {
  // A document that has never been saved has no copy that could be out of date:
  // "saved" would be false, and the changes are already the asterisk's business.
  if (documentState.savedIn === "none") return "not saved yet";
  return documentState.isDirty ? "unsaved" : "saved";
}

export function updateDocumentDirtyMark(): void {
  const titleEl = document.getElementById("document-title");
  if (titleEl) titleEl.classList.toggle("dirty", documentState.isDirty);
  const saved = document.getElementById("doc-saved");
  if (!saved) return;
  saved.textContent = savedMarkText();
}

/**
 * Which document is in front of the writer, and where its saved copy lives.
 *
 * The doors that change it are not the same: a file (open, save with name), a
 * project document (the database), and the empty document of File > New or of an
 * emptied editor. The title bar cannot derive it from the project panel: a
 * project document stays selected after File > New, while the writer is looking
 * at a new empty document. So each door declares it here.
 *
 * Changing document also clears the modification mark: that mark belonged to the
 * document before.
 */
export function setDocumentHome(home: "none" | "file" | "project"): void {
  documentState.savedIn = home;
  documentState.isDirty = false;
  updateDocumentDirtyMark();
}