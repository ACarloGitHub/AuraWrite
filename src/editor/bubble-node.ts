// ============================================================================
// Bubble node — the speech balloon in the document.
//
// A separate element (Carlo, S6): it is NOT an option of the box. It speaks the
// same dialect as the other elements (D10): `data-*` markers plus an inline
// style, so the exported HTML and the print sheet stand on their own and the
// file re-imports exactly.
//
// The markup carries the drawing AND the text: the SVG is the balloon (body and
// tail as one path), the inner div is the editable text. The two are laid out
// from the same numbers (`bubble-geometry.ts`), so the text sits where the body
// was drawn.
// ============================================================================

import { type NodeSpec } from "prosemirror-model";
import {
  BUBBLE_AT_DEFAULT,
  BUBBLE_BASE_DEFAULT,
  BUBBLE_HEIGHT_DEFAULT,
  BUBBLE_PAD_X,
  BUBBLE_PAD_Y,
  BUBBLE_RADIUS_DEFAULT,
  BUBBLE_STROKE_COLOR_DEFAULT,
  BUBBLE_STROKE_DEFAULT,
  BUBBLE_TAIL_DEFAULT_OUT,
  BUBBLE_TAIL_DEFAULT_ALONG,
  BUBBLE_WIDTH_DEFAULT,
  type BubbleLayout,
} from "./bubble-geometry";
import { buildBubbleSvg, bubbleShadowOf } from "./bubble-paint";
import { bubbleLayoutOf } from "./pagination-cassie";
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
import {
  isWrapping,
  textConditionFromMarker,
  textConditionMarker,
  textConditionOf,
} from "./element-condition";
import { floatGapPx } from "./text-obstacles";
import { transformStyleOf } from "./element-view";

/** The node name, in one place. */
export const BUBBLE_NODE = "bubble";

const BODY_KINDS = ["rect", "ellipse"] as const;
const ALIGNS = ["left", "center", "right"] as const;

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function markerNumber(dom: HTMLElement, name: string, fallback: number): number {
  const raw = dom.getAttribute(name);
  if (raw == null || raw === "") return fallback;
  const n = parseFloat(raw);
  return isFinite(n) ? n : fallback;
}

/** The body's fill from its marker: "none" (or nothing) = no fill at all. */
function bubbleFillFromMarker(raw: string | null): string {
  if (raw == null || raw === "none") return "";
  return raw;
}

function bubbleAttrsFromDom(dom: HTMLElement) {
  const layout = freeLayoutGetDOM(dom);
  return {
    body: oneOf(dom.getAttribute("data-aw-bubble") || "", BODY_KINDS, "rect"),
    at: markerNumber(dom, "data-at", BUBBLE_AT_DEFAULT),
    tailOut: markerNumber(dom, "data-tail-out", BUBBLE_TAIL_DEFAULT_OUT),
    tailAlong: markerNumber(dom, "data-tail-along", BUBBLE_TAIL_DEFAULT_ALONG),
    base: markerNumber(dom, "data-base", BUBBLE_BASE_DEFAULT),
    bgColor: bubbleFillFromMarker(dom.getAttribute("data-bg")),
    borderWidth: markerNumber(dom, "data-border-width", BUBBLE_STROKE_DEFAULT),
    borderColor: dom.getAttribute("data-border-color") || BUBBLE_STROKE_COLOR_DEFAULT,
    borderStyle: oneOf(dom.getAttribute("data-border-style") || "", ["solid", "dashed", "dotted"] as const, "solid"),
    cornerRadius: markerNumber(dom, "data-radius", BUBBLE_RADIUS_DEFAULT),
    widthPx: markerNumber(dom, "data-width", BUBBLE_WIDTH_DEFAULT),
    heightPx: markerNumber(dom, "data-height", BUBBLE_HEIGHT_DEFAULT),
    align: oneOf(dom.getAttribute("data-align") || "", ALIGNS, "center"),
    wrap: textConditionFromMarker(dom.getAttribute("data-wrap")),
    opacity: markerNumber(dom, "data-opacity", 100),
    ...layout,
    ...rotationFlipGetDOM(dom),
    ...sharedEffectGetDOM(dom),
  };
}

function bubbleBaseAttrs(params: BubbleLayout["params"], align: string): Record<string, string> {
  return {
    class: "aw-bubble",
    "data-aw-bubble": params.body,
    "data-align": align,
    "data-width": String(params.width),
    "data-height": String(params.height),
  };
}

function bubbleGeometryAttrs(params: BubbleLayout["params"]): Record<string, string> {
  const out: Record<string, string> = {};
  if (params.at !== BUBBLE_AT_DEFAULT) out["data-at"] = String(params.at);
  if (params.tailOut !== BUBBLE_TAIL_DEFAULT_OUT) out["data-tail-out"] = String(params.tailOut);
  if (params.tailAlong !== BUBBLE_TAIL_DEFAULT_ALONG) out["data-tail-along"] = String(params.tailAlong);
  if (params.base !== BUBBLE_BASE_DEFAULT) out["data-base"] = String(params.base);
  return out;
}

function bubbleStrokeAttrs(params: BubbleLayout["params"]): Record<string, string> {
  const out: Record<string, string> = {};
  // Only a chosen colour is worth a marker: no fill is the default.
  if (params.fill) out["data-bg"] = params.fill;
  if (params.strokeWidth !== BUBBLE_STROKE_DEFAULT) {
    out["data-border-width"] = String(params.strokeWidth);
  }
  if (params.strokeColor.toLowerCase() !== BUBBLE_STROKE_COLOR_DEFAULT) {
    out["data-border-color"] = params.strokeColor;
  }
  if (params.dash !== "solid") out["data-border-style"] = params.dash;
  if (params.radius !== BUBBLE_RADIUS_DEFAULT) out["data-radius"] = String(params.radius);
  return out;
}

function bubbleOpacityOf(attrs: Record<string, unknown>): number | null {
  const opacity = Number(attrs.opacity);
  return isFinite(opacity) && opacity < 100 ? opacity : null;
}

function bubbleBoxStyles(layout: BubbleLayout): string[] {
  return [
    `width: ${layout.bodyW}px`,
    `height: ${layout.bodyH}px`,
    // The box's air, on the BOX: the frame band still belongs to the balloon,
    // so a press there selects it (the note's own rule).
    `padding: ${layout.insetY + BUBBLE_PAD_Y}px ${layout.insetX + BUBBLE_PAD_X}px`,
    "position: relative",
    "display: flow-root",
    "box-sizing: border-box",
  ];
}

function bubbleFloatStyles(
  attrs: Record<string, unknown>,
  align: string,
  condition: ReturnType<typeof textConditionOf>,
): string[] {
  const out: string[] = [];
  const floating = !attrs.free && isWrapping(condition) && (align === "left" || align === "right");
  if (floating) {
    const gap = floatGapPx(attrs, "bubble");
    out.push(`float: ${align}`);
    out.push(align === "left" ? `margin: 0 ${gap}px 0 0` : `margin: 0 0 0 ${gap}px`);
  } else if (align === "center") {
    out.push("margin-left: auto", "margin-right: auto");
  } else if (align === "right") {
    out.push("margin-left: auto");
  }
  return out;
}

function bubbleEffectStyles(attrs: Record<string, unknown>, opacity: number | null): string[] {
  const out: string[] = [];
  const transform = transformStyleOf(attrs);
  if (transform) out.push(`transform: ${transform}`);
  if (opacity !== null) out.push(`opacity: ${Math.max(0, opacity) / 100}`);
  return out;
}

function bubbleSvgStyleOf(layout: BubbleLayout): string {
  return `position: absolute; left: ${-layout.bodyLeft}px; top: ${-layout.bodyTop}px; pointer-events: none`;
}

export const BUBBLE_NODE_SPEC: NodeSpec = {
  content: "block+",
  group: "block",
  defining: true,
  selectable: true,
  attrs: {
    body: { default: "rect" },
    at: { default: BUBBLE_AT_DEFAULT },
    tailOut: { default: BUBBLE_TAIL_DEFAULT_OUT },
    tailAlong: { default: BUBBLE_TAIL_DEFAULT_ALONG },
    base: { default: BUBBLE_BASE_DEFAULT },
    bgColor: { default: "" },
    borderWidth: { default: BUBBLE_STROKE_DEFAULT },
    borderColor: { default: BUBBLE_STROKE_COLOR_DEFAULT },
    borderStyle: { default: "solid" },
    cornerRadius: { default: BUBBLE_RADIUS_DEFAULT },
    widthPx: { default: BUBBLE_WIDTH_DEFAULT },
    heightPx: { default: BUBBLE_HEIGHT_DEFAULT },
    // Two free axes: the four corners change width and height independently.
    aspectLocked: { default: false },
    align: { default: "center" },
    wrap: { default: "wrapped" },
    ...FREE_LAYOUT_ATTRS,
    ...SHARED_EFFECT_ATTRS,
    ...ROTATION_FLIP_ATTRS,
  },
  parseDOM: [
    {
      tag: "div[data-aw-bubble]",
      getAttrs: (dom: HTMLElement | string) => {
        if (typeof dom === "string") return false;
        return bubbleAttrsFromDom(dom);
      },
    },
  ],
  toDOM(node) {
    const layout = bubbleLayoutOf(node);
    const params = layout.params;
    const align = String(node.attrs.align ?? "center");
    const condition = textConditionOf(node);

    const attrs: Record<string, string> = bubbleBaseAttrs(params, align);
    Object.assign(attrs, bubbleGeometryAttrs(params));
    Object.assign(attrs, bubbleStrokeAttrs(params));
    const wrapMarker = textConditionMarker(condition);
    if (wrapMarker !== null) attrs["data-wrap"] = wrapMarker;
    Object.assign(attrs, freeLayoutToDOM(node));
    Object.assign(attrs, rotationFlipToDOM(node));
    Object.assign(attrs, sharedEffectToDOM(node));
    const opacity = bubbleOpacityOf(node.attrs as Record<string, unknown>);
    if (opacity !== null) {
      attrs["data-opacity"] = String(Math.max(0, Math.round(opacity)));
    }

    // D10 rule 1: the markup stands on its own — sizes, air and turn travel inline.
    // The element's box is the BODY; the drawing is placed around it.
    const style: string[] = bubbleBoxStyles(layout);
    style.push(...bubbleFloatStyles(node.attrs as Record<string, unknown>, align, condition));
    style.push(...bubbleEffectStyles(node.attrs as Record<string, unknown>, opacity));
    attrs.style = style.join("; ");

    const svg = buildBubbleSvg(layout, bubbleShadowOf(node.attrs as Record<string, unknown>));
    // The drawing's rectangle starts where the body starts, minus the tail's
    // reach: outside the box on purpose, so the contour can leave it.
    svg.setAttribute("style", bubbleSvgStyleOf(layout));

    // The text's frame is the box's inner space; only its stacking is stated, so
    // it paints after the drawing and the fill never covers the words.
    return [
      "div",
      attrs,
      svg,
      ["div", { class: "aw-bubble__content", style: "position: relative" }, 0],
    ];
  },
};
