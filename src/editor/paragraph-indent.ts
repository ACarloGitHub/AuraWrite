/**
 * E2 — paragraph indents: left, right, first line (the Word `w:ind` trio).
 *
 * Values in cm (Word's dialog unit), null = no indent. The first line is
 * SIGNED: negative = hanging (sporgente), the first line starts left of the
 * block's other lines, as in Word and as CSS text-indent draws it.
 *
 * The screen renders margin-left/right + text-indent (inline variables
 * --aw-il/--aw-ir/--aw-if, 05-document.css). The calculator shortens the
 * lines by the same numbers: a float's intrusion is counted only for the
 * part that reaches past the indent (a left indent can clear a left float),
 * and the first line alone carries the first-line indent. A paragraph with
 * a first-line indent is measured line by line (the mixed lane), because
 * its first line is not as wide as the others.
 *
 * Scope, like E1: flow paragraphs/headings and table cells. Lists indent by
 * nesting, not by this attribute (their measurement is one text flow).
 */
import type { EditorView } from "prosemirror-view";
import type { Node as PMNode } from "prosemirror-model";
import type { Transaction, EditorState } from "prosemirror-state";

export const CM_TO_PX = 96 / 2.54;
/** Word counts twentieths of a point: 1440 twips per inch, 2.54 cm per inch. */
export const CM_TO_TWIP = 1440 / 2.54;

export interface LineIndent {
  left: number;
  right: number;
  first: number;
}

const NO_INDENT: LineIndent = { left: 0, right: 0, first: 0 };

/** A positive indent in cm, converted to px; zero for missing or non-positive values. */
function positiveIndentPx(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n * CM_TO_PX : 0;
}

/** The node's indent in px; zero when it carries none. */
export function lineIndentOf(node: PMNode): LineIndent {
  const a = node.attrs ?? {};
  const f = Number(a.indentFirst);
  const left = positiveIndentPx(a.indentLeft);
  const right = positiveIndentPx(a.indentRight);
  const first = Number.isFinite(f) ? f * CM_TO_PX : 0;
  if (!left && !right && !first) return NO_INDENT;
  return { left, right, first };
}

/** Round a centimetre value to the two decimals the fields carry. */
function roundCm(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Read a cm attribute from markup (export, paste, DOCX import). */
export function parseIndentCm(raw: string | null): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? roundCm(n) : null;
}

const isTextBlock = (name: string): boolean => name === "paragraph" || name === "heading";
const measuredParent = (name: string): boolean =>
  name === "doc" || name === "table_cell" || name === "table_header";

export type IndentField = "indentLeft" | "indentRight" | "indentFirst";

/** Mark one block with the field's value; true when it actually changed. */
function applyIndent(
  tr: Transaction,
  node: PMNode,
  pos: number,
  field: IndentField,
  cm: number | null,
): boolean {
  if (node.attrs[field] === cm) return false;
  tr.setNodeMarkup(pos, undefined, { ...node.attrs, [field]: cm });
  return true;
}

/** The text block at the caret, with where it starts, when its parent is measured. */
function caretIndentTarget(state: EditorState): { node: PMNode; pos: number } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (isTextBlock(node.type.name)) {
      return measuredParent($from.node(d - 1).type.name) ? { node, pos: $from.before(d) } : null;
    }
  }
  return null;
}

/** The text blocks in a range, with their positions, whose parent is measured. */
function rangeIndentTargets(state: EditorState, from: number, to: number): { node: PMNode; pos: number }[] {
  const targets: { node: PMNode; pos: number }[] = [];
  state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (isTextBlock(node.type.name)) {
      if (parent && measuredParent(parent.type.name)) targets.push({ node, pos });
      return false;
    }
    return true;
  });
  return targets;
}

/** Apply one field to the selection's blocks (caret: its block), as E1 does. */
export function setParagraphIndent(
  view: EditorView,
  field: IndentField,
  cm: number | null,
): void {
  const { state } = view;
  const { from, to, empty } = state.selection;
  const tr = state.tr;
  let changed = false;
  if (empty) {
    const target = caretIndentTarget(state);
    if (target && applyIndent(tr, target.node, target.pos, field, cm)) changed = true;
  } else {
    for (const { node, pos } of rangeIndentTargets(state, from, to)) {
      if (applyIndent(tr, node, pos, field, cm)) changed = true;
    }
  }
  if (changed) view.dispatch(tr);
}

function shownBlock(view: EditorView): PMNode | null {
  let { $from } = view.state.selection;
  if ($from.depth === 0) {
    const pos = Math.min(view.state.selection.from + 1, view.state.doc.content.size);
    $from = view.state.doc.resolve(pos);
  }
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (isTextBlock(node.type.name)) return node;
  }
  return null;
}

const FIELD_IDS: Array<{ id: string; field: IndentField }> = [
  { id: "inp-indent-left", field: "indentLeft" },
  { id: "inp-indent-right", field: "indentRight" },
  { id: "inp-indent-first", field: "indentFirst" },
];

/** The text a field shows for the block's value: the number, or empty. */
function indentFieldText(node: PMNode | null, field: IndentField): string {
  const v = node?.attrs?.[field];
  return typeof v === "number" ? String(v) : "";
}

/** Write one field from the block's value, unless the field has the focus. */
function syncIndentField(node: PMNode | null, id: string, field: IndentField): void {
  const inp = document.getElementById(id) as HTMLInputElement | null;
  if (!inp) return;
  const text = indentFieldText(node, field);
  if (document.activeElement !== inp && inp.value !== text) inp.value = text;
}

/** The fields say what the shown block carries; empty means no indent. */
export function syncParagraphIndentInputs(view: EditorView): void {
  const node = shownBlock(view);
  for (const { id, field } of FIELD_IDS) syncIndentField(node, id, field);
}

/** The clamped centimetre value a field's text asks for; null clears the indent. */
function indentCmFromField(field: IndentField, raw: string): number | null {
  if (raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  // Word keeps indents inside the text column; the first line may hang.
  const lim = 12;
  return roundCm(Math.max(field === "indentFirst" ? -lim : 0, Math.min(lim, n)));
}

/** Enter commits the field (blur); Escape puts it back to the document's value. */
function onIndentFieldKey(
  getView: () => EditorView | null,
  inp: HTMLInputElement,
  field: IndentField,
  e: KeyboardEvent,
): void {
  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
  if (e.key === "Escape") {
    const view = getView();
    if (view) {
      // The field has the focus, so the sync skips it: put the document's
      // value back here, before the blur lets the typed one through.
      inp.value = indentFieldText(shownBlock(view), field);
      syncParagraphIndentInputs(view);
    }
    view?.focus();
  }
}

/** Wire the three fields of the Paragraph panel (shared with the spacing). */
export function setupParagraphIndent(getView: () => EditorView | null): void {
  for (const { id, field } of FIELD_IDS) {
    const inp = document.getElementById(id) as HTMLInputElement | null;
    if (!inp) continue;
    inp.addEventListener("change", () => {
      const view = getView();
      if (!view) return;
      const cm = indentCmFromField(field, inp.value.trim());
      setParagraphIndent(view, field, cm);
      view.focus();
    });
    inp.addEventListener("keydown", (e) => onIndentFieldKey(getView, inp, field, e));
  }
}
