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
import type { Node as PMNode } from "prosemirror-model";
import { getSelectedElement, removeSelectedElement, setNodeAttrs } from "./element-commands";
import { ELEMENT_KINDS, elementTypeOf } from "./element-types";
import { CONDITION_LABEL, isWrapping, nextCondition, textConditionOf, type TextCondition } from "./element-condition";
import { nextWrapState, surfaceForSection, toggleOverlap } from "./element-category-table";
import { isBehindText, layerLevelOf } from "./free-layout";
import { setPressed } from "../ui/pressed";
import { setupFreePositionFields, syncFreePositionFields } from "./free-position-fields";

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

/** An angle folded into [0, 360). */
function normalizeAngle(value: number): number {
  return ((value % 360) + 360) % 360;
}

/** The Free button: one fixed word, pressed when the element is out of the flow. */
function syncFreeButton(isFree: boolean): void {
  const freeBtn = el<HTMLButtonElement>("elem-free");
  if (!freeBtn) return;
  // One fixed word, pressed when the element is out of the flow (Carlo, 02-12): a
  // toggle shows what it activates, and a label that changes width moves its
  // neighbours on every click.
  freeBtn.textContent = "Free";
  freeBtn.title = isFree
    ? "Put this element back between the paragraphs"
    : "Take this element out of the text flow";
  setPressed(freeBtn, isFree);
}

/** The three alignment buttons: pressed only in flow, with "center" as the default. */
function syncAlignButtons(isFree: boolean, categoryManaged: boolean, align: unknown): void {
  const alignButtons: Record<string, HTMLElement | null> = {
    left: el("elem-align-left"),
    center: el("elem-align-center"),
    right: el("elem-align-right"),
  };
  for (const [value, btn] of Object.entries(alignButtons)) {
    setPressed(btn, !isFree && String(align ?? "center") === value);
  }
  // Images keep the three alignment buttons as the non-free choice; the other
  // elements keep the old behaviour (in Free the mouse decides the horizontal).
  for (const btn of Object.values(alignButtons)) {
    if (btn) btn.hidden = !categoryManaged && isFree;
  }
}

/** The text-condition button: icon, label, title, pressed state and visibility. */
function syncConditionButton(condition: TextCondition, categoryManaged: boolean, isFree: boolean): void {
  const conditionBtn = el<HTMLButtonElement>("elem-condition");
  if (!conditionBtn) return;
  // Images split the old three-state cycle into Wrapped and Overlap. The
  // other elements keep the cycle unchanged.
  const shownCondition = categoryManaged && condition === "overlap" ? "wrapped" : condition;
  for (const span of conditionBtn.querySelectorAll<HTMLElement>("[data-wrap-state]")) {
    span.hidden = span.dataset.wrapState !== shownCondition;
  }
  const conditionLabel = conditionBtn.querySelector<HTMLElement>(".toolbar__btn-text");
  if (conditionLabel) {
    conditionLabel.textContent = categoryManaged
      ? condition === "unwrapped"
        ? "Unwrapped"
        : "Wrapped"
      : "Wrapped";
  }
  conditionBtn.title = `Text around this element: ${CONDITION_LABEL[condition]}`;
  setPressed(conditionBtn, categoryManaged ? condition === "wrapped" : isWrapping(condition));
  conditionBtn.hidden = categoryManaged && isFree;
}

/** Overlap and the two depth buttons: shown for a category-managed element only. */
function syncOverlapButtons(
  node: PMNode,
  condition: TextCondition,
  categoryManaged: boolean,
  isFree: boolean,
): void {
  const overlapBtn = el<HTMLButtonElement>("elem-overlap");
  if (overlapBtn) {
    overlapBtn.hidden = !categoryManaged || isFree;
    setPressed(overlapBtn, categoryManaged && condition === "overlap");
  }

  const depthFront = el<HTMLButtonElement>("elem-depth-front");
  const depthBehind = el<HTMLButtonElement>("elem-depth-behind");
  const showDepth = categoryManaged && !isFree && condition === "overlap";
  if (depthFront) depthFront.hidden = !showDepth;
  if (depthBehind) depthBehind.hidden = !showDepth;
  if (showDepth) {
    const behind = isBehindText(layerLevelOf(node));
    setPressed(depthFront, !behind);
    setPressed(depthBehind, behind);
  }
}

/** Rotation, opacity and the two mirror controls, from the element's attributes. */
function syncElementFields(node: PMNode, attrs: Record<string, unknown>): void {
  const rotation = el<HTMLInputElement>("elem-rotation");
  if (rotation) rotation.value = String(Number(attrs.rotation) || 0);
  const opacity = el<HTMLInputElement>("elem-opacity");
  if (opacity) opacity.value = String(attrs.opacity ?? 100);
  setPressed(el("elem-flip-h"), !!attrs.flipH);

  // A command that cannot change anything is not shown: a line and an arrow are
  // symmetric about their own axis, so mirroring them vertically does nothing.
  const flipV = el("elem-flip-v");
  if (flipV) {
    flipV.hidden = elementTypeOf(node)?.capabilities.flipVertical === false;
    setPressed(flipV, !!attrs.flipV);
  }
}

/** Bring the selected element into the flow and set its alignment. */
function alignSelected(view: EditorView, value: "left" | "center" | "right"): void {
  const target = selected(view);
  if (!target) return;
  const categoryManaged = !!surfaceForSection(elementTypeOf(target.node)?.toolbarSection);
  // For the bars with categories the alignment buttons are the non-free
  // choice: pressing one brings the element back into the text flow and
  // aligns it. Shape and bubble still have no surface and keep the old rule.
  patch(view, categoryManaged ? { align: value, free: null } : { align: value });
}

/** Step the selected element's text condition to its next state. */
function cycleWrap(view: EditorView): void {
  const target = selected(view);
  if (!target) return;
  const condition = textConditionOf(target.node);
  const categoryManaged = !!surfaceForSection(elementTypeOf(target.node)?.toolbarSection);
  patch(view, { wrap: categoryManaged ? nextWrapState(condition) : nextCondition(condition) });
}

/** Turn the selected element by a quarter (or any delta), from its current rotation. */
function rotateSelectedBy(view: EditorView, delta: number): void {
  const target = selected(view);
  if (!target) return;
  const current = Number(target.node.attrs.rotation) || 0;
  patch(view, { rotation: normalizeAngle(current + delta) });
}

/** Mirror the selected element along one axis. */
function toggleFlip(view: EditorView, attr: "flipH" | "flipV"): void {
  const target = selected(view);
  if (!target) return;
  patch(view, { [attr]: !target.node.attrs[attr] });
}

/** Bind the common controls once, at startup. */
export function setupElementBar(view: EditorView): void {
  el("elem-free")?.addEventListener("click", () => {
    void import("./free-commands").then((m) => {
      m.toggleElementFree(view);
    });
  });

  el("elem-align-left")?.addEventListener("click", () => alignSelected(view, "left"));
  el("elem-align-center")?.addEventListener("click", () => alignSelected(view, "center"));
  el("elem-align-right")?.addEventListener("click", () => alignSelected(view, "right"));

  el("elem-condition")?.addEventListener("click", () => cycleWrap(view));

  // The overlap choice is separate for images: one button for the condition and
  // two small buttons for the depth. `free-commands.ts` is the only writer of
  // `zLevel`, so the two commands go through it.
  el("elem-overlap")?.addEventListener("click", () => {
    const target = selected(view);
    if (!target) return;
    const condition = textConditionOf(target.node);
    void import("./free-commands").then((m) => {
      m.setElementOverlap(view, toggleOverlap(condition));
    });
  });
  el("elem-depth-front")?.addEventListener("click", () => {
    void import("./free-commands").then((m) => {
      m.setElementDepth(view, false);
    });
  });
  el("elem-depth-behind")?.addEventListener("click", () => {
    void import("./free-commands").then((m) => {
      m.setElementDepth(view, true);
    });
  });

  const rotation = el<HTMLInputElement>("elem-rotation");
  rotation?.addEventListener("change", () => {
    const value = parseInt(rotation.value, 10);
    if (isNaN(value)) return;
    patch(view, { rotation: normalizeAngle(value) });
  });
  el("elem-rotate-left")?.addEventListener("click", () => rotateSelectedBy(view, -90));
  el("elem-rotate-right")?.addEventListener("click", () => rotateSelectedBy(view, 90));

  el("elem-flip-h")?.addEventListener("click", () => toggleFlip(view, "flipH"));
  el("elem-flip-v")?.addEventListener("click", () => toggleFlip(view, "flipV"));

  const opacity = el<HTMLInputElement>("elem-opacity");
  opacity?.addEventListener("change", () => {
    const value = parseInt(opacity.value, 10);
    if (isNaN(value)) return;
    patch(view, { opacity: Math.max(0, Math.min(100, value)) });
  });

  el("elem-delete")?.addEventListener("click", () => {
    removeSelectedElement(view, ELEMENT_KINDS);
  });

  // The X/Y pairs of every element: one binding for the image, the figure, the
  // box, the shape and the balloon (free-position-fields.ts).
  setupFreePositionFields(view);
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
  // Le coppie X/Y si spengono anche quando non c'è nessun elemento selezionato,
  // quindi si sincronizzano prima dell'uscita.
  syncFreePositionFields(view);
  if (!target) return;

  const attrs = target.node.attrs as Record<string, unknown>;
  const isFree = !!attrs.free;
  const type = elementTypeOf(target.node);
  const categoryManaged = !!surfaceForSection(type?.toolbarSection);

  syncFreeButton(isFree);
  syncAlignButtons(isFree, categoryManaged, attrs.align);

  const condition = textConditionOf(target.node);
  syncConditionButton(condition, categoryManaged, isFree);
  syncOverlapButtons(target.node, condition, categoryManaged, isFree);
  syncElementFields(target.node, attrs);
}
