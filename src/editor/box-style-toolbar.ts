// ============================================================================
// Box style toolbar — Phase 1 (G2) wiring for the box's OWN commands.
//
// Two exported functions, mirroring the image-toolbar pattern:
//   - setupBoxToolbar(view): bind listeners once at startup;
//   - syncBoxToolbar(view): refresh values on selection change (called from
//     `syncSecondaryToolbar` on every transaction).
//
// Free, alignment, the text condition, rotation, mirroring, opacity and delete
// are NOT here: they are the shared block of `element-bar.ts`, shown for every
// element. This module owns what only a box has — colours, border, radius,
// width, shadow. Selection/drag/resize belong to the node view
// (box-node-view.ts); reuses the `.image-toolbar*` classes so the look stays
// identical without new CSS families.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { getSelectedBox, setBoxAttrs, type SelectedBoxInfo } from "./box-commands";
import { normalizeBoxStyle, type BoxStyleAttrs } from "./box-style";

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function parseIntOrNaN(v: string): number {
  return parseInt(v, 10);
}

/** Bind a colour input: an empty swatch is ignored, else the colour goes to the patch. */
function bindColorInput(view: EditorView, id: string, key: string): void {
  const field = el<HTMLInputElement>(id);
  if (!field) return;
  field.addEventListener("input", () => {
    if (!field.value) return;
    void setBoxAttrs(view, { [key]: field.value });
  });
}

/** Bind a clear button: a click writes an empty colour. */
function bindColorClear(view: EditorView, id: string, key: string): void {
  el(id)?.addEventListener("click", () => {
    void setBoxAttrs(view, { [key]: "" });
  });
}

/** Bind the border style: a stroke with width still 0 gets a sensible default width. */
function bindBorderStyleField(view: EditorView): void {
  const field = el<HTMLSelectElement>("box-border-style");
  if (!field) return;
  field.addEventListener("change", () => {
    const info = getSelectedBox(view);
    if (!info) return;
    const patch: Record<string, unknown> = { borderStyle: field.value };
    if (field.value !== "none" && !(info.node.attrs.borderWidth > 0)) {
      patch.borderWidth = 1;
    }
    void setBoxAttrs(view, patch);
  });
}

/** Bind the border width: clamp 0..24, and a visible stroke revives a style of "none". */
function bindBorderWidthField(view: EditorView): void {
  const field = el<HTMLInputElement>("box-border-width");
  if (!field) return;
  field.addEventListener("change", () => {
    const info = getSelectedBox(view);
    if (!info) return;
    const v = parseIntOrNaN(field.value);
    if (isNaN(v)) return;
    const w = Math.max(0, Math.min(24, v));
    const patch: Record<string, unknown> = { borderWidth: w };
    if (w > 0 && (info.node.attrs.borderStyle as string) === "none") {
      patch.borderStyle = "solid";
    }
    void setBoxAttrs(view, patch);
  });
}

/** Bind the corner radius: a negative or invalid value becomes 0. */
function bindRadiusField(view: EditorView): void {
  const field = el<HTMLInputElement>("box-radius");
  if (!field) return;
  field.addEventListener("change", () => {
    const v = parseIntOrNaN(field.value);
    void setBoxAttrs(view, { cornerRadius: isNaN(v) || v < 0 ? 0 : v });
  });
}

/** Bind the width: empty, invalid and under 60 mean full column (null). */
function bindWidthField(view: EditorView): void {
  const field = el<HTMLInputElement>("box-width");
  if (!field) return;
  field.addEventListener("change", () => {
    const v = parseIntOrNaN(field.value);
    // Empty field = full column (null).
    void setBoxAttrs(view, { widthPx: isNaN(v) || v < 60 ? null : v });
  });
}

/** Remove the active marker from every box in the document. */
function clearActiveBoxes(): void {
  document.querySelectorAll(".aw-box--active").forEach((el) => el.classList.remove("aw-box--active"));
}

/** Clear the old marker and mark the box's node, when it is an HTMLElement. */
function markActiveBox(view: EditorView, info: SelectedBoxInfo): void {
  clearActiveBoxes();
  const boxDom = view.nodeDOM(info.pos);
  if (boxDom instanceof HTMLElement) boxDom.classList.add("aw-box--active");
}

/** Write a field's value when the element exists. */
function writeField(id: string, value: string): void {
  const field = el<HTMLInputElement | HTMLSelectElement>(id);
  if (field) field.value = value;
}

/** Write every field of the box from its normalized style. */
function syncStyleFields(a: BoxStyleAttrs): void {
  writeField("box-bg", a.bgColor || "#ffffff");
  writeField("box-border-style", a.borderStyle);
  writeField("box-border-width", a.borderWidth ? String(a.borderWidth) : "");
  writeField("box-border-color", a.borderColor || "#999999");
  writeField("box-radius", String(a.cornerRadius));
  writeField("box-width", a.widthPx != null ? String(a.widthPx) : "");
}

/** Bind the box's own controls once. */
export function setupBoxToolbar(view: EditorView): void {
  const bar = el("box-controls");
  if (!bar) return;

  bindColorInput(view, "box-bg", "bgColor");
  bindColorClear(view, "box-bg-clear", "bgColor");

  bindBorderStyleField(view);

  bindBorderWidthField(view);

  bindColorInput(view, "box-border-color", "borderColor");

  bindRadiusField(view);

  bindWidthField(view);
}

/** Refresh the box's own controls for the current selection. */
export function syncBoxToolbar(view: EditorView): void {
  const info = getSelectedBox(view);
  if (!info) {
    clearActiveBoxes();
    return;
  }

  // The handles follow the SAME rule as this bar: the box is "active" whenever
  // it is node-selected OR the caret is inside it, so in flow they appear as
  // soon as the box is picked, exactly like in Free.
  markActiveBox(view, info);

  const a = normalizeBoxStyle(info.node.attrs as Record<string, unknown>);
  syncStyleFields(a);
}
