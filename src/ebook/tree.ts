// Ebook tree helpers (F2).
//
// Utilities for working with the ebook working-folder tree returned by the
// backend (`ebook_work_list`).

import { CODEMIRROR_EXTENSIONS } from "../editor/codemirror-languages";
import type { EbookEntry } from "./types";

/** Visita una voce in profondità: le cartelle ricorrono, i file finiscono in out. */
function walkFiles(entry: EbookEntry, out: EbookEntry[]): void {
  if (entry.is_dir) {
    for (const child of entry.children) walkFiles(child, out);
  } else {
    out.push(entry);
  }
}

/** Collect every file (non-directory) entry in the tree, depth-first. */
export function collectFiles(entries: EbookEntry[]): EbookEntry[] {
  const out: EbookEntry[] = [];
  for (const entry of entries) walkFiles(entry, out);
  return out;
}

/** Cerca una voce per percorso relativo, in ordine e in profondità. */
function findEntryIn(entries: EbookEntry[], relativePath: string): EbookEntry | null {
  for (const entry of entries) {
    if (entry.relative_path === relativePath) return entry;
    if (entry.is_dir) {
      const found = findEntryIn(entry.children, relativePath);
      if (found) return found;
    }
  }
  return null;
}

/** Find an entry by its relative path. */
export function findEntry(entries: EbookEntry[], relativePath: string): EbookEntry | null {
  return findEntryIn(entries, relativePath);
}

/** Extension of a relative path, lowercased, without the dot. */
export function fileExtension(relativePath: string): string {
  const name = relativePath.split("/").pop() ?? "";
  const idx = name.lastIndexOf(".");
  return idx === -1 ? "" : name.slice(idx + 1).toLowerCase();
}

/** Whether the file is openable in CodeMirror (code mode, F3). */
export function isOpenableFile(entry: EbookEntry): boolean {
  if (entry.is_dir) return false;
  return CODEMIRROR_EXTENSIONS.includes(fileExtension(entry.relative_path));
}
