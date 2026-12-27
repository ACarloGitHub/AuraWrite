// ============================================================================
// Element handles — the ONE place where a pointer reshapes an element.
//
// Three gestures live here, because each of them used to be written twice, once
// per node view, and a rule written twice drifts:
//
//  - TURNING an element (`startRotateDrag`, created 2026-09-15 for voice U7.1):
//    the image and the figure each had ~50 identical lines, and the box had no
//    handle at all, so giving the box one meant a third copy. An arrow passes a
//    pivot element and turns RELATIVE to the grab, because its pivot is its tip
//    and its handle sits above the tail, not above the centre.
//  - RESIZING from a corner (`startCornerResize`, voice U7.3, the same day):
//    reading the two copies side by side showed they had ALREADY drifted - see
//    "the drift" below. That is the whole argument for this file, stated as a
//    fact instead of a warning.
//  - RESIZING a drawn shape from its own vertices (`startShapePartDrag`): an
//    arrow is not a rectangle, so its handles sit on the tip, on the two base
//    vertices and on the body, and they write the shape's parameters rather than
//    the box's measure. The gesture is shared (L4's helper and the measured
//    zoom); what each part means belongs to the shape's own modules.
//
// What is deliberately NOT here: which element each view paints and which
// attributes the size or the angle is written into. The gesture is shared; the
// data stays with the element that owns it. The box's single width handle is
// not here either: it has no second axis (its height is the text's, Carlo's
// decision of 2026-09-15), so it keeps its own small rule and shares the
// helpers that make it honest - `pointerInElementAxes` and the measured zoom.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { appliedScale } from "./editor-zoom";
import { pointerInElementAxes, transformWithRotation } from "./element-view";
import { setNodeAttrs } from "./element-commands";

// ---------------------------------------------------------------------------
// The corner handles: resize
// ---------------------------------------------------------------------------

/** The four corners, named as the stylesheet names them. */
export const CORNER_HANDLES = ["tl", "tr", "bl", "br"] as const;

export type Corner = (typeof CORNER_HANDLES)[number];

/**
 * Class of the corner handles. The name says "image" and is kept on purpose:
 * the figure has been reusing the image's rules since the single-element engine
 * (U1-U6), the stylesheet speaks that name, and renaming it would move six
 * rules to change nothing on screen - the stylesheet reorder's own law says a
 * rename is not part of a reorganisation. The drawn shapes will hang their own
 * handles next to these; the name can be settled then, in one pass.
 */
const CORNER_CLASS = "image-resize-handle";

/** Smallest size a handle may drive an element to, in page units. */
const MIN_WIDTH_PX = 50;
const MIN_HEIGHT_PX = 20;

function hasHandleClass(target: EventTarget | null, className: string): boolean {
  return target instanceof HTMLElement && target.classList.contains(className);
}

/** True when a pointer event lands on a corner handle. */
export function isCornerHandle(target: EventTarget | null): boolean {
  return hasHandleClass(target, CORNER_CLASS);
}

function createHandle(className: string, onDown: (event: MouseEvent) => void): HTMLDivElement {
  const handle = document.createElement("div");
  handle.className = className;
  handle.addEventListener("mousedown", onDown);
  return handle;
}

function trackPointerDrag(
  onMove: (event: MouseEvent) => void,
  onUp: (event: MouseEvent) => void
): void {
  const onPointerUp = (event: MouseEvent): void => {
    document.removeEventListener("mousemove", onMove);
    document.removeEventListener("mouseup", onPointerUp);
    onUp(event);
  };
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onPointerUp);
}

/** Create the four corner handles on `host`; `onCorner` gets each mousedown. */
export function createCornerHandles(
  host: HTMLElement,
  onCorner: (event: MouseEvent, corner: Corner) => void
): HTMLElement[] {
  const handles: HTMLElement[] = [];
  for (const corner of CORNER_HANDLES) {
    const handle = createHandle(`${CORNER_CLASS} ${CORNER_CLASS}--${corner}`, (e) => onCorner(e, corner));
    host.appendChild(handle);
    handles.push(handle);
  }
  return handles;
}

export interface CornerResize {
  view: EditorView;
  getPos: () => number | undefined;
  event: MouseEvent;
  corner: Corner;
  /** The size the element has NOW, in page units (its own photo box). */
  startWidth: number;
  startHeight: number;
  /** Ratio (height / width) to fall back on before any size is stored. */
  naturalRatio: number;
  /** Overrides for the minimum sizes, in page units. */
  minWidthPx?: number;
  minHeightPx?: number;
  /** Paint the running size while the pointer moves. */
  paint: (widthPx: number, heightPx: number) => void;
  /** Write the size into the document, once, at release. */
  commit: (widthPx: number, heightPx: number) => void;
}

function turnedPointerRun(
  ev: MouseEvent,
  startX: number,
  startY: number,
  zoom: number,
  rotation: number,
  flipH: boolean,
  flipV: boolean
): { dx: number; dy: number } {
  const turned = pointerInElementAxes(
    (ev.clientX - startX) / zoom,
    (ev.clientY - startY) / zoom,
    rotation
  );
  return { dx: flipH ? -turned.dx : turned.dx, dy: flipV ? -turned.dy : turned.dy };
}

/**
 * Drag a corner: the element follows the hand, along its OWN axes.
 *
 * **The drift this function ends.** After the per-corner signs, BOTH growth
 * numbers mean "bigger", so the direction of a locked (proportional) resize can
 * only be the sign of their SUM. The figure did that. The image had a second
 * branch that SUBTRACTED them for the top-right and bottom-left corners, so
 * with the proportions locked and the pointer running mostly up or down, those
 * two corners moved the photo the OPPOSITE way to the hand. Nobody had seen it
 * because the FR chapter's proofs deliberately UNLOCKED the proportions: a
 * locked resize pulled vertically was never tested. One rule survives: the sum.
 *
 * The two laws the gesture obeys are the same the rest of the engine obeys: the
 * pointer's run is divided by the magnification MEASURED on the page (L5) and
 * only then turned onto the element's axes (L4).
 */
export function startCornerResize(opts: CornerResize): void {
  const { view, getPos, event, corner, startWidth, startHeight, naturalRatio, paint, commit } =
    opts;
  const minWidth = opts.minWidthPx ?? MIN_WIDTH_PX;
  const minHeight = opts.minHeightPx ?? MIN_HEIGHT_PX;

  event.preventDefault();
  event.stopPropagation();
  const pos = getPos();
  if (pos == null) return;
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;

  const aspectLocked = node.attrs.aspectLocked !== false;
  const startX = event.clientX;
  const startY = event.clientY;
  const ratio = startHeight / startWidth || naturalRatio;
  const zoom = appliedScale(view.dom) || 1;
  const rotation = (node.attrs.rotation as number) || 0;
  // A mirrored element draws its handles on the other side: the hand's run must
  // be mirrored back, or the box grows the wrong way (the brace flipped to "}"
  // is the everyday case).
  const flipH = !!node.attrs.flipH;
  const flipV = !!node.attrs.flipV;

  const computeNewSize = (ev: MouseEvent): { width: number; height: number } => {
    // Divided by the zoom FIRST, then turned onto the element's own axes (defect 13).
    const { dx, dy } = turnedPointerRun(ev, startX, startY, zoom, rotation, flipH, flipV);
    // After these two signs, both numbers mean "bigger", whichever corner is held.
    const growX = corner === "tl" || corner === "bl" ? -dx : dx;
    const growY = corner === "tl" || corner === "tr" ? -dy : dy;
    const width = Math.max(minWidth, startWidth + growX);
    const height = Math.max(minHeight, startHeight + growY);
    if (!aspectLocked) return { width, height };
    const travel = (Math.abs(growX) + Math.abs(growY)) / 2;
    const newWidth = Math.max(minWidth, startWidth + (growX + growY >= 0 ? travel : -travel));
    return { width: newWidth, height: Math.round(newWidth * ratio) };
  };

  const onMove = (ev: MouseEvent) => {
    const { width, height } = computeNewSize(ev);
    paint(width, height);
  };
  trackPointerDrag(onMove, (ev) => {
    const { width, height } = computeNewSize(ev);
    commit(Math.round(width), Math.round(height));
  });
}

// ---------------------------------------------------------------------------
// The rotation handle: turn
// ---------------------------------------------------------------------------

/** Class of the shared rotation handle (styled in `05-document.css`). */
export const ROTATE_HANDLE_CLASS = "aw-rotate-handle";

/** True when a pointer event lands on the rotation handle. */
export function isRotateHandle(target: EventTarget | null): boolean {
  return hasHandleClass(target, ROTATE_HANDLE_CLASS);
}

/**
 * Build the rotation handle and hang it on the element that carries the turn.
 *
 * `title` is optional on purpose: images and figures never had a tooltip on this
 * handle and keep none, while an element gaining it for the first time (the box)
 * can explain itself.
 */
export function createRotateHandle(
  painted: HTMLElement,
  onStart: (event: MouseEvent) => void,
  title?: string
): HTMLElement {
  const handle = createHandle(ROTATE_HANDLE_CLASS, onStart);
  if (title) handle.title = title;
  painted.appendChild(handle);
  return handle;
}

function pointerBearingAt(ev: MouseEvent, centerX: number, centerY: number): number {
  return (Math.atan2(ev.clientY - centerY, ev.clientX - centerX) * 180) / Math.PI;
}

function normalisedAngle(deg: number): number {
  return ((Math.round(deg) % 360) + 360) % 360;
}

function foldedAngleDelta(fromBearing: number, toBearing: number): number {
  return ((toBearing - fromBearing + 540) % 360) - 180;
}

/**
 * Start a rotation drag.
 *
 * Behaviour is what the two copies always did, so that nothing visible changes
 * for images and figures: the angle is read off the centre of the PAINTED box
 * (law L2 - the centre is what decides the page, so it must not move), it is
 * painted on the element that already carries the transform (law L3 - one place,
 * not a wrapper too), and it reaches the document only when the pointer is
 * released, in whole degrees normalised to 0-359.
 *
 * Two options exist for the one element whose pivot is not the centre:
 *  - `pivot`: the DOM element that marks the pivot (the arrow's tip handle). Its
 *    centre is read from the DOM, so the angle is right at any zoom and after the
 *    element has turned.
 *  - `relative`: the angle is the one the element HAD plus how far the hand has
 *    moved around the pivot. Needed when the handle does not sit above the pivot
 *    at rest (the arrow's handle is above the tail), where the absolute reading
 *    would snap the element to the pointer on the first move.
 */
export function startRotateDrag(
  view: EditorView,
  getPos: () => number | undefined,
  painted: HTMLElement,
  event: MouseEvent,
  options: { pivot?: HTMLElement | null; relative?: boolean } = {}
): void {
  event.preventDefault();
  event.stopPropagation();
  const pos = getPos();
  if (pos == null) return;
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;

  const rect = painted.getBoundingClientRect();
  const pivotRect = options.pivot?.getBoundingClientRect();
  const centerX = pivotRect ? pivotRect.left + pivotRect.width / 2 : rect.left + rect.width / 2;
  const centerY = pivotRect ? pivotRect.top + pivotRect.height / 2 : rect.top + rect.height / 2;

  /** The pointer's bearing from the pivot, in degrees. */
  const bearing = (ev: MouseEvent): number => pointerBearingAt(ev, centerX, centerY);

  const startRotation = Number(node.attrs.rotation) || 0;
  const grabBearing = bearing(event);

  /**
   * How far the hand has gone round, folded into -180..180. Without the fold a
   * drag across the ±180 boundary would read as a jump of a full turn.
   */
  const deltaFromGrab = (ev: MouseEvent): number => foldedAngleDelta(grabBearing, bearing(ev));

  /** The angle to paint for this pointer position. */
  const computeRotation = (ev: MouseEvent): number => {
    if (options.relative) {
      return normalisedAngle(startRotation + deltaFromGrab(ev));
    }
    return normalisedAngle(bearing(ev) + 90);
  };

  const onMove = (ev: MouseEvent) => {
    painted.style.transform = transformWithRotation(
      computeRotation(ev),
      node.attrs.flipH as boolean,
      node.attrs.flipV as boolean
    );
  };

  trackPointerDrag(onMove, (ev) => {
    const deg = computeRotation(ev);
    setNodeAttrs(view, pos, { ...node.attrs, rotation: deg });
  });
}

// ---------------------------------------------------------------------------
// The drawn shape's own handles: its corners
// ---------------------------------------------------------------------------

const SHAPE_HANDLE_CLASS = "aw-shape-handle";

/** True when a pointer event lands on one of the shape's own handles. */
export function isShapeHandle(target: EventTarget | null): boolean {
  return hasHandleClass(target, SHAPE_HANDLE_CLASS);
}

/**
 * Create the shape's own handles on `host`; `onGrab` gets each mousedown with the
 * part that was grabbed. Their POSITIONS are the shape's business: the view
 * places them on the corners its geometry names, and hides the ones the current
 * kind does not have.
 */
export function createShapeHandles(
  host: HTMLElement,
  parts: readonly string[],
  onGrab: (event: MouseEvent, part: string) => void
): Record<string, HTMLElement> {
  const handles: Record<string, HTMLElement> = {};
  for (const part of parts) {
    const handle = createHandle(`${SHAPE_HANDLE_CLASS} ${SHAPE_HANDLE_CLASS}--${part}`, (e) => onGrab(e, part));
    host.appendChild(handle);
    handles[part] = handle;
  }
  return handles;
}

export interface ShapePartDrag {
  view: EditorView;
  getPos: () => number | undefined;
  event: MouseEvent;
  /** Every move, in the element's own axes and in page units. */
  onMove: (dx: number, dy: number) => void;
  /** Once, at release, with the final run. */
  onCommit: (dx: number, dy: number) => void;
}

/**
 * Drag one of a shape's own handles.
 *
 * L4 and L5 apply exactly as they do for the corners: the pointer's run is
 * divided by the magnified size actually applied to the page and then turned
 * onto the element's own axes, so a turned arrow reshapes along its own
 * direction and a zoomed page does not make the shape grow faster.
 */
export function startShapePartDrag(opts: ShapePartDrag): void {
  const { view, getPos, event, onMove, onCommit } = opts;
  event.preventDefault();
  event.stopPropagation();
  const pos = getPos();
  if (pos == null) return;
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;

  const startX = event.clientX;
  const startY = event.clientY;
  const zoom = appliedScale(view.dom) || 1;
  const rotation = (node.attrs.rotation as number) || 0;
  // Mirrored, the drawing's handles are on the other side: the run is mirrored
  // back so a handle still follows the hand.
  const flipH = !!node.attrs.flipH;
  const flipV = !!node.attrs.flipV;

  const turnedRun = (ev: MouseEvent): { dx: number; dy: number } =>
    turnedPointerRun(ev, startX, startY, zoom, rotation, flipH, flipV);

  const onPointerMove = (ev: MouseEvent): void => {
    const { dx, dy } = turnedRun(ev);
    onMove(dx, dy);
  };
  trackPointerDrag(onPointerMove, (ev) => {
    const { dx, dy } = turnedRun(ev);
    onCommit(dx, dy);
  });
}

