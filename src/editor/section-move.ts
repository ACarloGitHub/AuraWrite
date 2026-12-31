// ============================================================================
// Moving a section by name — the half that writes.
//
// `resolveSection` (section-order.ts) decides WHAT to move and where; this file
// only calls `persistMove`, the function the drag of a row already calls, so the
// command and the gesture end in the same place. Kept apart from the resolution
// because that one is pure and this one touches the database.
// ============================================================================

import { sections } from "./project-state";
import { persistMove } from "./project-dnd";
import { renderProjectsList } from "./project-render";
import { resolveSection, type SectionMove } from "./section-order";

/** Write the move with the same function the drag calls; false when the database refuses. */
function persistSectionMove(move: SectionMove): Promise<boolean> {
  return persistMove(move.id, move.parentId, move.index);
}

/** The answer for a move that happened: position, total and where. */
function movedSectionText(name: string, move: SectionMove): string {
  return `Moved "${name}" to position ${move.index + 1} of ${move.of} ${move.where}.`;
}

/** The refusal when the database did not take the move. */
function notMovedResult(name: string): { ok: false; text: string } {
  return { ok: false, text: `"${name}" was not moved: the database refused the change.` };
}

/** Resolve the name and move the section, with the same function the drag calls. */
export async function moveSection(
  name: string,
  position: number,
  parentName?: string | null,
  fromName?: string | null,
): Promise<{ ok: boolean; text: string }> {
  const resolved = resolveSection(sections, name, position, parentName, fromName);
  if (!resolved.ok) return { ok: false, text: resolved.reason };
  const { move } = resolved;
  const done = await persistSectionMove(move);
  if (!done) return notMovedResult(name);
  // `persistMove` reloads the sections but does not redraw: in the drag the row is
  // already where the pointer left it, so nobody had to. A command has no pointer,
  // and without this the panel keeps showing the old order while the database has
  // the new one.
  renderProjectsList();
  return { ok: true, text: movedSectionText(name, move) };
}
