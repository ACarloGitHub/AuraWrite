// ============================================================================
// Element commands — shared lookup, patch and delete helpers for the block
// elements (image, figure, styled_box, shape).
//
// The command modules had grown the same functions each (find the selected or
// enclosing element, patch its attrs, delete it, and the same "host paragraph"
// rule at insertion). This module is the ONE definition; corrections land once.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { Node as PMNode, type NodeType, type ResolvedPos, type Schema } from "prosemirror-model";
import { NodeSelection, type EditorState, type Selection, type Transaction } from "prosemirror-state";

export interface SelectedElementInfo {
  pos: number;
  node: PMNode;
}

/** The listed element that encloses the caret, deepest first. */
function enclosingElement($from: ResolvedPos, names: readonly string[]): SelectedElementInfo | null {
  for (let d = $from.depth; d >= 1; d--) {
    const node = $from.node(d);
    if (names.includes(node.type.name)) return { pos: $from.before(d), node };
  }
  return null;
}

/**
 * The element of one of `names` under the selection: a NodeSelection on it, or
 * the element enclosing the caret (content editing, e.g. inside a caption).
 */
export function getSelectedElement(
  view: EditorView,
  names: readonly string[],
): SelectedElementInfo | null {
  const { selection } = view.state;
  if (selection instanceof NodeSelection && names.includes(selection.node.type.name)) {
    return { pos: selection.from, node: selection.node };
  }
  const { $from } = selection;
  return enclosingElement($from, names);
}

/** Whether the selection is a NodeSelection exactly at `pos`. */
function isNodeSelectionAt(selection: Selection, pos: number): boolean {
  return selection instanceof NodeSelection && selection.from === pos;
}

/** The markup transaction for `pos`, keeping the NodeSelection on it when it had one. */
function nodeAttrsTransaction(
  state: EditorState,
  pos: number,
  attrs: Record<string, unknown>,
): Transaction {
  const tr = state.tr.setNodeMarkup(pos, undefined, attrs);
  if (isNodeSelectionAt(state.selection, pos)) tr.setSelection(NodeSelection.create(tr.doc, pos));
  return tr;
}

/**
 * `setNodeMarkup` guarded: returns false instead of throwing on schema drift.
 *
 * The element keeps the selection it had. For a node WITH content (a box, a
 * figure, a balloon) `setNodeMarkup` does not patch the attributes alone: it
 * DELETES the node and inserts a new one (`ReplaceAroundStep`, prosemirror-transform),
 * and `NodeSelection.map` (prosemirror-state) asks `mapResult` about its anchor;
 * when the answer is `deleted` it returns `Selection.near(...)`, i.e. a text caret
 * — inside the element's own paragraph. So a command that changed one attribute
 * moved the bar to that paragraph, and the next command could not find the element.
 * A leaf (an image) is patched with `replaceWith`, the node is not deleted, and the
 * selection survives by itself: that is why `img-width` never showed the defect.
 */
export function setNodeAttrs(
  view: EditorView,
  pos: number,
  attrs: Record<string, unknown>,
): boolean {
  try {
    view.dispatch(nodeAttrsTransaction(view.state, pos, attrs));
    return true;
  } catch {
    return false;
  }
}

/** Whether a paragraph has to be added at `endPos`: nothing or a different node is there. */
function needsParagraphAt(tr: Transaction, endPos: number, paragraph: NodeType): boolean {
  const nodeAfter = tr.doc.nodeAt(endPos);
  return !nodeAfter || nodeAfter.type !== paragraph;
}

/**
 * Insert an empty paragraph after `endPos` when nothing else follows, so the
 * caret always has a place to land below an inserted element (Google Docs and
 * Word behaviour). No-op when a block is already there.
 */
export function ensureParagraphAfter(tr: Transaction, endPos: number, schema: Schema): Transaction {
  const paragraph = schema.nodes.paragraph;
  if (!paragraph) return tr;
  return needsParagraphAt(tr, endPos, paragraph) ? tr.insert(endPos, paragraph.create()) : tr;
}

/** Give a paragraph to a document left with no blocks, when the schema has one. */
function fillEmptyDoc(tr: Transaction, paragraph: NodeType | undefined): Transaction {
  if (tr.doc.childCount === 0 && paragraph) return tr.insert(0, paragraph.create());
  return tr;
}

/** The transaction that removes `info` and gives the empty document its paragraph. */
function deleteElementTransaction(
  tr: Transaction,
  info: SelectedElementInfo,
  paragraph: NodeType | undefined,
): Transaction {
  return fillEmptyDoc(tr.delete(info.pos, info.pos + info.node.nodeSize), paragraph);
}

/**
 * Delete the selected element, whatever kind it is. One command for the ONE
 * delete button of the bar: the element is removed with everything it carries,
 * and the document never stays without a single text block to put a caret in.
 */
export function removeSelectedElement(view: EditorView, names: readonly string[]): boolean {
  const info = getSelectedElement(view, names);
  if (!info) return false;
  const { paragraph } = view.state.schema.nodes;
  const tr = deleteElementTransaction(view.state.tr, info, paragraph);
  view.dispatch(tr);
  view.focus();
  return true;
}
