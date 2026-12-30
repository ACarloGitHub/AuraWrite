// ============================================================================
// Shape commands (chapter A, step S1) — inserting a shape and changing its
// numbers. One command = one attribute patch, like the image and the box: the
// behaviour (drag, free, depth) is not written here, it is inherited.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { Node as PMNode, type ResolvedPos, type Schema } from "prosemirror-model";
import { NodeSelection, type Transaction } from "prosemirror-state";
import { ensureParagraphAfter, getSelectedElement, setNodeAttrs } from "./element-commands";
import {
  defaultShapeBox,
  normalizeShapeParams,
  shapeBoxSize,
  type ShapeBox,
  type ShapeKind,
  type ShapeParams,
} from "./shape-params";

const SHAPE_NODE = "shape";

export interface SelectedShapeInfo {
  pos: number;
  node: PMNode;
}

/** The shape under a NodeSelection or enclosing the caret, if any. */
export function getSelectedShape(view: EditorView): SelectedShapeInfo | null {
  return getSelectedElement(view, [SHAPE_NODE]);
}

function shapeNodeFor(schema: Schema, kind: ShapeKind): PMNode | null {
  const shapeType = schema.nodes[SHAPE_NODE];
  if (!shapeType) return null;

  const box = defaultShapeBox(kind);
  const params = normalizeShapeParams({ shape: kind });
  return shapeType.create({
    shape: params.kind,
    width: box.width,
    height: box.height,
    strokeWidth: params.strokeWidth,
    strokeColor: params.strokeColor,
    headSize: params.headSize,
  });
}

function insertShapeAt(
  tr: Transaction,
  $from: ResolvedPos,
  shapeNode: PMNode,
): { tr: Transaction; insertedPos: number } {
  let insertedPos: number;
  const inTextblock = $from.parent.isTextblock;
  const atEnd = inTextblock && $from.parentOffset === $from.parent.content.size;
  const atStart = inTextblock && $from.parentOffset === 0;

  if (inTextblock && !atEnd && !atStart) {
    tr = tr.split($from.pos, 1);
    insertedPos = $from.pos + 1;
    tr = tr.insert(insertedPos, shapeNode);
  } else if (inTextblock && atEnd) {
    insertedPos = $from.after($from.depth);
    tr = tr.insert(insertedPos, shapeNode);
  } else if (inTextblock && atStart) {
    insertedPos = $from.before($from.depth);
    tr = tr.insert(insertedPos, shapeNode);
  } else {
    insertedPos = $from.pos;
    tr = tr.insert(insertedPos, shapeNode);
  }
  return { tr, insertedPos };
}

function finishShapeInsert(
  tr: Transaction,
  insertedPos: number,
  node: PMNode,
  schema: Schema,
): Transaction {
  tr = tr.setSelection(NodeSelection.create(tr.doc, insertedPos));
  return ensureParagraphAfter(tr, insertedPos + node.nodeSize, schema);
}

function shapeKindChanged(attrs: Record<string, unknown>, kind: ShapeKind): boolean {
  return kind !== normalizeShapeParams(attrs).kind;
}

function shapeBoxFor(
  merged: Record<string, unknown>,
  params: ShapeParams,
  kindChanged: boolean,
): ShapeBox {
  // A new kind is born with its own height: a line takes its stroke's, an arrow a
  // head-high box (inheriting the old height would leave a flat arrow), an
  // ellipse the height it is drawn with.
  const height =
    params.kind === "line"
      ? params.strokeWidth
      : kindChanged
        ? defaultShapeBox(params.kind).height
        : merged.height;
  // A brace is born with its own narrow box: inheriting an arrow's width would
  // give it arms a hundred pixels long and a cusp in a corner.
  const width =
    kindChanged && params.kind === "brace"
      ? defaultShapeBox("brace").width
      : merged.width;
  return shapeBoxSize({ ...merged, width, height });
}

function shapeAttrsPatch(
  merged: Record<string, unknown>,
  params: ShapeParams,
  box: ShapeBox,
): Record<string, unknown> {
  // The body must fit inside the head: a number the drawing cannot honour is a
  // number the bar must not show.
  const bodyRoom = Math.max(1, box.height - params.strokeWidth);
  return {
    ...merged,
    shape: params.kind,
    strokeWidth: params.strokeWidth,
    strokeColor: params.strokeColor,
    fill: params.fill,
    headSize: params.headSize,
    bodyHeight: Math.max(1, Math.min(params.bodyHeight, bodyRoom)),
    dash: params.dash,
    curve: params.curve,
    points: params.points,
    depth: params.depth,
    cusp: params.cusp,
    width: box.width,
    height: box.height,
  };
}

/**
 * Insert a shape at the caret and select it, so its bar appears at once — the
 * same gesture the image uses. The element is a whole block: mid-paragraph it
 * splits the paragraph, at a boundary it goes before or after.
 */
export function insertShape(view: EditorView, kind: ShapeKind): boolean {
  const { state } = view;
  const shapeNode = shapeNodeFor(state.schema, kind);
  if (!shapeNode) return false;

  const { $from } = state.selection;
  const { tr: insertedTr, insertedPos } = insertShapeAt(state.tr, $from, shapeNode);
  let tr = insertedTr;

  // The same shared rule as images and boxes: a paragraph after the element, so
  // the caret has a place to land below it.
  tr = finishShapeInsert(tr, insertedPos, shapeNode, state.schema);

  view.dispatch(tr);
  view.focus();
  return true;
}

/**
 * Patch any subset of the shape's attributes.
 *
 * The box is kept hugging the shape (§6): a line is always as tall as its
 * stroke, and switching to an arrow gives it a head-high box again. Derived
 * here, in ONE place, so the bar's W/H fields, the kind selector and the
 * stroke field can never leave a box with air inside it.
 */
export function setShapeAttrs(view: EditorView, patch: Record<string, unknown>): boolean {
  const info = getSelectedShape(view);
  if (!info) return false;
  const merged = { ...info.node.attrs, ...patch } as Record<string, unknown>;
  const params = normalizeShapeParams(merged);
  const kindChanged = shapeKindChanged(info.node.attrs as Record<string, unknown>, params.kind);
  const box = shapeBoxFor(merged, params, kindChanged);
  return setNodeAttrs(view, info.pos, shapeAttrsPatch(merged, params, box));
}
