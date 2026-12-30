// ============================================================================
// Moving a section by name.
//
// The gesture exists — drag the row onto another one — and the function behind it
// exists too (`persistMove`, project-dnd.ts: it writes `parent_id` and
// `order_index`, compacts the orders on both sides and reloads the sections). What
// was missing is the step before it: the gesture carries an id, and a command
// carries a name.
//
// So this file is that step: `resolveSection` is PURE — name in, id and position
// out, or the reason it cannot be done — and it imports nothing but the type of a
// section, so a test can check it without a window. `section-move.ts` is the thin
// half that calls `persistMove`.
//
// Projects and documents are NOT here. A project's order only exists in the
// Manual sort mode (`project-list-dnd.ts` is alive only there), so a command would
// be a silent no-op in every other mode; and moving a document lives inside the
// drag handler (`project-dnd.ts:328-380`), which is a job of its own.
// ============================================================================

import type { Section } from "../types/database";

export interface SectionMove {
  id: string;
  /** The section that will contain it, or null for the root. */
  parentId: string | null;
  /** 0-based position among the siblings it will have. */
  index: number;
  /** What the result should read like ("under Draft", "at the root"). */
  where: string;
  /** How many siblings there will be, it included. */
  of: number;
}

export type SectionResolution =
  | { ok: true; move: SectionMove }
  | { ok: false; reason: string };

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The parent id of a section, or null for the root. */
function parentIdOf(section: Section): string | null {
  return section.parent_id ?? null;
}

/** Every section whose name matches, case and outer spaces ignored. */
function sectionsNamed(list: readonly Section[], name: string): Section[] {
  return list.filter((section) => sameName(section.name, name));
}

/** The destination parent named by the move, or null for the root; refuses missing or repeated names. */
function parentOf(
  list: readonly Section[],
  parentName: string | null | undefined,
): { ok: true; parent: Section | null } | { ok: false; reason: string } {
  const wantedParent = (parentName ?? "").trim();
  if (!wantedParent) return { ok: true, parent: null };
  const parents = sectionsNamed(list, wantedParent);
  if (parents.length === 0) {
    return { ok: false, reason: `No section is named "${wantedParent}".` };
  }
  if (parents.length > 1) {
    return {
      ok: false,
      reason: `${parents.length} sections are named "${wantedParent}": the destination is ambiguous.`,
    };
  }
  return { ok: true, parent: parents[0] };
}

/** The refusal when the move would put a section inside itself or one of its descendants. */
function selfMoveError(
  list: readonly Section[],
  named: readonly Section[],
  parent: Section,
): SectionResolution | null {
  for (const candidate of named) {
    if (parent.id === candidate.id || isInside(list, candidate.id, parent.id)) {
      return { ok: false, reason: `"${candidate.name}" cannot be moved inside itself.` };
    }
  }
  return null;
}

/** Restringe le candidate a quelle che stanno sotto la sezione nominata in `from`. */
function sourceOf(
  list: readonly Section[],
  named: readonly Section[],
  wanted: string,
  fromName: string | null | undefined,
): { ok: true; named: readonly Section[] } | { ok: false; reason: string } {
  const wantedFrom = (fromName ?? "").trim();
  if (!wantedFrom) return { ok: true, named };
  const sources = sectionsNamed(list, wantedFrom);
  if (sources.length === 0) {
    return { ok: false, reason: `No section is named "${wantedFrom}".` };
  }
  if (sources.length > 1) {
    return {
      ok: false,
      reason: `${sources.length} sections are named "${wantedFrom}": say which one it is by another name.`,
    };
  }
  const source = sources[0];
  const filtered = named.filter((section) => parentIdOf(section) === source.id);
  if (filtered.length === 0) {
    return { ok: false, reason: `"${source.name}" has no section named "${wanted}".` };
  }
  return { ok: true, named: filtered };
}

/** The one section named, or the ambiguity refusal (different with or without a destination). */
function matchedSection(
  named: readonly Section[],
  contextual: boolean,
  wanted: string,
): { ok: true; section: Section } | { ok: false; reason: string } {
  if (named.length > 1) {
    return {
      ok: false,
      reason: contextual
        ? `${named.length} sections are named "${wanted}": the move is ambiguous.`
        : `${named.length} sections are named "${wanted}": say which parent with "to".`,
    };
  }
  return { ok: true, section: named[0] };
}

/** The siblings a section will have under parentId, in order, excluding itself. */
function siblingsOf(
  list: readonly Section[],
  parentId: string | null,
  excludeId: string,
): Section[] {
  return list
    .filter((other) => parentIdOf(other) === parentId && other.id !== excludeId)
    .sort((a, b) => a.order_index - b.order_index);
}

/** The 0-based insertion index for a 1-based position among siblingCount siblings. */
function sectionIndex(position: number, siblingCount: number): number {
  const asked = Math.round(Number(position));
  return Number.isFinite(asked)
    ? Math.max(0, Math.min(siblingCount, asked - 1))
    : siblingCount;
}

/** The parent the section will really land under, for the answer. */
function destinationParent(
  list: readonly Section[],
  parent: Section | null,
  parentId: string | null,
): Section | null {
  return parent ?? (parentId ? (list.find((other) => other.id === parentId) ?? null) : null);
}

/**
 * Find the section `name` refers to, and where the caller wants it to go.
 *
 * `position` is 1-based, as a person counts: 1 is the first sibling. A position
 * past the end lands at the end instead of failing — a command that puts something
 * last should not need to know how many siblings there are.
 */
export function resolveSection(
  list: readonly Section[],
  name: string,
  position: number,
  parentName?: string | null,
  fromName?: string | null,
): SectionResolution {
  const wanted = (name ?? "").trim();
  if (!wanted) return { ok: false, reason: "move needs the section's name (the `name` argument)." };

  const parentResult = parentOf(list, parentName);
  if (!parentResult.ok) return parentResult;
  const parent = parentResult.parent;

  let named: readonly Section[] = sectionsNamed(list, wanted);
  if (named.length === 0) return { ok: false, reason: `No section is named "${wanted}".` };

  // `from` è la sezione che contiene ora l'omonima da spostare: restringe le
  // candidate a quelle che stanno sotto quel padre. Senza `from` e con omonime
  // resta l'ambiguità; `to` resta il padre di destinazione.
  const sourceResult = sourceOf(list, named, wanted, fromName);
  if (!sourceResult.ok) return sourceResult;
  named = sourceResult.named;

  // «Dentro sé stessa» si guarda prima dell'ambiguità: una sezione non è figlia
  // di sé stessa, e il rifiuto deve dire la ragione vera.
  if (parent) {
    const selfError = selfMoveError(list, named, parent);
    if (selfError) return selfError;
  }

  const contextual = Boolean(parent || (fromName ?? "").trim());
  const matched = matchedSection(named, contextual, wanted);
  if (!matched.ok) return matched;
  const section = matched.section;
  const parentId = parent ? parent.id : parentIdOf(section);

  const siblings = siblingsOf(list, parentId, section.id);
  const index = sectionIndex(position, siblings.length);
  const resultingParent = destinationParent(list, parent, parentId);
  return {
    ok: true,
    move: {
      id: section.id,
      parentId,
      index,
      // Senza `to` la sezione resta dov'è: il "dove" è il padre che ha già, non la radice.
      where: resultingParent ? `under "${resultingParent.name}"` : "at the root",
      of: siblings.length + 1,
    },
  };
}

/** Is `candidateId` somewhere inside `ancestorId`? (the same walk as isDescendantOf,
 *  on the list we were given, so the resolution stays pure.) */
function isInside(list: readonly Section[], ancestorId: string, candidateId: string): boolean {
  let current = list.find((section) => section.id === candidateId);
  const seen = new Set<string>();
  while (current) {
    const next = parentIdOf(current);
    if (next === null) return false;
    if (next === ancestorId) return true;
    if (seen.has(next)) return false; // a cycle would be a broken database, not a move
    seen.add(next);
    current = list.find((section) => section.id === next);
  }
  return false;
}
