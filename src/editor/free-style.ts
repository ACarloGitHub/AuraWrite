// ============================================================================
// Free-layout drawing (F3) — how a free element is placed on screen.
//
// The element keeps living in the document tree after its anchor (that IS the
// anchor relation, contract §5), but it is painted outside the flow: absolutely
// positioned inside the editor's text column, at
//
//     top  = anchor's top + yOff
//     left = freeLeftPx(column, spec, width)
//     z-index = zLevel
//
// so the numbers on screen, the numbers the grouping uses and the numbers the
// print path will use (F3.2) all come from the same rule.
//
// The anchor element is PASSED IN by the plugin, which walks the document with
// `freeLayoutMap`. Guessing it from the DOM was the first version's mistake:
// the sibling before a picture can be another picture, or one of the page-break
// widgets the editor inserts between blocks, and neither is an anchor.
// ============================================================================

import type { Node as PMNode } from "prosemirror-model";
import { freeElementWidth, freeLeftPx, freeTopPx, parseFreeSpec, stackDepthOf, zLevelOf, type FreeSpec, type FreeXFrom } from "./free-layout";

/** The style keys this module owns; clearing must not touch anything else. */
const OWNED_STYLE_KEYS = [
  "position",
  "top",
  "left",
  "right",
  "bottom",
  "width",
  "margin",
  "marginLeft",
  "marginRight",
  "zIndex",
  "float",
] as const;

/** Kept here for the importers that already used it (free-commands, free-drag). */
export { freeElementWidth } from "./free-layout";

/** The CSS property name of one of the keys above (camelCase → kebab-case). */
function cssPropertyName(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** Remove every style this module owns from the element. */
function removeOwnedStyles(dom: HTMLElement): void {
  for (const key of OWNED_STYLE_KEYS) {
    dom.style.removeProperty(cssPropertyName(key));
  }
}

/** Remove every style this module has ever applied. */
export function clearFreeLayout(dom: HTMLElement): void {
  if (dom.dataset.awFree !== "1") return;
  delete dom.dataset.awFree;
  removeOwnedStyles(dom);
}

/**
 * I numeri da cui un elemento libero viene dipinto, LETTI prima di scrivere.
 *
 * Leggere e scrivere il DOM a righe alternate è il modo più sicuro di far
 * rifare l'impaginazione al browser una volta per elemento: `clientWidth` e
 * `offsetTop` chiedono il disegno aggiornato, e una scrittura appena fatta lo
 * rende vecchio. Misurato sul libro il 27-10: 108 ms per battuta, la voce più
 * cara di tutte, spesi dentro `textColumn` chiamata una volta per immagine.
 * Adesso le misure si fanno tutte insieme (la disposizione si calcola una volta
 * sola), e le scritture vengono dopo.
 */
export interface PaintGeometry {
  column: { left: number; width: number };
  /** Top of the anchor block in the host's own layout pixels. */
  anchorTop: number;
  /** The element's own width (attribute, or the box measured before painting). */
  width: number;
}

/** Top of the anchor block, or 0 when it is the element itself or missing. */
function anchorTopOf(dom: HTMLElement, anchorDom: HTMLElement | null): number {
  return anchorDom && anchorDom !== dom ? anchorDom.offsetTop : 0;
}

/** The element's width: the attribute when present, else the measured box. */
function measuredWidthOf(dom: HTMLElement, node: PMNode): number {
  return freeElementWidth(node) ?? Math.round(dom.offsetWidth);
}

/**
 * Read one element's painting numbers. `column` is passed in because it is the
 * same for the whole document and reading it costs a layout.
 */
export function readPaintGeometry(
  dom: HTMLElement,
  node: PMNode,
  anchorDom: HTMLElement | null,
  column: { left: number; width: number },
): PaintGeometry {
  return {
    column,
    anchorTop: anchorTopOf(dom, anchorDom),
    width: measuredWidthOf(dom, node),
  };
}

/**
 * Write the absolute box shared by the free and the Overlap elements: `top` is
 * the distance from the anchor, or "auto" for the static position (the place
 * the box already had before leaving the flow).
 *
 * Measuring happens before the switch: reading offsetWidth after going
 * absolute would feed the shrink-to-fit width back on the next update.
 */
function paintAbsoluteBox(dom: HTMLElement, top: number | "auto", left: number, width: number, depth: number): void {
  dom.style.position = "absolute";
  dom.style.top = top === "auto" ? "auto" : `${Math.round(top)}px`;
  dom.style.left = `${Math.round(left)}px`;
  dom.style.right = "auto";
  dom.style.bottom = "auto";
  dom.style.width = `${width}px`;
  dom.style.margin = "0";
  dom.style.zIndex = String(depth);
  dom.style.float = "none";
}

/** Top and left of a free element, from its spec and the measured geometry. */
function freePlacementOf(spec: FreeSpec, geometry: PaintGeometry): { top: number; left: number } {
  const column = geometry.column;
  return {
    top: freeTopPx(geometry.anchorTop, spec),
    left: freeLeftPx({ left: column.left, width: column.width }, spec, geometry.width),
  };
}

/**
 * Paint the element according to its `free` attribute.
 *
 * @param geometry the numbers read by `readPaintGeometry` before any write.
 */
export function applyFreeLayout(dom: HTMLElement, node: PMNode, geometry: PaintGeometry): void {
  const spec: FreeSpec | null = parseFreeSpec(node.attrs?.free);
  if (!spec) {
    clearFreeLayout(dom);
    return;
  }
  const width = geometry.width;
  if (width <= 0) return;

  const { top, left } = freePlacementOf(spec, geometry);

  // Negative for "behind the words", positive for "in front" (see
  // stackDepthOf: a positive number alone can never go under the text).
  paintAbsoluteBox(dom, top, left, width, stackDepthOf(zLevelOf(node)));
  dom.dataset.awFree = "1";
}

/** The horizontal reference of an Overlap element, from its alignment. */
function overlapXFrom(align: unknown): FreeXFrom {
  const value = String(align ?? "center");
  return value === "left" || value === "right" ? value : "center";
}

/**
 * Paint an element in the flow whose condition is Overlap (T1.2): it leaves the
 * page flow but keeps the place it already had, so the text that follows moves
 * up and passes over or under it according to the depth. `top: auto` is the
 * whole trick: for an absolutely positioned box it means "the static position",
 * i.e. exactly where the box sat before it was taken out of the flow.
 */
export function applyOverlapLayout(dom: HTMLElement, node: PMNode, geometry: PaintGeometry): void {
  const width = geometry.width;
  if (width <= 0) return;
  const column = geometry.column;
  const xFrom = overlapXFrom(node.attrs?.align);
  const left = freeLeftPx({ left: column.left, width: column.width }, { xFrom, xOff: 0, yOff: 0, g: "" }, width);

  // top: "auto" is the static position: the place it already occupied.
  paintAbsoluteBox(dom, "auto", left, width, stackDepthOf(zLevelOf(node)));
  dom.dataset.awOverlap = "1";
}

/** Remove every style `applyOverlapLayout` has ever applied. */
export function clearOverlapLayout(dom: HTMLElement): void {
  if (dom.dataset.awOverlap !== "1") return;
  delete dom.dataset.awOverlap;
  removeOwnedStyles(dom);
}

/**
 * Depth of an in-flow element that claims space (Wrapped / Unwrapped) — Carlo,
 * 2026-09-11: every element has a depth, not only the free ones. It stays in
 * the flow, but `position: relative` makes z-index apply without moving it (no
 * offset is set), so the Layers order decides who covers whom even between
 * in-flow elements.
 */
export function applyFlowDepth(dom: HTMLElement, level: number): void {
  dom.style.position = "relative";
  dom.style.zIndex = String(stackDepthOf(level));
  dom.dataset.awFlowDepth = "1";
}

/** Remove the depth styles `applyFlowDepth` has applied. */
export function clearFlowDepth(dom: HTMLElement): void {
  if (dom.dataset.awFlowDepth !== "1") return;
  delete dom.dataset.awFlowDepth;
  dom.style.removeProperty("position");
  dom.style.removeProperty("z-index");
}

/** A CSS padding value in pixels (0 when it is not a number). */
function paddingPx(value: string): number {
  return parseFloat(value) || 0;
}

/** The text column of the editor: content box of the scrollable host. */
export function textColumn(host: HTMLElement): { left: number; width: number } {
  const cs = getComputedStyle(host);
  const padLeft = paddingPx(cs.paddingLeft);
  const padRight = paddingPx(cs.paddingRight);
  const width = Math.max(1, host.clientWidth - padLeft - padRight);
  return { left: padLeft, width };
}
