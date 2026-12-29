// ============================================================================
// Shape toolbar — the commands that only a drawn shape has.
//
// Free, alignment, the text condition, rotation, mirroring, opacity and delete
// are NOT here: they are the shared block of `element-bar.ts`, shown for every
// element. This module owns the shape's own numbers: which shape it is, its box,
// and its stroke.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { getSelectedShape, setShapeAttrs } from "./shape-commands";
import {
  MAX_STROKE_WIDTH_PX,
  MIN_STROKE_WIDTH_PX,
  hasBody,
  hasHead,
  isClosedShape,
  normalizeShapeParams,
  shapeBoxSize,
} from "./shape-params";

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function intOrNaN(value: string): number {
  return parseInt(value, 10);
}

/** Wire one numeric field of the shape's bar: change → setShapeAttrs, skipping non-numbers. */
function bindNumberField(view: EditorView, controlId: string, attr: string): void {
  const field = el<HTMLInputElement>(controlId);
  field?.addEventListener("change", () => {
    const value = intOrNaN(field.value);
    if (isNaN(value)) return;
    void setShapeAttrs(view, { [attr]: value });
  });
}

/** Wire one select of the shape's bar: change → setShapeAttrs with its value. */
function bindSelectField(view: EditorView, controlId: string, attr: string): void {
  const select = el<HTMLSelectElement>(controlId);
  select?.addEventListener("change", () => {
    void setShapeAttrs(view, { [attr]: select.value });
  });
}

/** Wire one colour input of the shape's bar: input → setShapeAttrs, ignoring empty values. */
function bindColorInput(view: EditorView, controlId: string, attr: string): void {
  const input = el<HTMLInputElement>(controlId);
  input?.addEventListener("input", () => {
    if (!input.value) return;
    void setShapeAttrs(view, { [attr]: input.value });
  });
}

/** Wire the stroke width field, clamped to the range the drawing honours. */
function bindStrokeWidthField(view: EditorView): void {
  const field = el<HTMLInputElement>("shape-stroke-width");
  field?.addEventListener("change", () => {
    const value = intOrNaN(field.value);
    if (isNaN(value)) return;
    void setShapeAttrs(view, {
      strokeWidth: Math.max(MIN_STROKE_WIDTH_PX, Math.min(MAX_STROKE_WIDTH_PX, value)),
    });
  });
}

/** Bind the shape's own controls once. */
export function setupShapeToolbar(view: EditorView): void {
  const bar = el("shape-controls");
  if (!bar) return;

  bindSelectField(view, "shape-kind", "shape");
  bindSelectField(view, "shape-dash", "dash");

  bindNumberField(view, "shape-curve", "curve");
  bindNumberField(view, "shape-width", "width");
  bindNumberField(view, "shape-height", "height");

  // Stroke: the contour of the drawing.
  bindColorInput(view, "shape-stroke-color", "strokeColor");
  bindStrokeWidthField(view);

  // Fill: the inside of the closed part (the arrow's head). Empty means "the
  // inside takes the contour's colour", which is what the × clears it back to.
  bindColorInput(view, "shape-fill", "fill");
  el("shape-fill-clear")?.addEventListener("click", () => {
    void setShapeAttrs(view, { fill: "" });
  });

  bindNumberField(view, "shape-head-size", "headSize");
  bindNumberField(view, "shape-points", "points");
  bindNumberField(view, "shape-depth", "depth");
  bindNumberField(view, "shape-body-height", "bodyHeight");
}

/** Refresh the shape's own controls for the current selection. */
export function syncShapeToolbar(view: EditorView): void {
  const info = getSelectedShape(view);
  if (!info) return;
  const attrs = info.node.attrs as Record<string, unknown>;
  const params = normalizeShapeParams(attrs);
  const box = shapeBoxSize(attrs);

  const kind = el<HTMLSelectElement>("shape-kind");
  if (kind) kind.value = params.kind;

  const width = el<HTMLInputElement>("shape-width");
  if (width) width.value = String(box.width);

  // A line's height IS its stroke, and a curved arrow's is its head plus the
  // bend: there is nothing to type in either case.
  const heightEditable = params.kind !== "line" && params.kind !== "arrow_curve";
  const heightField = el("shape-height-field");
  if (heightField) heightField.hidden = !heightEditable;
  const height = el<HTMLInputElement>("shape-height");
  if (height) height.value = heightEditable ? String(box.height) : "";

  const dash = el<HTMLSelectElement>("shape-dash");
  if (dash) dash.value = params.dash;

  const star = params.kind === "star";
  const pointsField = el("shape-points-field");
  if (pointsField) pointsField.hidden = !star;
  const depthField = el("shape-depth-field");
  if (depthField) depthField.hidden = !star;
  const pointsInput = el<HTMLInputElement>("shape-points");
  if (pointsInput) pointsInput.value = star ? String(params.points) : "";
  const depthInput = el<HTMLInputElement>("shape-depth");
  if (depthInput) depthInput.value = star ? String(params.depth) : "";

  const curveField = el("shape-curve-field");
  if (curveField) curveField.hidden = params.kind !== "arrow_curve";
  const curve = el<HTMLInputElement>("shape-curve");
  if (curve) curve.value = params.kind === "arrow_curve" ? String(params.curve) : "";

  const color = el<HTMLInputElement>("shape-stroke-color");
  if (color) color.value = params.strokeColor;
  const stroke = el<HTMLInputElement>("shape-stroke-width");
  if (stroke) stroke.value = String(params.strokeWidth);

  // Each control exists for the kinds that can honour it: a line has no inside
  // and no head, an ellipse has no head and no body.
  const closed = isClosedShape(params.kind);
  const withHead = hasHead(params.kind);
  const withBody = hasBody(params.kind);
  const fillField = el("shape-fill-field");
  if (fillField) fillField.hidden = !closed;
  const fillClear = el("shape-fill-clear");
  if (fillClear) fillClear.hidden = !closed;
  const headField = el("shape-head-field");
  if (headField) headField.hidden = !withHead;
  const bodyField = el("shape-body-field");
  if (bodyField) bodyField.hidden = !withBody;
  const fill = el<HTMLInputElement>("shape-fill");
  // An empty fill means "the contour's colour": the swatch shows that colour,
  // because that is what is painted.
  if (fill) fill.value = params.fill || params.strokeColor;
  const head = el<HTMLInputElement>("shape-head-size");
  if (head) head.value = closed ? String(params.headSize) : "";
  const body = el<HTMLInputElement>("shape-body-height");
  if (body) body.value = closed ? String(params.bodyHeight) : "";
}
