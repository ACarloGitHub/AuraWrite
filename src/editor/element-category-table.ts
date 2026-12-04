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
// engine. The image surface is the first and only one for now; box, shape,
// bubble and table keep the old bar until their own descriptor is added.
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
}

export const IMAGE_CATEGORIES: readonly CategorySpec[] = [
  {
    id: "wrap",
    label: "Text wrap",
    sign:
      '<path d="M4 4h16"/><path d="M4 9h6"/><rect x="13" y="8" width="7" height="8"/>' +
      '<path d="M4 13h6"/><path d="M4 20h16"/>',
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
    sign:
      '<path d="M3 7v10"/><path d="M21 7v10"/><path d="M6 12h12"/>' +
      '<path d="M8 10l-2 2 2 2"/><path d="M16 10l2 2-2 2"/>',
    controls: ["img-width", "img-height", "img-x-field", "img-y-field", "img-aspect-lock"],
  },
  {
    id: "rotation",
    label: "Rotation",
    sign:
      '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/>' +
      '<path d="M21 3v5h-5"/>',
    controls: ["elem-rotation", "elem-rotate-left", "elem-rotate-right", "elem-flip-h", "elem-flip-v"],
  },
  {
    id: "frame",
    label: "Frame",
    sign: '<path d="M4 20V10a6 6 0 0 1 6-6h10"/>',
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
    sign:
      '<rect x="4" y="4" width="11" height="11"/>' +
      '<rect x="9" y="9" width="11" height="11" stroke-dasharray="2 2"/>',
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
    sign:
      '<rect x="4" y="4" width="16" height="9"/><path d="M7 17h10"/><path d="M9 20h6"/>',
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
    sign:
      '<rect x="4" y="4" width="16" height="16"/>' +
      '<rect x="4" y="4" width="8" height="16" fill="currentColor" stroke="none" opacity=".45"/>',
    controls: ["elem-opacity"],
  },
] as const;

/** Delete is not a category: it is a direct action at the end of the strip. */
export const ELEMENT_DELETE_ID = "elem-delete";

/** The image/figure bar is the first surface; the only one for now. */
export const ELEMENT_CATEGORY_SURFACES: readonly ElementCategorySurface[] = [
  { id: "image", section: "image", categories: IMAGE_CATEGORIES },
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