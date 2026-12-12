// ============================================================================
// Element categories — the ONE registry of the category bars.
//
// The secondary bar shows only the categories of the selected element type;
// the real controls move into the floating panel of the active category. This
// module is pure: it says which control ids belong to which category, the
// placeholder sign and how the text condition moves. The DOM work lives in
// `element-category-bar.ts`.
//
// Adding a bar later is one `ElementCategorySurface` entry: no copy of the
// engine. Image, box, shape, bubble and table are registered.
// ============================================================================

import type { TextCondition } from "./element-condition";

export interface CategorySpec {
  id: string;
  label: string;
  /** The SVG inner markup of the placeholder sign. */
  sign: string;
  /** The real control ids, in the order they appear in the panel. */
  controls: readonly string[];
}

export interface ElementCategorySurface {
  /** Stable id of the surface; also the `data-surface` value. */
  id: string;
  /** The `toolbarSection` this surface answers to. */
  section: string;
  categories: readonly CategorySpec[];
  /** The direct delete control; `elem-delete` by default, `null` for no delete. */
  deleteId?: string | null;
  /** Where the panel hangs; `anchor` is the selected object, `under-bar` is Paragraph. */
  panel?: "anchor" | "under-bar";
}

// Placeholder signs, shared by the surfaces that use the same command. The
// real drawings come after every bar has its categories (Carlo's order).
const WRAP_SIGN =
  '<path d="M4 4h16"/><path d="M4 9h6"/><rect x="13" y="8" width="7" height="8"/>' +
  '<path d="M4 13h6"/><path d="M4 20h16"/>';
const SIZE_SIGN =
  '<path d="M3 7v10"/><path d="M21 7v10"/><path d="M6 12h12"/>' +
  '<path d="M8 10l-2 2 2 2"/><path d="M16 10l2 2-2 2"/>';
const ROTATION_SIGN =
  '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/>' +
  '<path d="M21 3v5h-5"/>';
const FRAME_SIGN = '<path d="M4 20V10a6 6 0 0 1 6-6h10"/>';
const SHADOW_SIGN =
  '<rect x="4" y="4" width="12" height="12" fill="currentColor" stroke="none" opacity=".22"/>' +
  '<rect x="8" y="8" width="12" height="12"/>';
const OPACITY_SIGN =
  '<circle cx="9" cy="12" r="6"/>' +
  '<circle cx="15" cy="12" r="6" fill="currentColor" stroke="none" opacity=".25"/>';
const BACKGROUND_SIGN =
  '<path d="m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2a2 2 0 0 0 2.8 0L19 11Z"/>' +
  '<path d="m5 2 5 5"/><path d="M2 13h15"/>' +
  '<path d="M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z"/>';
const SHAPE_SIGN =
  '<path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"/>' +
  '<rect x="3" y="14" width="7" height="7" rx="1"/>' +
  '<circle cx="17.5" cy="17.5" r="3.5"/>';
const BUBBLE_SIGN =
  '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>';
const ROWS_SIGN =
  '<rect x="3" y="4" width="18" height="16"/><path d="M3 10h18"/><path d="M3 15h18"/>' +
  '<rect x="3" y="10" width="18" height="5" fill="currentColor" stroke="none" opacity=".2"/>';
const COLUMNS_SIGN =
  '<rect x="3" y="4" width="18" height="16"/><path d="M9 4v16"/><path d="M15 4v16"/>' +
  '<rect x="9" y="4" width="6" height="16" fill="currentColor" stroke="none" opacity=".2"/>';
const CELLS_SIGN =
  '<rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/>' +
  '<rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/>';
const TABLE_SIGN =
  '<rect x="3" y="4" width="18" height="16"/><path d="M3 9h18"/><path d="M9 9v11"/>';
const FORMULA_SIGN =
  '<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>';

// Paragraph category signs chosen by Carlo: Spacing and Indents keep the current
// drawings, Drop cap is proposal 2 of the living sheet.
const PARAGRAPH_SPACING_SIGN =
  '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>' +
  '<path d="M12 2v3"/><path d="M10.5 3.5 12 2l1.5 1.5"/>' +
  '<path d="M12 22v-3"/><path d="M10.5 20.5 12 22l1.5-1.5"/>';
const PARAGRAPH_INDENTS_SIGN =
  '<path d="M4 6h16"/><path d="M4 12h11"/><path d="M4 18h16"/><path d="M15 10l-3 2 3 2"/>';
const PARAGRAPH_DROP_CAP_SIGN =
  '<rect x="3" y="3" width="9" height="18" fill="currentColor" stroke="none" opacity=".18"/>' +
  '<path d="M4 20 7 4h2l3 16"/><path d="M5.5 15h5"/>' +
  '<path d="M14 9h7"/><path d="M14 14h7"/><path d="M14 19h5"/>';

const WRAP_CONTROLS = [
  "elem-align-left",
  "elem-align-center",
  "elem-align-right",
  "elem-free",
  "elem-condition",
  "elem-overlap",
  "elem-depth-front",
  "elem-depth-behind",
] as const;

const ROTATION_CONTROLS = [
  "elem-rotation",
  "elem-rotate-left",
  "elem-rotate-right",
  "elem-flip-h",
  "elem-flip-v",
] as const;

const OPACITY_CONTROLS = ["elem-opacity"] as const;

export const IMAGE_CATEGORIES: readonly CategorySpec[] = [
  { id: "wrap", label: "Text wrap", sign: WRAP_SIGN, controls: WRAP_CONTROLS },
  {
    id: "size",
    label: "Size",
    sign: SIZE_SIGN,
    controls: ["img-width", "img-height", "img-x-field", "img-y-field", "img-aspect-lock"],
  },
  { id: "rotation", label: "Rotation", sign: ROTATION_SIGN, controls: ROTATION_CONTROLS },
  {
    id: "frame",
    label: "Frame",
    sign: FRAME_SIGN,
    controls: [
      "img-radius",
      "img-border-style",
      "img-border-width",
      "img-border-color",
      "img-frame-effect",
    ],
  },
  {
    id: "shadow",
    label: "Shadow",
    sign: SHADOW_SIGN,
    controls: [
      "img-shadow-toggle",
      "img-shadow-distance",
      "img-shadow-blur",
      "img-shadow-opacity",
      "img-shadow-color",
      "img-shadow-angle",
    ],
  },
  {
    id: "caption",
    label: "Caption",
    sign: '<rect x="4" y="4" width="16" height="9"/><path d="M7 17h10"/><path d="M9 20h6"/>',
    controls: [
      "img-add-caption",
      "fig-caption-layout",
      "img-caption-bg",
      "img-caption-bg-clear",
      "img-caption-pad-top",
      "img-caption-pad-bottom",
    ],
  },
  { id: "opacity", label: "Opacity", sign: OPACITY_SIGN, controls: OPACITY_CONTROLS },
];

export const BOX_CATEGORIES: readonly CategorySpec[] = [
  { id: "wrap", label: "Text wrap", sign: WRAP_SIGN, controls: WRAP_CONTROLS },
  { id: "size", label: "Size", sign: SIZE_SIGN, controls: ["box-width", "box-x-field", "box-y-field"] },
  { id: "rotation", label: "Rotation", sign: ROTATION_SIGN, controls: ROTATION_CONTROLS },
  {
    id: "background",
    label: "Background",
    sign: BACKGROUND_SIGN,
    controls: ["box-bg", "box-bg-clear"],
  },
  {
    id: "frame",
    label: "Frame",
    sign: FRAME_SIGN,
    controls: ["box-border-style", "box-border-width", "box-border-color", "box-radius"],
  },
  {
    id: "shadow",
    label: "Shadow",
    sign: SHADOW_SIGN,
    controls: ["sh-toggle", "sh-distance", "sh-blur", "sh-opacity", "sh-color", "sh-angle"],
  },
  { id: "opacity", label: "Opacity", sign: OPACITY_SIGN, controls: OPACITY_CONTROLS },
];

export const SHAPE_CATEGORIES: readonly CategorySpec[] = [
  { id: "wrap", label: "Text wrap", sign: WRAP_SIGN, controls: WRAP_CONTROLS },
  {
    id: "size",
    label: "Size",
    sign: SIZE_SIGN,
    controls: ["shape-width", "shape-height", "shape-x-field", "shape-y-field"],
  },
  { id: "rotation", label: "Rotation", sign: ROTATION_SIGN, controls: ROTATION_CONTROLS },
  {
    id: "shape",
    label: "Shape",
    sign: SHAPE_SIGN,
    controls: [
      "shape-kind",
      "shape-dash",
      "shape-stroke-color",
      "shape-stroke-width",
      "shape-fill",
      "shape-fill-clear",
      "shape-head-size",
      "shape-body-height",
      "shape-curve",
      "shape-points",
      "shape-depth",
    ],
  },
  {
    id: "shadow",
    label: "Shadow",
    sign: SHADOW_SIGN,
    controls: ["sh-toggle", "sh-distance", "sh-blur", "sh-opacity", "sh-color", "sh-angle"],
  },
  { id: "opacity", label: "Opacity", sign: OPACITY_SIGN, controls: OPACITY_CONTROLS },
];

export const BUBBLE_CATEGORIES: readonly CategorySpec[] = [
  { id: "wrap", label: "Text wrap", sign: WRAP_SIGN, controls: WRAP_CONTROLS },
  {
    id: "size",
    label: "Size",
    sign: SIZE_SIGN,
    controls: ["bubble-width", "bubble-height", "bubble-x-field", "bubble-y-field"],
  },
  { id: "rotation", label: "Rotation", sign: ROTATION_SIGN, controls: ROTATION_CONTROLS },
  {
    id: "bubble",
    label: "Bubble",
    sign: BUBBLE_SIGN,
    controls: ["bubble-body", "bubble-at"],
  },
  {
    id: "background",
    label: "Background",
    sign: BACKGROUND_SIGN,
    controls: ["bubble-bg", "bubble-bg-clear"],
  },
  {
    id: "frame",
    label: "Frame",
    sign: FRAME_SIGN,
    controls: ["bubble-border-style", "bubble-border-width", "bubble-border-color", "bubble-radius"],
  },
  {
    id: "shadow",
    label: "Shadow",
    sign: SHADOW_SIGN,
    controls: ["sh-toggle", "sh-distance", "sh-blur", "sh-opacity", "sh-color", "sh-angle"],
  },
  { id: "opacity", label: "Opacity", sign: OPACITY_SIGN, controls: OPACITY_CONTROLS },
];

export const TABLE_CATEGORIES: readonly CategorySpec[] = [
  {
    id: "rows",
    label: "Rows",
    sign: ROWS_SIGN,
    controls: ["tbl-row-before", "tbl-row-after", "tbl-row-delete"],
  },
  {
    id: "columns",
    label: "Columns",
    sign: COLUMNS_SIGN,
    controls: ["tbl-col-before", "tbl-col-after", "tbl-col-width", "tbl-col-delete"],
  },
  {
    id: "cells",
    label: "Cells",
    sign: CELLS_SIGN,
    controls: [
      "tbl-merge",
      "tbl-split",
      "tbl-valign",
      "tbl-padding",
      "tbl-bg",
      "tbl-bg-clear",
      "tbl-borders",
    ],
  },
  {
    id: "table",
    label: "Table",
    sign: TABLE_SIGN,
    controls: ["tbl-style", "tbl-sort", "tbl-title", "tbl-note"],
  },
  {
    id: "formula",
    label: "Formula",
    sign: FORMULA_SIGN,
    controls: [
      "tbl-sum",
      "tbl-fn",
      "tbl-dir",
      "tbl-formula",
      "tbl-format",
      "tbl-language",
      "tbl-formula-clear",
    ],
  },
];

export const PARAGRAPH_CATEGORIES: readonly CategorySpec[] = [
  {
    id: "spacing",
    label: "Spacing",
    sign: PARAGRAPH_SPACING_SIGN,
    controls: ["sel-line-height", "inp-space-before", "inp-space-after"],
  },
  {
    id: "indents",
    label: "Indents",
    sign: PARAGRAPH_INDENTS_SIGN,
    controls: ["inp-indent-left", "inp-indent-right", "inp-indent-first"],
  },
  {
    id: "drop-cap",
    label: "Drop cap",
    sign: PARAGRAPH_DROP_CAP_SIGN,
    controls: ["sel-drop-cap", "inp-drop-cap-gap"],
  },
];

/** Delete is not a category: it is a direct action at the end of the strip. */
export const ELEMENT_DELETE_ID = "elem-delete";

/** The surfaces with a category bar. */
export const ELEMENT_CATEGORY_SURFACES: readonly ElementCategorySurface[] = [
  { id: "image", section: "image", categories: IMAGE_CATEGORIES },
  { id: "box", section: "box", categories: BOX_CATEGORIES },
  { id: "shape", section: "shape", categories: SHAPE_CATEGORIES },
  { id: "bubble", section: "bubble", categories: BUBBLE_CATEGORIES },
  {
    id: "table",
    section: "table",
    categories: TABLE_CATEGORIES,
    deleteId: "tbl-delete",
  },
  {
    id: "paragraph",
    section: "paragraph",
    categories: PARAGRAPH_CATEGORIES,
    deleteId: null,
    panel: "under-bar",
  },
];

/** The surface that answers to a `toolbarSection` (null when it has no descriptor yet). */
export function surfaceForSection(section: string | null | undefined): ElementCategorySurface | null {
  return ELEMENT_CATEGORY_SURFACES.find((surface) => surface.section === section) ?? null;
}

/** Every control id the surface moves, once. */
export function controlIdsOfSurface(surface: ElementCategorySurface): readonly string[] {
  return surface.categories.flatMap((category) => category.controls);
}

/** The category that owns a control id (null when the id is not in the surface). */
export function categoryOfControl(surface: ElementCategorySurface, id: string): string | null {
  for (const category of surface.categories) {
    if (category.controls.includes(id)) return category.id;
  }
  return null;
}

/** The text condition after pressing the Wrapped button. */
export function nextWrapState(condition: TextCondition): TextCondition {
  return condition === "wrapped" ? "unwrapped" : "wrapped";
}

/** The text condition after pressing the Overlap button. */
export function toggleOverlap(condition: TextCondition): TextCondition {
  return condition === "overlap" ? "wrapped" : "overlap";
}