/**
 * E1 — paragraph spacing before/after (the Word `w:spacing` pair).
 *
 * The contract: a pt value on the paragraph or heading, null = the
 * stylesheet's own rhythm. The screen renders it as the block's margins
 * (CSS collapses neighbours to the larger), and the page calculator already
 * walks margins with Math.max(pendingAfter, before) — ONE model, so the
 * editor, the preview and the paper agree by construction. The probe keeps
 * measuring the plain stylesheet blocks: an attribute overrides the probe
 * for ITS node only (`spacingOverride`), never the shared base.
 *
 * The value rides as data-space-before/after plus the inline variables
 * --aw-sb/--aw-sa (05-document.css turns them into margins), so the HTML
 * export carries it and the reimport reads it back (D10). A continuation
 * sheet strips the leading margin (11-print-sheet.css, .aw-print-cont):
 * the engine gives a split paragraph's second fragment no before, and the
 * class rule outranks the variable-based margin.
 */
import type { EditorView } from "prosemirror-view";
import type { Node as PMNode, ResolvedPos } from "prosemirror-model";
import type { EditorState, Transaction } from "prosemirror-state";
import type { BlockSpacing } from "./text-metrics";

/** Word counts spacing in pt; the screen lives in px (96 dpi). */
export const PT_TO_PX = 96 / 72;

/** The node's own spacing value when it is a finite number, else null. */
function spacingPtOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The node's own choice beats the probed base; null keeps the base. */
export function spacingOverride(node: PMNode, base: BlockSpacing): BlockSpacing {
  const before = spacingPtOf(node.attrs?.spaceBefore);
  const after = spacingPtOf(node.attrs?.spaceAfter);
  if (before === null && after === null) return base;
  return {
    beforePx: before !== null ? Math.max(0, before * PT_TO_PX) : base.beforePx,
    afterPx: after !== null ? Math.max(0, after * PT_TO_PX) : base.afterPx,
  };
}

/** Read a pt attribute from markup (export, paste, DOCX import). */
export function parseSpacingPt(raw: string | null): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const isTextBlock = (name: string): boolean => name === "paragraph" || name === "heading";

// Where the engine MEASURES the pair: the flow (spacingFor in the page walk)
// and table cells (measureCellContent). A list is measured as one text flow
// (measureTextBlock) and a box's content is not walked block by block: a value
// there would draw on screen and not exist on paper, so the fields don't write
// it. Scope grows when the measurement does.
const measuredParent = (name: string): boolean =>
  name === "doc" || name === "table_cell" || name === "table_header";

/** Rewrite the attribute only when it differs; returns whether it was written. */
function setSpacingAttr(
  tr: Transaction,
  node: PMNode,
  pos: number,
  field: "spaceBefore" | "spaceAfter",
  pt: number | null,
): boolean {
  if (node.attrs[field] === pt) return false;
  tr.setNodeMarkup(pos, undefined, { ...node.attrs, [field]: pt });
  return true;
}

/** Visit every paragraph or heading the selection touches, where the engine measures it. */
function eachMeasuredBlock(state: EditorState, visit: (node: PMNode, pos: number) => void): void {
  const { from, to, empty } = state.selection;
  if (empty) {
    const { $from } = state.selection;
    for (let d = $from.depth; d > 0; d--) {
      const node = $from.node(d);
      if (isTextBlock(node.type.name)) {
        if (d >= 1 && measuredParent($from.node(d - 1).type.name)) visit(node, $from.before(d));
        break;
      }
    }
    return;
  }
  state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (isTextBlock(node.type.name)) {
      if (parent && measuredParent(parent.type.name)) visit(node, pos);
      return false;
    }
    return true;
  });
}

/**
 * Apply one field to every paragraph/heading the selection touches; with a
 * collapsed caret, to the caret's block. Same walk as the line spacing:
 * setNodeMarkup never changes sizes, so one transaction, one recompute.
 */
export function setParagraphSpacing(
  view: EditorView,
  field: "spaceBefore" | "spaceAfter",
  pt: number | null,
): void {
  const { state } = view;
  const tr = state.tr;
  let changed = false;
  eachMeasuredBlock(state, (node, pos) => {
    if (setSpacingAttr(tr, node, pos, field, pt)) changed = true;
  });
  if (changed) view.dispatch(tr);
}

/** The nearest paragraph or heading around a resolved position. */
function enclosingTextBlock($from: ResolvedPos): PMNode | null {
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (isTextBlock(node.type.name)) return node;
  }
  return null;
}

/** The block whose values the fields show: the caret's, or the selection's first. */
function shownBlock(view: EditorView): PMNode | null {
  let { $from } = view.state.selection;
  // Ctrl+A anchors at the document's edge (depth 0): step inside the first
  // block, the same lesson the line-height select learned (8ce2142).
  if ($from.depth === 0) {
    const pos = Math.min(view.state.selection.from + 1, view.state.doc.content.size);
    $from = view.state.doc.resolve(pos);
  }
  return enclosingTextBlock($from);
}

/** The field text of a spacing attribute: only numbers are shown. */
function spacingText(value: unknown): string {
  return typeof value === "number" ? String(value) : "";
}

/** Rewrite a field unless it has the focus or already shows the value. */
function syncSpacingField(input: HTMLInputElement, value: string): void {
  if (document.activeElement !== input && input.value !== value) input.value = value;
}

/** The fields say what the shown block carries; empty means Default (null). */
export function syncParagraphSpacingInputs(view: EditorView): void {
  const before = document.getElementById("inp-space-before") as HTMLInputElement | null;
  const after = document.getElementById("inp-space-after") as HTMLInputElement | null;
  if (!before || !after) return;
  const node = shownBlock(view);
  const sb = node?.attrs?.spaceBefore;
  const sa = node?.attrs?.spaceAfter;
  const bv = spacingText(sb);
  const av = spacingText(sa);
  // Never fight the writer mid-edit: only rewrite a field that is not focused.
  syncSpacingField(before, bv);
  syncSpacingField(after, av);
}

/** The pt value written in a field: empty or invalid means "default" (null), else clamped 0..600. */
function spacingFieldValue(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const pt = Math.max(0, Math.min(600, Number(trimmed)));
  return Number.isFinite(pt) ? pt : null;
}

/** Wire one spacing field: change writes the value, Enter blurs, Escape resyncs. */
function bindSpacingField(
  getView: () => EditorView | null,
  id: string,
  field: "spaceBefore" | "spaceAfter",
): void {
  const inp = document.getElementById(id) as HTMLInputElement | null;
  if (!inp) return;
  inp.addEventListener("change", () => {
    const view = getView();
    if (!view) return;
    const pt = spacingFieldValue(inp.value);
    setParagraphSpacing(view, field, pt);
    view.focus();
  });
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
    if (e.key === "Escape") {
      const view = getView();
      if (view) syncParagraphSpacingInputs(view);
      view?.focus();
    }
  });
}

/**
 * Wire the spacing fields once. Opening and closing the row is the category
 * engine's business; here only the values they show and write.
 */
export function setupParagraphSpacing(getView: () => EditorView | null): void {
  const fields: Array<{ id: string; field: "spaceBefore" | "spaceAfter" }> = [
    { id: "inp-space-before", field: "spaceBefore" },
    { id: "inp-space-after", field: "spaceAfter" },
  ];
  for (const { id, field } of fields) bindSpacingField(getView, id, field);
}
