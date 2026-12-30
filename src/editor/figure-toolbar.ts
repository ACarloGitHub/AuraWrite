// ============================================================================
// Figure toolbar — Phase 1 (G3) wiring for the caption section of the image
// toolbar. The caption is now a real editable block inside the figure; there
// is no legacy caption field anymore. Loaded dynamically from toolbar.ts.
//
// Visibility rules (syncFigureControls, called on every transaction):
//   - figure selected (node or caret in caption) → the caption controls are
//     visible (position, background, Above/Below whitespace) and the caption
//     button is pressed;
//   - plain image selected → the controls are visible with the image's
//     remembered settings, and the caption button is unpressed;
//   - otherwise both hidden.
//
// The caption button is a show/hide switch (Carlo, 04-12), like the shadow:
// pressed means the caption is shown. Hiding keeps the text and the settings on
// the image, so showing it again restores them.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { NodeSelection } from "prosemirror-state";
import {
  getSelectedFigure,
  setFigureAttrs,
  addCaptionToImage,
  removeFigureCaption,
} from "./figure-commands";
import { setPressed } from "../ui/pressed";

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function parseIntOrNaN(v: string): number {
  return parseInt(v, 10);
}

/**
 * Apply a caption setting. When the caption is hidden (a bare image with its
 * settings in memory), the first change shows the caption and then applies the
 * setting: the panel never asks for a second click.
 */
function patchFigure(view: EditorView, patch: Record<string, unknown>): void {
  if (!getSelectedFigure(view) && !addCaptionToImage(view, false)) return;
  void setFigureAttrs(view, patch);
}

function bindLayoutField(view: EditorView): void {
  const layout = el<HTMLSelectElement>("fig-caption-layout");
  layout?.addEventListener("change", () => {
    patchFigure(view, { captionLayout: layout.value });
  });
}

function bindGapField(view: EditorView): void {
  const gap = el<HTMLInputElement>("fig-caption-gap");
  gap?.addEventListener("change", () => {
    const v = parseIntOrNaN(gap.value);
    patchFigure(view, { captionGap: isNaN(v) || v < 0 ? 0 : Math.min(120, v) });
  });
}

function bindAddCaptionButton(view: EditorView): void {
  const addCaption = el("img-add-caption");
  addCaption?.addEventListener("click", () => {
    // One control, one state: pressed means the caption is there.
    if (getSelectedFigure(view)) removeFigureCaption(view);
    else addCaptionToImage(view);
  });
}

function bindCaptionBgField(view: EditorView): void {
  const captionBg = el<HTMLInputElement>("img-caption-bg");
  captionBg?.addEventListener("input", () => {
    if (captionBg.value) patchFigure(view, { captionBg: captionBg.value });
  });
}

function bindCaptionBgClearButton(view: EditorView): void {
  const captionBgClear = el("img-caption-bg-clear");
  captionBgClear?.addEventListener("click", () => {
    patchFigure(view, { captionBg: "" });
  });
}

/** Bind the caption section controls once. */
export function setupFigureToolbar(view: EditorView): void {
  const padTop = el<HTMLInputElement>("img-caption-pad-top");
  const padBottom = el<HTMLInputElement>("img-caption-pad-bottom");

  bindLayoutField(view);

  bindGapField(view);

  bindAddCaptionButton(view);

  bindCaptionBgField(view);
  bindCaptionBgClearButton(view);

  padTop?.addEventListener("change", () => {
    const v = parseIntOrNaN(padTop.value);
    patchFigure(view, { captionPadTop: isNaN(v) || v < 0 ? 0 : v });
  });
  padBottom?.addEventListener("change", () => {
    const v = parseIntOrNaN(padBottom.value);
    patchFigure(view, { captionPadBottom: isNaN(v) || v < 0 ? 0 : v });
  });
}

/** Show/hide and refresh the caption controls for the current selection. */
export function syncFigureControls(view: EditorView): void {
  const section = el("figure-section");
  const addCaption = el("img-add-caption");
  if (!section || !addCaption) return;

  const figure = getSelectedFigure(view);
  const selection = view.state.selection;
  const isImage =
    selection instanceof NodeSelection && selection.node.type.name === "image";
  addCaption.hidden = !(figure || isImage);
  setPressed(addCaption, Boolean(figure));
  addCaption.title = figure ? "Hide the caption" : "Show the caption";

  const attrs = figure
    ? figure.node.attrs
    : isImage
      ? (selection as NodeSelection).node.attrs
      : null;

  if (!attrs) {
    section.hidden = true;
    return;
  }

  // The fields live in the category panel; they follow the figure when it is
  // visible, and the image's remembered settings when it is hidden.
  section.hidden = !figure;

  const layout = el<HTMLSelectElement>("fig-caption-layout");
  if (layout) layout.value = String(attrs.captionLayout ?? "below");

  const gap = el<HTMLInputElement>("fig-caption-gap");
  if (gap) gap.value = String(Number(attrs.captionGap ?? 0));

  const bg = el<HTMLInputElement>("img-caption-bg");
  if (bg) bg.value = String(attrs.captionBg ?? "") || "#ffffff";

  const padTop = el<HTMLInputElement>("img-caption-pad-top");
  if (padTop) padTop.value = String(attrs.captionPadTop ?? "");

  const padBottom = el<HTMLInputElement>("img-caption-pad-bottom");
  if (padBottom) padBottom.value = String(attrs.captionPadBottom ?? "");
}
