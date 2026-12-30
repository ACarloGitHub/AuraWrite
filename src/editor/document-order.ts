// ============================================================================
// Moving a document by title.
//
// The gesture exists (drag a document row into a section, at a position) and
// `moveDocumentTo` (document-move.ts) is the half that writes. What the gesture
// carries is an id, and a command carries a title — and titles repeat, so the
// section has to be named when one does. This file is that step: `resolveDocument`
// is PURE (documents and sections in, id and position out, or the reason it
// cannot be done), so a test can check it without a window.
// ============================================================================

import type { Document, Section } from "../types/database";

export interface DocumentMove {
  id: string;
  /** The section that will contain the document. */
  sectionId: string;
  /** 0-based position among the documents of that section. */
  index: number;
  /** The destination section's name, for the answer. */
  sectionName: string;
  /** How many documents the destination section will hold, it included. */
  of: number;
}

export type DocumentResolution =
  | { ok: true; move: DocumentMove }
  | { ok: false; reason: string };

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

function sectionNamed(
  sections: readonly Section[],
  name: string,
): { ok: true; section: Section } | { ok: false; reason: string } {
  const wanted = name.trim();
  const found = sections.filter((section) => sameName(section.name, wanted));
  if (found.length === 0) return { ok: false, reason: `No section is named "${wanted}".` };
  if (found.length > 1) {
    return {
      ok: false,
      reason: `${found.length} sections are named "${wanted}": say which one it is by another name.`,
    };
  }
  return { ok: true, section: found[0] };
}

/** The documents whose title matches `wanted` (trim + minuscole). */
function documentsTitled(docs: readonly Document[], wanted: string): Document[] {
  return docs.filter((doc) => sameName(doc.title, wanted));
}

/** Keeps only the documents of the section named `fromName`, or says why not. */
function documentsInSection(
  named: readonly Document[],
  sections: readonly Section[],
  fromName: string,
  wanted: string,
): { ok: true; named: Document[] } | { ok: false; reason: string } {
  const from = sectionNamed(sections, fromName);
  if (!from.ok) return from;
  const filtered = named.filter((doc) => doc.section_id === from.section.id);
  if (filtered.length === 0) {
    return { ok: false, reason: `"${from.section.name}" has no document titled "${wanted}".` };
  }
  return { ok: true, named: filtered };
}

/** The one document a list names, or the ambiguity reason. */
function singleDocument(
  named: readonly Document[],
  wanted: string,
): { ok: true; doc: Document } | { ok: false; reason: string } {
  if (named.length > 1) {
    return {
      ok: false,
      reason: `${named.length} documents are titled "${wanted}": say which section contains it with "from".`,
    };
  }
  return { ok: true, doc: named[0] };
}

/** The destination section: the one named `toName`, or the one that holds the document. */
function destinationOf(
  sections: readonly Section[],
  doc: Document,
  toName: string,
): { ok: true; section: Section } | { ok: false; reason: string } {
  let destination: Section | undefined;
  if (toName) {
    const to = sectionNamed(sections, toName);
    if (!to.ok) return to;
    destination = to.section;
  } else {
    destination = sections.find((section) => section.id === doc.section_id);
  }
  if (!destination) {
    return { ok: false, reason: `The section that contains "${doc.title}" is no longer in the project.` };
  }
  return { ok: true, section: destination };
}

/** The other documents of a section, in order. */
function siblingsOf(docs: readonly Document[], sectionId: string, excludeId: string): Document[] {
  return docs
    .filter((other) => other.section_id === sectionId && other.id !== excludeId)
    .sort((a, b) => a.order_index - b.order_index);
}

/** Where a 1-based position lands among `count` siblings: past the end it goes last. */
function landingIndex(position: number, count: number): number {
  const asked = Math.round(Number(position));
  return Number.isFinite(asked) ? Math.max(0, Math.min(count, asked - 1)) : count;
}

/**
 * Find the document `title` refers to and where it goes.
 *
 * `position` is 1-based as a person counts; past the end it lands last. `to` is
 * the destination section (omitted: the document stays in its own section).
 * `from` is the section that contains the document now: needed only when the
 * same title exists more than once.
 */
export function resolveDocument(
  docs: readonly Document[],
  sections: readonly Section[],
  title: string,
  position: number,
  toSectionName?: string | null,
  fromSectionName?: string | null,
): DocumentResolution {
  const wanted = (title ?? "").trim();
  if (!wanted) return { ok: false, reason: "move needs the document's title (the `name` argument)." };

  let named = documentsTitled(docs, wanted);
  if (named.length === 0) return { ok: false, reason: `No document is titled "${wanted}".` };

  const wantedFrom = (fromSectionName ?? "").trim();
  if (wantedFrom) {
    const narrowed = documentsInSection(named, sections, wantedFrom, wanted);
    if (!narrowed.ok) return narrowed;
    named = narrowed.named;
  }
  const matched = singleDocument(named, wanted);
  if (!matched.ok) return matched;
  const doc = matched.doc;

  const wantedTo = (toSectionName ?? "").trim();
  const dest = destinationOf(sections, doc, wantedTo);
  if (!dest.ok) return dest;
  const destination = dest.section;

  const siblings = siblingsOf(docs, destination.id, doc.id);
  const index = landingIndex(position, siblings.length);
  return {
    ok: true,
    move: {
      id: doc.id,
      sectionId: destination.id,
      index,
      sectionName: destination.name,
      of: siblings.length + 1,
    },
  };
}
