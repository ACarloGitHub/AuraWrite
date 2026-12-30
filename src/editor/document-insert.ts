// ============================================================================
// A document from a path, put into the one that is open.
//
// `insert_image` can put a picture in from a path; a document could only be
// opened (which REPLACES what is open) or dragged in with the mouse, and a drop
// of a non-image file does nothing (image-drop-plugin.ts). This module is the
// missing door: it reads a file, converts it with the importer the File > Open
// chain already uses for that extension, and inserts its top-level blocks after
// the block the caret is in — one transaction, so one Ctrl+Z takes it back.
//
// One reader per extension, all already in `src/formats/`: markdown, plain text,
// our own JSON, HTML and DOCX. ODT and PDF are declared stubs there (they return
// an empty string) and stay out, with the reason; a file whose extension is not
// in the list is refused with the list.
// ============================================================================

import { invoke } from "@tauri-apps/api/core";
import type { EditorView } from "prosemirror-view";
import { Node as PMNode } from "prosemirror-model";
import { fromMarkdown } from "../formats/markdown";
import { fromPlainText } from "../formats/txt";
import { fromDocx } from "../formats/docx";

/** The extensions this door accepts. Anything else is refused with this list. */
export const DOCUMENT_EXTENSIONS = ["md", "txt", "json", "html", "htm", "docx"] as const;

export interface InsertedDocument {
  /** How many top-level blocks arrived. */
  blocks: number;
  /** The extension it was read as. */
  format: string;
}

/** Read a text file by path — the command File > Open uses. */
async function readText(path: string): Promise<string> {
  return await invoke<string>("load_document", { path });
}

/** Read a binary file by path, as the DOCX importer needs it. */
async function readBinary(path: string): Promise<ArrayBuffer> {
  const base64 = await invoke<string>("load_binary_file", { path });
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** The file name: the last path segment, or the path itself. */
function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** The extension of a file name, in lowercase (or the whole name without a dot). */
function formatOf(name: string): string {
  return (name.split(".").pop() || "").toLowerCase();
}

/** Throws with the accepted list unless the extension is one this door reads. */
function requireReadableFormat(name: string, format: string): void {
  if ((DOCUMENT_EXTENSIONS as readonly string[]).includes(format)) return;
  throw new Error(
    `Not a document type AuraWrite reads: ".${format || "?"}" (${name}). Accepted: ${DOCUMENT_EXTENSIONS.join(", ")}. ODT and PDF are not readable yet.`,
  );
}

/** The top-level blocks of a parsed document, ready to be spliced in. */
function blocksOf(document: PMNode): PMNode[] {
  const nodes: PMNode[] = [];
  document.forEach((node) => nodes.push(node));
  return nodes;
}

/** The blocks of a text format: markdown, plain text or our JSON. */
function blocksFromText(
  format: string,
  text: string,
  schema: EditorView["state"]["schema"],
): PMNode[] {
  if (format === "md") return blocksOf(PMNode.fromJSON(schema, fromMarkdown(text)));
  if (format === "txt") return blocksOf(PMNode.fromJSON(schema, fromPlainText(text)));
  return blocksOf(PMNode.fromJSON(schema, JSON.parse(text)));
}

/** The file, converted into blocks with the importer that extension already has. */
async function blocksFrom(path: string, view: EditorView): Promise<{ nodes: PMNode[]; format: string }> {
  const schema = view.state.schema;
  // `editor.ts` wires listeners on `document` as it is imported, so it is loaded
  // only when an HTML or DOCX path actually needs its parser (the same door
  // toolbar.ts uses).
  const { parseHTML } = await import("./editor");
  const name = fileNameOf(path);
  const format = formatOf(name);
  requireReadableFormat(name, format);
  if (format === "docx") {
    return { nodes: blocksOf(parseHTML(await fromDocx(await readBinary(path)))), format };
  }
  if (format === "html" || format === "htm") {
    return { nodes: blocksOf(parseHTML(await readText(path))), format };
  }
  const text = await readText(path);
  return { nodes: blocksFromText(format, text, schema), format };
}

/** Splice the blocks after the block the caret is in, in one transaction. */
function insertAfterCaret(view: EditorView, nodes: PMNode[]): void {
  const { $head } = view.state.selection;
  const target = $head.after($head.depth);
  view.dispatch(view.state.tr.insert(target, nodes));
}

/**
 * Insert a document from `path` after the block the caret is in.
 *
 * Throws with a reason — never a silent no-op: a wrong extension, a file that is
 * not there, a document with nothing in it.
 */
export async function insertDocumentFromPath(
  view: EditorView,
  path: string,
): Promise<InsertedDocument> {
  const { nodes, format } = await blocksFrom(path, view);
  if (nodes.length === 0) {
    throw new Error(`The document "${fileNameOf(path)}" is empty: nothing to insert.`);
  }
  insertAfterCaret(view, nodes);
  return { blocks: nodes.length, format };
}