// ============================================================================
// Element bar — the commands EVERY element shares, written once.
//
// The secondary bar is one bar with a section per element type (U4). Before
// this module each section carried its own copy of the same eleven controls —
// Free, alignment, the text condition, rotation and its quarter turns, the two
// mirrorings, transparency and delete — in its markup and in its wiring: three
// lists that had to be kept in step by hand, which is exactly the failure the
// element engine exists to prevent.
//
// Now those controls exist once, in `#element-common-controls`, and this module
// is their only wiring and their only sync. Each section keeps the commands that
// are its own (size, style, caption, stroke…) and asks `element-types.ts` which
// section to show.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { getSelectedElement, removeSelectedElement, setNodeAttrs } from "./element-commands";
import { ELEMENT_KINDS, elementTypeOf } from "./element-types";
import { CONDITION_LABEL, isWrapping, nextCondition, textConditionOf } from "./element-condition";
import { setPressed } from "../ui/pressed";

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** The element every command of this bar acts on. */
function selected(view: EditorView) {
  return getSelectedElement(view, ELEMENT_KINDS);
}

/** Patch the selected element's attributes (no-op when nothing is selected). */
function patch(view: EditorView, attrs: Record<string, unknown>): void {
  const target = selected(view);
  if (!target) return;
  setNodeAttrs(view, target.pos, { ...target.node.attrs, ...attrs });
}

/** Bind the common controls once, at startup. */
export function setupElementBar(view: EditorView): void {
  el("elem-free")?.addEventListener("click", () => {
    void import("./free-commands").then((m) => {
      m.toggleElementFree(view);
    });
  });

  el("elem-align-left")?.addEventListener("click", () => patch(view, { align: "left" }));
  el("elem-align-center")?.addEventListener("click", () => patch(view, { align: "center" }));
  el("elem-align-right")?.addEventListener("click", () => patch(view, { align: "right" }));

  el("elem-condition")?.addEventListener("click", () => {
    const target = selected(view);
    if (!target) return;
    patch(view, { wrap: nextCondition(textConditionOf(target.node)) });
  });

  const rotation = el<HTMLInputElement>("elem-rotation");
  rotation?.addEventListener("change", () => {
    const value = parseInt(rotation.value, 10);
    if (isNaN(value)) return;
    patch(view, { rotation: ((value % 360) + 360) % 360 });
  });
  const rotateBy = (delta: number): void => {
    const target = selected(view);
    if (!target) return;
    const current = Number(target.node.attrs.rotation) || 0;
    patch(view, { rotation: ((((current + delta) % 360) + 360) % 360) });
  };
  el("elem-rotate-left")?.addEventListener("click", () => rotateBy(-90));
  el("elem-rotate-right")?.addEventListener("click", () => rotateBy(90));

  el("elem-flip-h")?.addEventListener("click", () => {
    const target = selected(view);
    if (!target) return;
    patch(view, { flipH: !target.node.attrs.flipH });
  });
  el("elem-flip-v")?.addEventListener("click", () => {
    const target = selected(view);
    if (!target) return;
    patch(view, { flipV: !target.node.attrs.flipV });
  });

  const opacity = el<HTMLInputElement>("elem-opacity");
  opacity?.addEventListener("change", () => {
    const value = parseInt(opacity.value, 10);
    if (isNaN(value)) return;
    patch(view, { opacity: Math.max(0, Math.min(100, value)) });
  });

  el("elem-delete")?.addEventListener("click", () => {
    removeSelectedElement(view, ELEMENT_KINDS);
  });
}

/**
 * Show the block when an element is selected and mirror the element's state into
 * it. Called from `syncSecondaryToolbar` on every transaction, including the one
 * that takes the selection away from an element.
 */
export function syncElementBar(view: EditorView): void {
  const block = document.getElementById("element-common-controls");
  if (!block) return;
  const target = selected(view);
  block.hidden = !target;
  if (!target) return;

  const attrs = target.node.attrs as Record<string, unknown>;
  const isFree = !!attrs.free;

  const freeBtn = el<HTMLButtonElement>("elem-free");
  if (freeBtn) {
    // One fixed word, pressed when the element is out of the flow (Carlo, 02-12): a
    // toggle shows what it activates, and a label that changes width moves its
    // neighbours on every click.
    freeBtn.textContent = "Free";
    freeBtn.title = isFree
      ? "Put this element back between the paragraphs"
      : "Take this element out of the text flow";
    setPressed(freeBtn, isFree);
  }

  const alignButtons: Record<string, HTMLElement | null> = {
    left: el("elem-align-left"),
    center: el("elem-align-center"),
    right: el("elem-align-right"),
  };
  for (const [value, btn] of Object.entries(alignButtons)) {
    setPressed(btn, String(attrs.align ?? "center") === value);
  }
  // In Free the horizontal is decided by the mouse: hide Left/Center/Right.
  for (const btn of Object.values(alignButtons)) {
    if (btn) btn.hidden = isFree;
  }
  const alignSeparator = el("elem-align-separator");
  if (alignSeparator) alignSeparator.hidden = isFree;

  const condition = textConditionOf(target.node);
  const conditionBtn = el<HTMLButtonElement>("elem-condition");
  if (conditionBtn) {
    // Three states, three signs: the button shows the state it is in (Carlo,
    // 02-12). The state is also in the title, because a 16px drawing of the text
    // around a block is read before it is understood.
    for (const span of conditionBtn.querySelectorAll<HTMLElement>("[data-wrap-state]")) {
      span.hidden = span.dataset.wrapState !== condition;
    }
    conditionBtn.title = `Text around this element: ${CONDITION_LABEL[condition]}`;
    setPressed(conditionBtn, isWrapping(condition));
  }

  const rotation = el<HTMLInputElement>("elem-rotation");
  if (rotation) rotation.value = String(Number(attrs.rotation) || 0);
  const opacity = el<HTMLInputElement>("elem-opacity");
  if (opacity) opacity.value = String(attrs.opacity ?? 100);
  setPressed(el("elem-flip-h"), !!attrs.flipH);

  // A command that cannot change anything is not shown: a line and an arrow are
  // symmetric about their own axis, so mirroring them vertically does nothing.
  const flipV = el("elem-flip-v");
  if (flipV) {
    flipV.hidden = elementTypeOf(target.node)?.capabilities.flipVertical === false;
    setPressed(flipV, !!attrs.flipV);
  }
}
