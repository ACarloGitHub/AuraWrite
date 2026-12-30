// ============================================================================
// Box commands — Phase 1 (G2) insertions and style commands for the
// styled_box node. Same pattern as image-commands.ts: one command = one
// attribute patch. Loaded dynamically from toolbar.ts (anti-bloat rule D5).
// Interaction logic (drag/resize) lives in box-node-view.ts.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { Node as PMNode, type ResolvedPos, type Schema } from "prosemirror-model";
import { TextSelection, type Transaction } from "prosemirror-state";
import { DEFAULT_BOX_STYLE, TEXT_BOX_PRESET, normalizeBoxStyle } from "./box-style";
import { ensureParagraphAfter, getSelectedElement, setNodeAttrs } from "./element-commands";

const BOX_NODE = "styled_box";

export interface SelectedBoxInfo {
  pos: number;
  node: PMNode;
}

/** The box under a NodeSelection, or the box enclosing the caret, if any. */
export function getSelectedBox(view: EditorView): SelectedBoxInfo | null {
  return getSelectedElement(view, [BOX_NODE]);
}

/** The box node to insert: the text-box preset normalized, one empty paragraph inside. */
function boxNodeFor(schema: Schema): PMNode | null {
  const boxType = schema.nodes[BOX_NODE];
  const paragraph = schema.nodes.paragraph;
  if (!boxType || !paragraph) return null;
  const attrs = normalizeBoxStyle({ ...DEFAULT_BOX_STYLE, ...TEXT_BOX_PRESET });
  return boxType.create(attrs, paragraph.create());
}

/** Insert the box at the caret position, splitting a middle paragraph. */
function insertBoxAt(
  tr: Transaction,
  $from: ResolvedPos,
  boxNode: PMNode,
): { tr: Transaction; insertedPos: number } {
  const inTextblock = $from.parent.isTextblock;
  const atEnd = inTextblock && $from.parentOffset === $from.parent.content.size;
  const atStart = inTextblock && $from.parentOffset === 0;

  let insertedPos: number;
  if (inTextblock && !atEnd && !atStart) {
    tr = tr.split($from.pos, 1);
    insertedPos = $from.pos + 1;
    tr = tr.insert(insertedPos, boxNode);
  } else if (inTextblock && atEnd) {
    insertedPos = $from.after($from.depth);
    tr = tr.insert(insertedPos, boxNode);
  } else if (inTextblock && atStart) {
    insertedPos = $from.before($from.depth);
    tr = tr.insert(insertedPos, boxNode);
  } else {
    insertedPos = $from.pos;
    tr = tr.insert(insertedPos, boxNode);
  }
  return { tr, insertedPos };
}

/**
 * Finish the insertion: the caret goes INSIDE the box's first paragraph so
 * typing starts immediately, then the host paragraph follows the shared rule.
 */
function finishBoxInsert(
  tr: Transaction,
  insertedPos: number,
  node: PMNode,
  schema: Schema,
): Transaction {
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(insertedPos + 1), 1));
  return ensureParagraphAfter(tr, insertedPos + node.nodeSize, schema);
}

/**
 * Insert an empty box (one paragraph inside) at the current position and
 * place the caret inside it. Splitting behaviour mirrors image insertion:
 * mid-paragraph splits, boundaries insert before/after the current block.
 */
export function insertStyledBox(view: EditorView): boolean {
  const { state } = view;
  const boxNode = boxNodeFor(state.schema);
  if (!boxNode) return false;

  const { $from } = state.selection;
  const inserted = insertBoxAt(state.tr, $from, boxNode);
  const tr = finishBoxInsert(inserted.tr, inserted.insertedPos, boxNode, state.schema);

  view.dispatch(tr);
  view.focus();
  return true;
}

/** Merge a patch over the box's current attrs. */
function boxAttrsPatch(
  attrs: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return { ...attrs, ...patch };
}

/** Patch any subset of the box style attrs on the selected/enclosing box. */
export function setBoxAttrs(view: EditorView, patch: Record<string, unknown>): boolean {
  const info = getSelectedBox(view);
  if (!info) return false;
  return setNodeAttrs(view, info.pos, boxAttrsPatch(info.node.attrs, patch));
}
