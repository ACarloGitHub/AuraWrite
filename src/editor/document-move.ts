// ============================================================================
// Moving a document — the half that writes.
//
// `resolveDocument` (document-order.ts) decides WHAT to move and where; this file
// writes what the drag of a document row already wrote (the order of the
// destination section, the old one when the section changes, the moved
// document's section) and reloads the panel from the database. The drag handler
// (`project-dnd.ts`) calls `moveDocumentTo` too, so the gesture and the command
// end in the same place.
// ============================================================================

import { updateDocument, updateDocumentsOrder } from "../database/db";
import type { Document } from "../types/database";
import { currentProject, documents, sections } from "./project-state";
import { loadSections } from "./project-panel";
import { resolveDocument } from "./document-order";

/** The other documents of a section, in order_index order. */
function sectionDocuments(docs: readonly Document[], sectionId: string, excludeId: string): Document[] {
  return docs
    .filter((d) => d.section_id === sectionId && d.id !== excludeId)
    .sort((a, b) => a.order_index - b.order_index);
}

/** The [id, order] pairs of a list, numbered from zero. */
function orderPairs(docs: readonly Document[]): [string, number][] {
  return docs.map((d, i) => [d.id, i] as [string, number]);
}

/** Clamp a move index into [0, length], rounded to the nearest integer. */
function clampMoveIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length, Math.round(index)));
}

/** Write both orders and, when the section changes, the document's new section and position. */
async function writeDocumentMove(
  doc: Document,
  toSectionId: string,
  at: number,
  destination: Document[],
): Promise<void> {
  const fromSectionId = doc.section_id;
  await updateDocumentsOrder(orderPairs(destination));
  if (fromSectionId !== toSectionId) {
    const origin = sectionDocuments(documents, fromSectionId, doc.id);
    await updateDocumentsOrder(orderPairs(origin));
    doc.section_id = toSectionId;
    doc.order_index = at;
    doc.updated_at = Date.now();
    await updateDocument(doc);
  }
}

/** Write the move: `index` is 0-based among the destination section's documents. */
export async function moveDocumentTo(docId: string, toSectionId: string, index: number): Promise<boolean> {
  const doc = documents.find((d) => d.id === docId);
  if (!doc) return false;
  const destination = sectionDocuments(documents, toSectionId, docId);
  const at = clampMoveIndex(index, destination.length);
  destination.splice(at, 0, doc);
  try {
    await writeDocumentMove(doc, toSectionId, at, destination);
  } catch (e) {
    console.error("[documents] the move failed:", e);
    return false;
  }
  // Sezioni e documenti si rileggono dal database per intero dal solo posto che
  // li possiede (`loadSections`): un refresh della sola sezione lasciava le altre
  // righe ferme sulla verità di prima.
  if (currentProject) await loadSections(currentProject.id);
  return true;
}

/** Resolve the title and move the document with the same writer the drag calls. */
export async function moveDocument(
  title: string,
  position: number,
  toSectionName?: string | null,
  fromSectionName?: string | null,
): Promise<{ ok: boolean; text: string }> {
  if (!currentProject) return { ok: false, text: "move needs an open project: no project is open." };
  const resolved = resolveDocument(documents, sections, title, position, toSectionName, fromSectionName);
  if (!resolved.ok) return { ok: false, text: resolved.reason };
  const { move } = resolved;
  const done = await moveDocumentTo(move.id, move.sectionId, move.index);
  if (!done) return { ok: false, text: `"${title}" was not moved: the database refused the change.` };
  return {
    ok: true,
    text: `Moved "${title}" to position ${move.index + 1} of ${move.of} in "${move.sectionName}".`,
  };
}
