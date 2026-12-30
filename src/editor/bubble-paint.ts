// ============================================================================
// Bubble paint — the ONE place that turns a balloon's numbers into a drawing.
//
// Body and tail are one path (see `bubble-geometry.ts`), so the contour and the
// shadow run around the whole balloon without a seam. Same idea as
// `shape-paint.ts`: the editor, the sheet and the exported HTML all call this
// function, so the balloon cannot be one thing on screen and another on paper.
//
// Vector, not bitmap: the printer keeps its resolution.
// ============================================================================

import { type BubbleLayout } from "./bubble-geometry";
import { shapeShadowOf, type ShapeShadow } from "./shape-paint";

const SVG_NS = "http://www.w3.org/2000/svg";

let bubbleShadowSeq = 0;

function svgElement<T extends SVGElement>(tag: string): T {
  return document.createElementNS(SVG_NS, tag) as unknown as T;
}

function setSvgBounds(svg: SVGSVGElement, width: number, height: number): void {
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
}

function createShadowFilter(shadow: ShapeShadow): SVGFilterElement {
  const filter = svgElement<SVGFilterElement>("filter");
  filter.setAttribute("id", `aw-bubble-shadow-${++bubbleShadowSeq}`);
  filter.setAttribute("x", "-50%");
  filter.setAttribute("y", "-50%");
  filter.setAttribute("width", "200%");
  filter.setAttribute("height", "200%");
  const drop = svgElement<SVGElement>("feDropShadow");
  drop.setAttribute("dx", String(shadow.dx));
  drop.setAttribute("dy", String(shadow.dy));
  drop.setAttribute("stdDeviation", String(Math.max(0.01, shadow.blur / 2)));
  drop.setAttribute("flood-color", shadow.color);
  drop.setAttribute("flood-opacity", String(shadow.opacity));
  filter.appendChild(drop);
  return filter;
}

function attachShadowFilter(
  svg: SVGSVGElement,
  layer: SVGGElement,
  shadow?: ShapeShadow | null,
): void {
  if (!shadow) return;
  const filter = createShadowFilter(shadow);
  svg.appendChild(filter);
  layer.setAttribute("filter", `url(#${filter.getAttribute("id")})`);
}

function dashArrayOf(dash: string): string | null {
  if (dash === "dashed") return "6 4";
  if (dash === "dotted") return "0.1 4";
  return null;
}

function applyStrokeAttributes(path: SVGPathElement, params: BubbleLayout["params"]): void {
  if (params.strokeWidth > 0) {
    path.setAttribute("stroke", params.strokeColor);
    path.setAttribute("stroke-width", String(params.strokeWidth));
    path.setAttribute("stroke-linejoin", "round");
    const dashArray = dashArrayOf(params.dash);
    if (dashArray) path.setAttribute("stroke-dasharray", dashArray);
  } else {
    path.setAttribute("stroke", "none");
  }
}

/**
 * Build the drawing of one balloon, in the element's own coordinates (the body
 * starts at `layout.bodyLeft`, `layout.bodyTop`).
 */
export function buildBubbleSvg(
  layout: BubbleLayout,
  shadow?: ShapeShadow | null,
): SVGSVGElement {
  const params = layout.params;
  const width = Math.max(1, layout.boxW);
  const height = Math.max(1, layout.boxH);

  const svg = svgElement<SVGSVGElement>("svg");
  setSvgBounds(svg, width, height);
  // The contour sits half a stroke outside the outline and the shadow is drawn
  // beyond the box: the drawing must be allowed to leave its own rectangle.
  svg.style.overflow = "visible";

  const layer = svgElement<SVGGElement>("g");
  attachShadowFilter(svg, layer, shadow);
  svg.appendChild(layer);

  const path = svgElement<SVGPathElement>("path");
  path.setAttribute("d", bubblePathData(layout));
  // The body is painted inside, like the note's background; an empty fill
  // leaves the contour alone. The drawing sits BEHIND the text, so the paint
  // never covers the words.
  path.setAttribute("fill", params.fill || "none");
  applyStrokeAttributes(path, params);
  layer.appendChild(path);
  return svg;
}

function roundedCoord(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

/** The path of the balloon in the element's coordinates, as SVG path data. */
export function bubblePathData(layout: BubbleLayout): string {
  const points = layout.outline;
  if (points.length < 3) return "";
  let d = `M ${roundedCoord(points[0].x)} ${roundedCoord(points[0].y)}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${roundedCoord(points[i].x)} ${roundedCoord(points[i].y)}`;
  }
  return `${d} Z`;
}

/** The shadow a balloon carries, from the shared effect attributes, or null. */
export function bubbleShadowOf(attrs: Record<string, unknown> | undefined): ShapeShadow | null {
  return shapeShadowOf(attrs);
}

/**
 * Move the drawing to a new geometry WITHOUT rebuilding it.
 *
 * A hand dragging a corner must see the balloon follow it, not a drawing that
 * disappears and comes back (Carlo, 01-11). Only the numbers of the path and
 * the rectangle of the SVG change here; the filter and the stroke stay.
 */
export function updateBubbleSvg(svg: SVGSVGElement, layout: BubbleLayout): void {
  const width = Math.max(1, layout.boxW);
  const height = Math.max(1, layout.boxH);
  setSvgBounds(svg, width, height);
  const path = svg.querySelector("path");
  if (path) path.setAttribute("d", bubblePathData(layout));
}

function shadowKeyPart(shadow?: ShapeShadow | null): string {
  if (!shadow) return "";
  return `${shadow.dx},${shadow.dy},${shadow.blur},${shadow.color},${shadow.opacity}`;
}

/**
 * A short signature of the drawing's STYLE: when this changes the SVG is built
 * again (filter, stroke, fill); when only the geometry changes, the view updates
 * the existing path instead.
 */
export function bubbleStyleKey(params: BubbleLayout["params"], shadow?: ShapeShadow | null): string {
  return [
    params.body,
    params.fill,
    params.strokeColor,
    params.strokeWidth,
    params.dash,
    shadowKeyPart(shadow),
  ].join("|");
}
