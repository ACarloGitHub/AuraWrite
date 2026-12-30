// ============================================================================
// The X/Y fields of a free element — one implementation for every kind.
//
// Until now the two fields lived only in the image section of the bar, inside
// `updateImageToolbar`, with their own listeners: so an image and a figure could
// be placed by hand from the bar, and a box, a shape or a balloon could only be
// dragged with the mouse. `setFreePosition` (free-commands.ts) already worked on
// any free node — the gap was the two numbers, not the move.
//
// One place now: the six new pairs (box, shape, bubble) and the image's own pair
// are bound and painted here, by kind. Adding a kind means a line in PREFIXES and
// the two fields in the markup; it does not mean a copy of this file.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import type { Node as PMNode } from "prosemirror-model";
import { getSelectedElement } from "./element-commands";
import { ELEMENT_KINDS, elementTypeOf } from "./element-types";
import { freeElementWidth, freeLeftPx, parseFreeSpec, type FreeSpec } from "./free-layout";
import { textColumn } from "./free-style";

/**
 * The prefix of the X/Y pair each kind uses. `img` covers both the bare photo and
 * the figure, because they carry the same photo attributes and share one section
 * of the bar (element-types.ts).
 */
const PREFIXES: Record<string, string> = {
  image: "img",
  figure: "img",
  styled_box: "box",
  shape: "shape",
  bubble: "bubble",
};

/** Every pair there is, including the ones whose kind is not selected. */
const ALL_PREFIXES = ["img", "box", "shape", "bubble"] as const;

function input(id: string): HTMLInputElement | null {
  const element = document.getElementById(id);
  return element instanceof HTMLInputElement ? element : null;
}

function wrapper(id: string): HTMLElement | null {
  // The label around the field travels with it when the category bar changes
  // section, so the whole label is what hides, never the bare input.
  const element = document.getElementById(id);
  return element instanceof HTMLElement ? element : null;
}

function prefixOf(node: PMNode): string | null {
  const kind = elementTypeOf(node)?.kind;
  return kind ? (PREFIXES[kind] ?? null) : null;
}

/** Show or hide the label of one X/Y pair (the label travels with its field). */
function showPair(prefix: string, visible: boolean): void {
  const xWrap = wrapper(`${prefix}-x-field`);
  const yWrap = wrapper(`${prefix}-y-field`);
  if (xWrap) xWrap.hidden = !visible;
  if (yWrap) yWrap.hidden = !visible;
}

/** The element's own width: the attribute when the table names one, else the painted box. */
function elementWidthOf(view: EditorView, node: PMNode, pos: number): number {
  const dom = view.nodeDOM(pos);
  return freeElementWidth(node) ?? (dom instanceof HTMLElement ? Math.round(dom.offsetWidth) : 0);
}

/** A position in whole pixels, as the field shows it. */
function offsetText(value: number): string {
  return String(Math.round(value));
}

/**
 * Write a field's text unless it is the one being typed in: rewriting it under
 * the caret would cut the number in half at the first transaction.
 */
function paintField(field: HTMLInputElement | null, text: string): void {
  if (field && document.activeElement !== field) field.value = text;
}

/** Fill the pair of one prefix, and hide every pair that is not this element's. */
function paint(
  view: EditorView,
  prefix: string,
  node: PMNode | null,
  pos: number,
  spec: FreeSpec | null,
): void {
  const mine = !!node && !!spec && prefixOf(node) === prefix;
  showPair(prefix, mine);
  if (!node || !spec || !mine) return;

  const column = textColumn(view.dom as HTMLElement);
  const width = elementWidthOf(view, node, pos);
  const x = input(`${prefix}-x`);
  paintField(x, offsetText(freeLeftPx(column, spec, width) - column.left));
  const y = input(`${prefix}-y`);
  paintField(y, offsetText(spec.yOff));
}

/** The numbers of the selected element, or every pair hidden (not free, no element). */
export function syncFreePositionFields(view: EditorView): void {
  const target = getSelectedElement(view, ELEMENT_KINDS);
  const spec = target ? parseFreeSpec(target.node.attrs?.free) : null;
  for (const prefix of ALL_PREFIXES) {
    paint(view, prefix, target?.node ?? null, target?.pos ?? 0, spec);
  }
}

/** While a free element is dragged, its pair follows the pointer. */
function preview(view: EditorView, pos: number, x: number, y: number): void {
  const node = view.state.doc.nodeAt(pos);
  const prefix = node ? prefixOf(node) : null;
  if (!prefix) return;
  for (const other of ALL_PREFIXES) showPair(other, other === prefix);
  previewFields(prefix, x, y);
}

/** Write the dragged element's numbers without the focus guard of the bar. */
function previewFields(prefix: string, x: number, y: number): void {
  const xField = input(`${prefix}-x`);
  const yField = input(`${prefix}-y`);
  if (xField && Number.isFinite(x)) xField.value = offsetText(x);
  if (yField && Number.isFinite(y)) yField.value = offsetText(y);
}

/** The position the drag preview speaks about, when the event carries one. */
function previewDetail(event: Event): { pos: number; x: number; y: number } | null {
  const detail = (event as CustomEvent).detail as
    | { pos?: number; x?: number; y?: number }
    | undefined;
  if (!detail || typeof detail.pos !== "number") return null;
  return { pos: detail.pos, x: Number(detail.x), y: Number(detail.y) };
}

type PositionPart = { xFrom: "left"; xOff: number } | { yOff: number };

/** Bind one X or Y field: a valid number goes to setFreePosition, else resync. */
function bindPositionField(
  view: EditorView,
  id: string,
  partOf: (value: number) => PositionPart,
): void {
  const field = input(id);
  if (!field) return;
  field.addEventListener("change", async () => {
    const value = parseFloat(field.value);
    if (!Number.isFinite(value)) {
      syncFreePositionFields(view);
      return;
    }
    const { setFreePosition } = await import("./free-commands");
    if (!setFreePosition(view, partOf(value))) syncFreePositionFields(view);
  });
}

/**
 * Bind the eight fields once. Both numbers go through `setFreePosition`, the same
 * function the release of a drag calls: one writer for a free element's place.
 */
export function setupFreePositionFields(view: EditorView): void {
  for (const prefix of ALL_PREFIXES) {
    bindPositionField(view, `${prefix}-x`, (value) => ({ xFrom: "left", xOff: value }));
    bindPositionField(view, `${prefix}-y`, (value) => ({ yOff: value }));
  }

  window.addEventListener("aurawrite:free-position-preview", (event) => {
    const detail = previewDetail(event);
    if (!detail) return;
    preview(view, detail.pos, detail.x, detail.y);
  });
}