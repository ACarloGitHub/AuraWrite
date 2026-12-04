// ============================================================================
// Image categories — the ONE table of the image bar's categories.
//
// The secondary bar shows only these categories for an image or a figure; the
// real controls move into the floating panel of the active category. The table
// is pure: it says which control ids belong to which category and how the text
// condition moves. The DOM work lives in `image-category-bar.ts`.
//
// The ids are the real ones of the controls: moving the node, not a copy, is
// what keeps every listener and every sync function working.
// ============================================================================

import type { TextCondition } from "./element-condition";

export type ImageCategory =
  | "wrap"
  | "size"
  | "rotation"
  | "frame"
  | "shadow"
  | "caption"
  | "opacity";

export interface ImageCategorySpec {
  id: ImageCategory;
  label: string;
  /** The control ids, in the order they appear in the panel. */
  controls: readonly string[];
}

export const IMAGE_CATEGORIES: readonly ImageCategorySpec[] = [
  {
    id: "wrap",
    label: "Text wrap",
    controls: [
      "elem-align-left",
      "elem-align-center",
      "elem-align-right",
      "elem-free",
      "elem-condition",
      "elem-overlap",
      "elem-depth-front",
      "elem-depth-behind",
    ],
  },
  {
    id: "size",
    label: "Size",
    controls: ["img-width", "img-height", "img-x-field", "img-y-field", "img-aspect-lock"],
  },
  {
    id: "rotation",
    label: "Rotation",
    controls: ["elem-rotation", "elem-rotate-left", "elem-rotate-right", "elem-flip-h", "elem-flip-v"],
  },
  {
    id: "frame",
    label: "Frame",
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
    controls: [
      "img-add-caption",
      "fig-caption-layout",
      "img-caption-bg",
      "img-caption-bg-clear",
      "img-caption-pad-top",
      "img-caption-pad-bottom",
    ],
  },
  {
    id: "opacity",
    label: "Opacity",
    controls: ["elem-opacity"],
  },
] as const;

/** Delete is not a category: it is a direct action at the end of the strip. */
export const IMAGE_DELETE_ID = "elem-delete";

/** Every id the category mode moves, once. */
export const IMAGE_CONTROL_IDS: readonly string[] = IMAGE_CATEGORIES.flatMap(
  (category) => category.controls,
);

/** The category that owns a control id (null when the id is not in the table). */
export function categoryOfControl(id: string): ImageCategory | null {
  for (const category of IMAGE_CATEGORIES) {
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
