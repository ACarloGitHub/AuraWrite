// ============================================================================
// Element view — shared helpers for the three block elements that live in the
// document (image, figure, styled_box).
//
// The three families had grown three copies of the same view/command code
// (cached style writes, rotation transform, frame and shadow painting, caption
// strip, keyboard guard). This module is the ONE place those rules live, so a
// correction lands once instead of three times and the three cannot drift
// apart. Structural extraction only: behaviour is byte-for-byte what the three
// separate copies did.
// ============================================================================

import { Node as PMNode } from "prosemirror-model";
import { NodeSelection, Plugin, TextSelection, type EditorState, type Selection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { computeImageCss, normalizeImageStyle } from "./image-style";
import { isLightBgColor } from "./box-style";
import { isWrapping, parseTextCondition, type TextCondition } from "./element-condition";

/** Per-element cache of the inline style values this code has written. */
export type StyleCache = Record<string, string | undefined>;

/**
 * Write an inline style property only when its value actually changes.
 * A value of null/undefined removes the property (falls back to CSS). The
 * cache is what keeps ProseMirror's mutation observer from reading our own
 * idempotent writes back as document edits.
 */
export function setStyleCached(
  cache: StyleCache,
  el: HTMLElement,
  prop: string,
  value: string | null | undefined,
): void {
  const v = value ?? undefined;
  if (cache[prop] === v) return;
  cache[prop] = v;
  if (v === undefined) el.style.removeProperty(prop);
  else el.style.setProperty(prop, v);
}

/** La scala dei capovolgimenti: entrambi, orizzontale, verticale o nessuna. */
function flipTransform(flipH: boolean, flipV: boolean): string | undefined {
  if (flipH && flipV) return "scale(-1, -1)";
  if (flipH) return "scaleX(-1)";
  if (flipV) return "scaleY(-1)";
  return undefined;
}

/** The CSS transform string for a node's rotation and flips (or undefined). */
export function transformStyleOf(attrs: Record<string, unknown>): string | undefined {
  const rotation = (attrs.rotation as number) || 0;
  const flipH = attrs.flipH as boolean;
  const flipV = attrs.flipV as boolean;
  const parts: string[] = [];
  if (rotation) parts.push(`rotate(${rotation}deg)`);
  const flip = flipTransform(flipH, flipV);
  if (flip) parts.push(flip);
  return parts.length ? parts.join(" ") : undefined;
}

/** The same transform during a live rotation drag, with an explicit angle. */
export function transformWithRotation(deg: number, flipH: boolean, flipV: boolean): string {
  const parts: string[] = [`rotate(${deg}deg)`];
  const flip = flipTransform(flipH, flipV);
  if (flip) parts.push(flip);
  return parts.join(" ");
}

/**
 * Frame (cornice) and shadow are DECORATIVE and wrap the whole unit (photo +
 * caption): the photo keeps only its corner radius; the frame is drawn as an
 * `outline` on the wrapper and the shadow as a `box-shadow` on the wrapper.
 * Neither participates in layout, so the photo/caption are NEVER reduced and
 * there is NO gap between frame and content (offset 0).
 */
/**
 * Turn a pointer displacement into the element's OWN axes.
 *
 * A drag reports `clientX`/`clientY`, which run along the screen. When the element is
 * rotated its width no longer grows to the right, so the displacement has to be turned
 * back by the same angle before it is added to the stored size: otherwise pulling a handle
 * sideways changes width AND height at once and the gesture does not follow the hand
 * (defect 13). A rotation pivots on the centre, which is why this is a pure turn of the
 * vector and needs no measurement of the box.
 */
export function pointerInElementAxes(
  deltaX: number,
  deltaY: number,
  rotationDeg: number
): { dx: number; dy: number } {
  const rad = -((rotationDeg || 0) * Math.PI) / 180;
  if (!rad) return { dx: deltaX, dy: deltaY };
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { dx: deltaX * cos - deltaY * sin, dy: deltaX * sin + deltaY * cos };
}

/** Lo stile dell'opacità dell'elemento: percentuale < 100, limitata a 0; null se piena. */
function opacityStyleOf(attrs: Record<string, unknown>): string | null {
  const opacity = Number(attrs.opacity);
  return isFinite(opacity) && opacity < 100 ? String(Math.max(0, opacity) / 100) : null;
}

export function applyFrameAndShadow(
  wrapperCache: StyleCache,
  wrapper: HTMLElement,
  imgCache: StyleCache,
  img: HTMLElement,
  attrs: Record<string, unknown>,
): void {
  const css = computeImageCss(normalizeImageStyle(attrs));
  const radius = css.borderRadius ?? null;
  const frame = css.border ?? null; // e.g. "2px solid #333" -> used as outline
  const shadow = css.boxShadow ?? null;

  setStyleCached(wrapperCache, wrapper, "border-radius", radius);
  setStyleCached(wrapperCache, wrapper, "outline", frame);
  setStyleCached(wrapperCache, wrapper, "outline-offset", frame ? "0px" : null);
  setStyleCached(wrapperCache, wrapper, "box-shadow", shadow);

  // A border on the <img> would shrink it (border-box) and split the frame
  // away from the caption, so the photo only mirrors the corner radius.
  setStyleCached(imgCache, img, "border-radius", radius);
  setStyleCached(imgCache, img, "border", null);
  setStyleCached(imgCache, img, "box-shadow", null);

  // U1: transparency is shared by every element; applied to the whole unit.
  setStyleCached(wrapperCache, wrapper, "opacity", opacityStyleOf(attrs));
}

/**
 * Mirror the element's text condition onto the screen markers:
 *  - `data-wrap` (float styling) only for wrapped;
 *  - `data-condition` always, so the stylesheet can tell the three apart.
 */
export function applyWrapMarker(el: HTMLElement, attrs: Record<string, unknown>): void {
  const condition: TextCondition = parseTextCondition(attrs.wrap);
  if (isWrapping(condition)) el.setAttribute("data-wrap", "");
  else el.removeAttribute("data-wrap");
  if (el.getAttribute("data-condition") !== condition) {
    el.setAttribute("data-condition", condition);
  }
}

/** Il padding verticale della didascalia: numero finito limitato a [0, 60], altrimenti 0. */
function captionPadOf(value: unknown): number {
  const n = Number(value);
  return isFinite(n) ? Math.max(0, Math.min(60, n)) : 0;
}

/** Background, vertical padding and dark-background legibility of a caption. */
/**
 * The caption strip's own look, computed ONCE for the editor and the exported dialect.
 *
 * The strip lives in the editor DOM (a class on the caption element) and in the markup
 * (a class plus an inline style): when the two disagree the paper shows the caption in the
 * body font, and a one-line caption suddenly costs two lines of height - which moves
 * anything positioned under it (Carlo, 2026-09-14).
 */
export function captionStripLook(attrs: Record<string, unknown>): {
  background: string;
  padding: string;
  classes: string[];
} {
  const background = String(attrs.captionBg ?? "");
  const top = captionPadOf(attrs.captionPadTop);
  const bottom = captionPadOf(attrs.captionPadBottom);
  const classes = ["image-caption"];
  if (background && !isLightBgColor(background)) classes.push("image-caption--dark-bg");
  return { background, padding: `${top}px 8px ${bottom}px`, classes };
}

export function applyCaptionStripStyle(el: HTMLElement, attrs: Record<string, unknown>): void {
  const look = captionStripLook(attrs);
  if (el.style.background !== look.background) {
    el.style.background = look.background;
  }
  if (el.style.padding !== look.padding) {
    el.style.padding = look.padding;
  }
  el.classList.toggle("image-caption--dark-bg", look.classes.includes("image-caption--dark-bg"));
}

interface AtomicElement {
  pos: number;
  node: PMNode;
}

/** Il vicino diretto alla giunzione del cursore, se è un elemento del tipo dato. */
function atomicSeamNeighbour(
  state: EditorState,
  sel: Selection,
  goingBack: boolean,
  nodeName: string,
): AtomicElement | null {
  const $pos = state.doc.resolve(sel.from);
  const seamNeighbour = goingBack ? $pos.nodeBefore : $pos.nodeAfter;
  if (!seamNeighbour || seamNeighbour.type.name !== nodeName) return null;
  const pos = goingBack ? sel.from - seamNeighbour.nodeSize : sel.from;
  return { pos, node: seamNeighbour };
}

/** Il fratello del blocco del cursore al bordo del testo, se è un elemento del tipo dato. */
function atomicBlockEdgeNeighbour(
  state: EditorState,
  sel: Selection,
  goingBack: boolean,
  nodeName: string,
): AtomicElement | null {
  const $pos = state.doc.resolve(sel.from);
  const atBlockEdge = goingBack
    ? $pos.parentOffset === 0
    : $pos.parentOffset === $pos.parent.content.size;
  if (!atBlockEdge || $pos.depth < 1) return null;
  const blockStart = $pos.before($pos.depth);
  const blockEnd = $pos.after($pos.depth);
  const sibling = goingBack
    ? state.doc.resolve(blockStart).nodeBefore
    : state.doc.resolve(blockEnd).nodeAfter;
  if (!sibling || sibling.type.name !== nodeName) return null;
  const pos = goingBack ? blockStart - sibling.nodeSize : blockEnd;
  return { pos, node: sibling };
}

/** Il nodo del tipo dato che contiene il cursore, se è alla prima/ultima posizione di testo. */
function atomicInsideEdge(
  state: EditorState,
  sel: Selection,
  goingBack: boolean,
  nodeName: string,
): AtomicElement | null {
  const $pos = state.doc.resolve(sel.from);
  for (let d = $pos.depth; d >= 1; d--) {
    const n = $pos.node(d);
    if (n.type.name !== nodeName) continue;
    const elemPos = $pos.before(d);
    const firstCaret = TextSelection.near(state.doc.resolve(elemPos + 1), 1);
    const lastCaret = TextSelection.near(state.doc.resolve(elemPos + n.nodeSize - 1), -1);
    const atEdge = goingBack ? sel.from === firstCaret.from : sel.from === lastCaret.from;
    return atEdge ? { pos: elemPos, node: n } : null;
  }
  return null;
}

/** Cerca l'elemento atomico da cancellare: giunzione, bordo del blocco o interno. */
function atomicElementAt(
  state: EditorState,
  sel: Selection,
  nodeName: string,
  goingBack: boolean,
): AtomicElement | null {
  return (
    atomicSeamNeighbour(state, sel, goingBack, nodeName) ??
    atomicBlockEdgeNeighbour(state, sel, goingBack, nodeName) ??
    atomicInsideEdge(state, sel, goingBack, nodeName)
  );
}

/** Cancella l'elemento atomico in una transazione e mette a fuoco la vista. */
function deleteAtomicElement(view: EditorView, atomic: AtomicElement): void {
  const size = atomic.node.nodeSize;
  let tr = view.state.tr.delete(atomic.pos, atomic.pos + size);
  if (tr.doc.childCount === 0) {
    const paragraph = view.state.schema.nodes.paragraph;
    if (paragraph) tr = tr.insert(0, paragraph.create());
  }
  view.dispatch(tr);
  view.focus();
}

/** Un tasto stampabile su un elemento selezionato entra nel contenuto invece di sostituirlo. */
function enterSelectedElement(view: EditorView, event: KeyboardEvent, sel: NodeSelection): void {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key;
  if (key.length !== 1) return;
  const $inside = view.state.doc.resolve(sel.from + 1);
  const caret = TextSelection.near($inside, 1);
  if (caret.from >= sel.to) return;
  view.dispatch(view.state.tr.setSelection(caret));
}

/**
 * The keyboard guard shared by the content-bearing elements (figure, box):
 *  - a printable key over a surface-selected element ENTERS its content instead
 *    of replacing the whole element (the "typing deletes it" bug);
 *  - Backspace/Delete at the seams, or at the first/last position inside,
 *    removes the element ATOMICALLY (frame + content, one transaction).
 */
export function createAtomicElementGuardPlugin(nodeName: string): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        keydown: (view, event) => {
          const sel = view.state.selection;

          if ((event.key === "Backspace" || event.key === "Delete") && sel.empty) {
            const goingBack = event.key === "Backspace";
            const atomic = atomicElementAt(view.state, sel, nodeName, goingBack);

            if (atomic) {
              deleteAtomicElement(view, atomic);
              event.preventDefault();
              return true;
            }
            return false;
          }

          // Printable keys over a surface-selected element: enter, don't replace.
          if (!(sel instanceof NodeSelection) || sel.node.type.name !== nodeName) return false;
          enterSelectedElement(view, event, sel);
          return false;
        },
      },
    },
  });
}

/** Select the top-level element at `pos`; the optional name guards the type. */
export function selectNodeAt(view: EditorView, pos: number, nodeName?: string): void {
  const node = view.state.doc.nodeAt(pos);
  if (!node || (nodeName && node.type.name !== nodeName)) return;
  try {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
    view.focus();
  } catch {
    /* node types that refuse node-selection keep the caret where it is */
  }
}
