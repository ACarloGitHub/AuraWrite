// ============================================================================
// Shape node — the drawn shape inside the document.
//
// It is an element exactly like the photo, the figure and the box: it leaves the
// text flow, hangs from a paragraph, turns, has a depth in the Layers window. All
// of that is inherited from `element-types.ts` + the free-layout engine; this
// file only declares WHAT a shape is and how its numbers travel in the markup.
//
// The drawing itself is not in the schema: ProseMirror creates DOM elements
// without the SVG namespace, so the markup carries the numbers (`data-aw-shape`
// and the markers below) and the drawing is painted by `shape-paint.ts`.
// ============================================================================

import type { NodeSpec } from "prosemirror-model";
import {
  FREE_LAYOUT_ATTRS,
  ROTATION_FLIP_ATTRS,
  SHARED_EFFECT_ATTRS,
  rotationFlipGetDOM,
  rotationFlipToDOM,
  sharedEffectGetDOM,
  sharedEffectToDOM,
} from "./enriched-schema";
import { freeLayoutGetDOM, freeLayoutToDOM } from "./free-layout";
import { textConditionFromMarker, textConditionMarker, textConditionOf, isWrapping, type TextCondition } from "./element-condition";
import { floatGapPx } from "./text-obstacles";
import { transformStyleOf } from "./element-view";
import { buildShapeSvg, shapeShadowOf } from "./shape-paint";
import {
  DEFAULT_BODY_HEIGHT_PX,
  DEFAULT_CUSP_PX,
  DEFAULT_HEAD_SIZE_PX,
  DEFAULT_SHAPE_WIDTH_PX,
  DEFAULT_STROKE_COLOR,
  DEFAULT_STROKE_WIDTH_PX,
  isShapeKind,
  normalizeShapeParams,
  shapeBoxSize,
  shapeRotationPivot,
  type ShapeBox,
  type ShapeParams,
} from "./shape-params";

const SHAPE_ALIGNS = ["left", "center", "right"] as const;

function oneOfAlign(value: string | null): "left" | "center" | "right" {
  const v = (value ?? "").trim();
  return (SHAPE_ALIGNS as readonly string[]).includes(v) ? (v as "left" | "center" | "right") : "center";
}

/** Number from a data-* marker; NaN becomes the fallback the caller names. */
function markerNumber(dom: HTMLElement, name: string, fallback: number | null): number | null {
  const raw = dom.getAttribute(name);
  if (raw === null || raw.trim() === "") return fallback;
  const n = parseFloat(raw);
  return isFinite(n) ? n : fallback;
}

/** The data-* markers of the shape's numbers, only when they differ from the defaults. */
function shapeParamMarkers(params: ShapeParams): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (params.strokeWidth !== DEFAULT_STROKE_WIDTH_PX) {
    attrs["data-stroke-width"] = String(params.strokeWidth);
  }
  if (params.strokeColor.toLowerCase() !== DEFAULT_STROKE_COLOR) {
    attrs["data-stroke-color"] = params.strokeColor;
  }
  if (params.fill) attrs["data-fill"] = params.fill;
  if (params.headSize !== DEFAULT_HEAD_SIZE_PX) {
    attrs["data-head-size"] = String(params.headSize);
  }
  if (params.bodyHeight !== DEFAULT_BODY_HEIGHT_PX) {
    attrs["data-body-height"] = String(params.bodyHeight);
  }
  if (params.dash !== "solid") attrs["data-dash"] = params.dash;
  if (params.curve !== 0) attrs["data-curve"] = String(params.curve);
  if (params.points !== 5) attrs["data-points"] = String(params.points);
  if (params.depth !== 55) attrs["data-depth"] = String(params.depth);
  if (params.cusp !== DEFAULT_CUSP_PX) attrs["data-cusp"] = String(params.cusp);
  return attrs;
}

/** The div's own attributes: class and the four values every shape carries. */
function baseShapeAttrs(
  params: ShapeParams,
  box: ShapeBox,
  align: "left" | "center" | "right",
): Record<string, string> {
  return {
    class: "aw-shape",
    "data-aw-shape": params.kind,
    "data-align": align,
    "data-width": String(box.width),
    "data-height": String(box.height),
  };
}

/** Float and margin rules for the exported markup, with the air the text keeps. */
function shapeFloatMargin(
  attrs: Record<string, unknown>,
  align: "left" | "center" | "right",
  condition: TextCondition,
): string[] {
  const out: string[] = [];
  const floating = !attrs.free && isWrapping(condition) && (align === "left" || align === "right");
  if (floating) {
    const gap = floatGapPx(attrs, "shape");
    out.push(`float: ${align}`);
    out.push(align === "left" ? `margin: 0 ${gap}px 0 0` : `margin: 0 0 0 ${gap}px`);
  } else if (align === "center") {
    out.push("margin-left: auto");
    out.push("margin-right: auto");
  } else if (align === "right") {
    out.push("margin-left: auto");
    out.push("margin-right: 0");
  } else {
    out.push("margin-left: 0");
    out.push("margin-right: auto");
  }
  return out;
}

/** Transform and pivot rules for the exported markup. */
function shapeTransformStyle(attrs: Record<string, unknown>): string[] {
  const out: string[] = [];
  const transform = transformStyleOf(attrs);
  if (transform) out.push(`transform: ${transform}`);
  // L2's one exception: an arrow turns around its tip, not around the box's
  // centre, so the point of the arrow stays where it was. The number is the
  // same one the view and the page count use (`shapeRotationPivot`).
  const pivot = shapeRotationPivot(attrs);
  if (pivot) out.push(`transform-origin: ${pivot.x}px ${pivot.y}px`);
  return out;
}

/** The opacity percentage when it actually dims the element, else null. */
function opacityPercentOf(attrs: Record<string, unknown>): number | null {
  const opacity = Number(attrs.opacity);
  return isFinite(opacity) && opacity < 100 ? opacity : null;
}

/** Read the shape's attributes off a parsed DOM element (re-import side). */
function parseShapeAttrs(dom: HTMLElement): Record<string, unknown> {
  const layout = freeLayoutGetDOM(dom);
  const kind = dom.getAttribute("data-aw-shape") || "";
  return {
    shape: isShapeKind(kind) ? kind : "line",
    width: markerNumber(dom, "data-width", DEFAULT_SHAPE_WIDTH_PX),
    height: markerNumber(dom, "data-height", DEFAULT_HEAD_SIZE_PX),
    strokeWidth: markerNumber(dom, "data-stroke-width", DEFAULT_STROKE_WIDTH_PX),
    strokeColor: dom.getAttribute("data-stroke-color") || DEFAULT_STROKE_COLOR,
    fill: dom.getAttribute("data-fill") || "",
    headSize: markerNumber(dom, "data-head-size", DEFAULT_HEAD_SIZE_PX),
    bodyHeight: markerNumber(dom, "data-body-height", DEFAULT_BODY_HEIGHT_PX),
    dash: dom.getAttribute("data-dash") || "",
    curve: markerNumber(dom, "data-curve", NaN),
    points: markerNumber(dom, "data-points", 5),
    depth: markerNumber(dom, "data-depth", 55),
    cusp: markerNumber(dom, "data-cusp", DEFAULT_CUSP_PX),
    align: oneOfAlign(dom.getAttribute("data-align")),
    wrap: textConditionFromMarker(dom.getAttribute("data-wrap")),
    opacity: markerNumber(dom, "data-opacity", 100),
    free: layout.free,
    zLevel: layout.zLevel,
    ...rotationFlipGetDOM(dom),
    ...sharedEffectGetDOM(dom),
  };
}

/**
 * D10 rule 1: the exported markup must stand on its own — the sheet and the
 * HTML file have no AuraWrite stylesheet, so size, alignment and air travel
 * inline, with the same numbers the calculator used.
 */
function shapeStyleParts(
  attrs: Record<string, unknown>,
  box: ShapeBox,
  align: "left" | "center" | "right",
  condition: TextCondition,
): string[] {
  const style: string[] = [
    `width: ${box.width}px`,
    `height: ${box.height}px`,
    "display: block",
    "box-sizing: border-box",
  ];
  style.push(...shapeFloatMargin(attrs, align, condition));
  const opacity = opacityPercentOf(attrs);
  if (opacity !== null) style.push(`opacity: ${Math.max(0, opacity) / 100}`);
  style.push(...shapeTransformStyle(attrs));
  return style;
}

/** The shape's own attributes, spread into the schema in `editor.ts`. */
export const SHAPE_NODE_SPEC: NodeSpec = {
  inline: false,
  group: "block",
  selectable: true,
  attrs: {
    shape: { default: "line" },
    // The box that hugs the shape (§6): the line's height is its stroke's, so
    // only the arrow stores a height (that of its head).
    width: { default: DEFAULT_SHAPE_WIDTH_PX },
    height: { default: DEFAULT_HEAD_SIZE_PX },
    strokeWidth: { default: DEFAULT_STROKE_WIDTH_PX },
    strokeColor: { default: DEFAULT_STROKE_COLOR },
    // Inside of the closed part; empty = the contour's own colour.
    fill: { default: "" },
    headSize: { default: DEFAULT_HEAD_SIZE_PX },
    // Height of the body rectangle, independent of the head's width.
    bodyHeight: { default: DEFAULT_BODY_HEIGHT_PX },
    // Pattern of the contour ("solid" when empty), the bend of the curve, and a
    // star's points with the depth of its notches.
    dash: { default: "" },
    curve: { default: 0 },
    points: { default: 5 },
    depth: { default: 55 },
    // How far a brace's cusp sticks out of its stem.
    cusp: { default: DEFAULT_CUSP_PX },
    // A drawn shape is never aspect-locked: the width is its length and the
    // height is its stroke (line) or its head's width (arrow) - two free axes.
    aspectLocked: { default: false },
    // Every element speaks the same three conditions and the same alignment.
    align: { default: "center" },
    wrap: { default: "wrapped" },
    // F3: depth and free position, the shared spec every element carries.
    ...FREE_LAYOUT_ATTRS,
    // U5: rotation and mirroring, like every other element.
    ...ROTATION_FLIP_ATTRS,
    // U1/U7: shadow and transparency are shared by every element. The shadow is
    // drawn on the drawing itself, not on a box around it.
    ...SHARED_EFFECT_ATTRS,
  },
  parseDOM: [
    {
      tag: "div[data-aw-shape]",
      getAttrs: (dom: HTMLElement | string) => {
        if (typeof dom === "string") return false;
        return parseShapeAttrs(dom);
      },
    },
  ],
  toDOM(node) {
    const params = normalizeShapeParams(node.attrs as Record<string, unknown>);
    const box = shapeBoxSize(node.attrs as Record<string, unknown>);
    const align = oneOfAlign(String(node.attrs.align ?? ""));
    const condition = textConditionOf(node);

    const attrs: Record<string, string> = baseShapeAttrs(params, box, align);
    Object.assign(attrs, shapeParamMarkers(params));
    const wrapMarker = textConditionMarker(condition);
    if (wrapMarker !== null) attrs["data-wrap"] = wrapMarker;
    Object.assign(attrs, freeLayoutToDOM(node));
    Object.assign(attrs, rotationFlipToDOM(node));
    Object.assign(attrs, sharedEffectToDOM(node));
    const opacity = opacityPercentOf(node.attrs as Record<string, unknown>);
    if (opacity !== null) {
      attrs["data-opacity"] = String(Math.max(0, Math.round(opacity)));
    }

    // D10 rule 1: the exported markup must stand on its own — the sheet and the
    // HTML file have no AuraWrite stylesheet, so size, alignment and air travel
    // inline, with the same numbers the calculator used.
    attrs.style = shapeStyleParts(
      node.attrs as Record<string, unknown>,
      box,
      align,
      condition,
    ).join("; ");

    return ["div", attrs, buildShapeSvg(params, box, shapeShadowOf(node.attrs as Record<string, unknown>))];
  },
};
