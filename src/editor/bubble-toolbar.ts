// ============================================================================
// Bubble toolbar — the commands that only the speech balloon has.
//
// Free, alignment, the text condition, rotation, mirroring, opacity, the shadow
// and delete are NOT here: they are the shared block of `element-bar.ts`. This
// module owns the balloon's own numbers: the shape of the body, where the tail
// leaves it, and the contour.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { getSelectedBubble, setBubbleAttrs } from "./bubble-commands";
import {
  BUBBLE_HEIGHT_MAX,
  BUBBLE_HEIGHT_MIN,
  BUBBLE_RADIUS_MAX,
  BUBBLE_STROKE_MAX,
  BUBBLE_WIDTH_MAX,
  BUBBLE_WIDTH_MIN,
  normalizeBubbleParams,
  type BubbleParams,
} from "./bubble-geometry";

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function intOrNaN(value: string): number {
  return parseInt(value, 10);
}

/** Bind a numeric field: parseInt, ignored when NaN, then the clamped patch. */
function bindNumberField(
  view: EditorView,
  id: string,
  apply: (value: number) => Record<string, unknown>,
): void {
  const field = el<HTMLInputElement>(id);
  if (!field) return;
  field.addEventListener("change", () => {
    const value = intOrNaN(field.value);
    if (isNaN(value)) return;
    void setBubbleAttrs(view, apply(value));
  });
}

/** Bind a select: its value goes straight to the patch. */
function bindSelectField(view: EditorView, id: string, key: string): void {
  const field = el<HTMLSelectElement>(id);
  if (!field) return;
  field.addEventListener("change", () => {
    void setBubbleAttrs(view, { [key]: field.value });
  });
}

/** Bind a colour input: an empty swatch is ignored, else the colour goes to the patch. */
function bindColorInput(view: EditorView, id: string, key: string): void {
  const field = el<HTMLInputElement>(id);
  if (!field) return;
  field.addEventListener("input", () => {
    if (!field.value) return;
    void setBubbleAttrs(view, { [key]: field.value });
  });
}

/** Bind a clear button: a click writes an empty colour. */
function bindColorClear(view: EditorView, id: string, key: string): void {
  el(id)?.addEventListener("click", () => {
    void setBubbleAttrs(view, { [key]: "" });
  });
}

/** Show or hide a field's label. */
function showField(id: string, visible: boolean): void {
  const field = el(id);
  if (field) field.hidden = !visible;
}

/** Write a field's value when the element exists. */
function writeField(id: string, value: string): void {
  const field = el<HTMLInputElement | HTMLSelectElement>(id);
  if (field) field.value = value;
}

/** Write every field of the balloon from its normalized params. */
function syncParamsFields(params: BubbleParams): void {
  writeField("bubble-body", params.body);
  writeField("bubble-at", String(Math.round(params.at)));
  writeField("bubble-width", String(params.width));
  writeField("bubble-height", String(params.height));
  // The swatch cannot be empty: white stands for "no fill", which the × sets.
  writeField("bubble-bg", params.fill || "#ffffff");
  writeField("bubble-border-style", params.dash);
  writeField("bubble-border-width", String(params.strokeWidth));
  writeField("bubble-border-color", params.strokeColor);

  // A rectangle has corners to round; an ellipse has none to offer.
  showField("bubble-radius-field", params.body !== "ellipse");
  writeField("bubble-radius", params.body === "ellipse" ? "" : String(params.radius));
}

/** Bind the balloon's own controls once. */
export function setupBubbleToolbar(view: EditorView): void {
  const bar = el("bubble-controls");
  if (!bar) return;

  bindSelectField(view, "bubble-body", "body");

  bindNumberField(view, "bubble-at", (value) => ({ at: Math.max(0, Math.min(100, value)) }));

  bindNumberField(view, "bubble-width", (value) => ({
    widthPx: Math.max(BUBBLE_WIDTH_MIN, Math.min(BUBBLE_WIDTH_MAX, value)),
  }));

  bindNumberField(view, "bubble-height", (value) => ({
    heightPx: Math.max(BUBBLE_HEIGHT_MIN, Math.min(BUBBLE_HEIGHT_MAX, value)),
  }));

  bindColorInput(view, "bubble-bg", "bgColor");
  bindColorClear(view, "bubble-bg-clear", "bgColor");

  bindSelectField(view, "bubble-border-style", "borderStyle");

  bindNumberField(view, "bubble-border-width", (value) => ({
    borderWidth: Math.max(0, Math.min(BUBBLE_STROKE_MAX, value)),
  }));

  bindColorInput(view, "bubble-border-color", "borderColor");

  bindNumberField(view, "bubble-radius", (value) => ({
    cornerRadius: Math.max(0, Math.min(BUBBLE_RADIUS_MAX, value)),
  }));
}

/** Refresh the balloon's own controls for the current selection. */
export function syncBubbleToolbar(view: EditorView): void {
  const info = getSelectedBubble(view);
  if (!info) return;
  const params = normalizeBubbleParams(info.node.attrs as Record<string, unknown>);
  syncParamsFields(params);
}
