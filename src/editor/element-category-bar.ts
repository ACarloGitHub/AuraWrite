// ============================================================================
// Element category bar — one engine for every element type.
//
// The secondary bar shows only the categories of the current selection; the
// real controls move into the floating panel above the object. The categories
// and their control ids come from `element-category-table.ts`. Adding a bar
// later is one descriptor, not a copy of this module.
//
// The real control nodes are moved, never copied. The bar overflow is paused
// while they are out of the bar, otherwise its "home" placeholders would pull
// them back.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { isInTable } from "prosemirror-tables";
import type { BarOverflow } from "./bar-overflow";
import { getSelectedElement } from "./element-commands";
import { ELEMENT_KINDS, elementTypeOf } from "./element-types";
import { isParagraphMode, textBlockAt } from "./paragraph-mode";
import {
  ELEMENT_DELETE_ID,
  controlIdsOfSurface,
  surfaceForSection,
  type ElementCategorySurface,
} from "./element-category-table";
import { setPressed } from "../ui/pressed";

const STRIP_ID = "element-categories";
const PANEL_ID = "element-options";
const BAR_ID = "image-toolbar";
const BAR_CLASS = "element-bar--categories";

interface Home {
  parent: Node;
  anchor: Node | null;
}

let overflow: BarOverflow | null = null;
let currentView: EditorView | null = null;
/** The id of the surface currently expanded, or null when the old bar is in use. */
let mode: string | null = null;
/** The open category id, or null when the panel is closed. */
let active: string | null = null;
let moved = new Map<HTMLElement, Home>();
let followFrame = 0;
let listenersBound = false;

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** The node that really moves: the field label when the id is on its input. */
function movableFor(id: string): HTMLElement | null {
  const node = document.getElementById(id);
  if (!node) return null;
  return node.closest<HTMLElement>(".image-toolbar__field") ?? (node as HTMLElement);
}

/** The surface for the current selection, or null when it has no descriptor yet. */
function activeSurface(view: EditorView): ElementCategorySurface | null {
  const info = getSelectedElement(view, ELEMENT_KINDS);
  if (info) return surfaceForSection(elementTypeOf(info.node)?.toolbarSection);
  if (isInTable(view.state)) return surfaceForSection("table");
  if (isParagraphMode() && textBlockAt(view)) return surfaceForSection("paragraph");
  return null;
}

/** The table element that contains the caret, for the panel anchor. */
function tableAnchor(view: EditorView): HTMLElement | null {
  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name !== "table") continue;
    const node = view.nodeDOM($from.before(depth));
    return node instanceof HTMLElement ? node : null;
  }
  return null;
}

/** The element that anchors the panel: the selected object or the table. */
function anchorFor(view: EditorView, surface: ElementCategorySurface): HTMLElement | null {
  if (surface.id === "table") return tableAnchor(view);
  const info = getSelectedElement(view, ELEMENT_KINDS);
  if (!info) return null;
  const node = view.nodeDOM(info.pos);
  return node instanceof HTMLElement ? node : null;
}

/** Bind the panel and the follow loop once. Category buttons are built later. */
export function setupElementCategoryBar(view: EditorView, barOverflow: BarOverflow | null): void {
  currentView = view;
  overflow = barOverflow;
  if (listenersBound) return;
  listenersBound = true;

  const panel = el(PANEL_ID);
  panel?.addEventListener("mousedown", (event) => {
    const tag = (event.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT") return;
    event.preventDefault();
  });
  panel?.addEventListener("keydown", (event) => {
    const tag = (event.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT") event.stopPropagation();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && active) closePanel();
  });
}

/** Called from `syncSecondaryToolbar` after the element section is known. */
export function syncElementCategoryBar(view: EditorView): void {
  currentView = view;
  const surface = activeSurface(view);
  if (!surface) {
    if (mode) leaveSurface();
    else closePanel();
    return;
  }
  if (mode !== surface.id) {
    leaveSurface();
    enterSurface(surface);
  }
  if (active) positionPanel();
}

function enterSurface(surface: ElementCategorySurface): void {
  if (mode) leaveSurface();

  const deleteId = surface.deleteId === null ? null : surface.deleteId ?? ELEMENT_DELETE_ID;
  const controls = [...controlIdsOfSurface(surface), ...(deleteId ? [deleteId] : [])];
  const moving = new Set<HTMLElement>();
  for (const id of controls) {
    const node = movableFor(id);
    if (node) moving.add(node);
  }

  moved = new Map();
  for (const node of moving) {
    const parent = node.parentNode;
    if (!parent) continue;
    let anchor = node.nextSibling;
    while (anchor && moving.has(anchor as HTMLElement)) anchor = anchor.nextSibling;
    moved.set(node, { parent, anchor });
  }

  overflow?.pause();
  el(BAR_ID)?.classList.add(BAR_CLASS);

  const strip = el(STRIP_ID);
  const panel = el(PANEL_ID);
  if (!strip || !panel) return;
  strip.replaceChildren();
  panel.replaceChildren();
  panel.hidden = true;

  for (const category of surface.categories) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "image-toolbar__btn";
    button.dataset.category = category.id;
    button.setAttribute("aria-pressed", "false");
    button.title = category.label;
    button.innerHTML =
      `<svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true">${category.sign}</svg>` +
      `<span class="toolbar__btn-text">${category.label}</span>`;
    button.addEventListener("click", () => toggleCategory(category.id));
    strip.appendChild(button);

    const group = document.createElement("div");
    group.className = "element-options__group";
    group.dataset.category = category.id;
    panel.appendChild(group);
  }

  if (deleteId) {
    const deleteSlot = document.createElement("span");
    deleteSlot.dataset.categoryDelete = "";
    strip.appendChild(deleteSlot);
    const deleteNode = el(deleteId);
    if (deleteNode) deleteSlot.appendChild(deleteNode);
  }

  for (const category of surface.categories) {
    const group = panel.querySelector<HTMLElement>(`[data-category="${category.id}"]`);
    if (!group) continue;
    for (const id of category.controls) {
      const node = movableFor(id);
      if (node) group.appendChild(node);
    }
  }

  strip.hidden = false;
  mode = surface.id;
  active = null;
}

function leaveSurface(): void {
  if (!mode) return;
  closePanel();

  for (const [node, home] of moved) {
    if (!home.parent.isConnected) continue;
    const anchor = home.anchor && home.anchor.parentNode === home.parent ? home.anchor : null;
    home.parent.insertBefore(node, anchor);
  }
  moved.clear();

  el(BAR_ID)?.classList.remove(BAR_CLASS);
  const strip = el(STRIP_ID);
  if (strip) {
    strip.hidden = true;
    strip.replaceChildren();
  }
  const panel = el(PANEL_ID);
  if (panel) {
    panel.hidden = true;
    panel.replaceChildren();
  }
  mode = null;
  overflow?.resume();
}

function toggleCategory(category: string): void {
  if (!mode) return;
  if (active === category) {
    closePanel();
    return;
  }
  active = category;
  const strip = el(STRIP_ID);
  for (const button of strip?.querySelectorAll<HTMLButtonElement>("[data-category]") ?? []) {
    setPressed(button, button.dataset.category === category);
  }
  const panel = el(PANEL_ID);
  for (const group of panel?.querySelectorAll<HTMLElement>("[data-category]") ?? []) {
    group.classList.toggle("is-active", group.dataset.category === category);
  }
  if (panel) panel.hidden = false;
  positionPanel();
  startFollowing();
}

function closePanel(): void {
  active = null;
  if (followFrame) {
    cancelAnimationFrame(followFrame);
    followFrame = 0;
  }
  const strip = el(STRIP_ID);
  for (const button of strip?.querySelectorAll<HTMLButtonElement>("[data-category]") ?? []) {
    setPressed(button, false);
  }
  const panel = el(PANEL_ID);
  for (const group of panel?.querySelectorAll<HTMLElement>("[data-category]") ?? []) {
    group.classList.remove("is-active");
  }
  if (panel) panel.hidden = true;
}

/**
 * Follow the image while the panel is open. A `scroll` listener was not enough:
 * the editor scrolls inside its own box and the panel could stay at its old
 * place for a while, drifting away from the image and sliding over the bars.
 * One rectangle read per frame is cheap and makes the flip immediate.
 */
function startFollowing(): void {
  if (followFrame) return;
  const tick = (): void => {
    followFrame = 0;
    if (!active) return;
    positionPanel();
    followFrame = requestAnimationFrame(tick);
  };
  followFrame = requestAnimationFrame(tick);
}

function positionPanel(): void {
  const panel = el(PANEL_ID);
  if (!panel || !active || !currentView) return;
  // The category strip is a secondary row: when the row stack hides it, the
  // floating panel has no anchor the writer can see. Close it with the row.
  if (!el(BAR_ID)?.classList.contains("image-toolbar--visible")) {
    closePanel();
    return;
  }

  const surface = activeSurface(currentView);
  if (!surface || surface.id !== mode) {
    closePanel();
    return;
  }
  const editor = document.getElementById("editor");
  const host = editor?.getBoundingClientRect();
  const margin = 8;
  // Stay inside the writing area, not the whole window: the panel above the
  // object must never cover the title bar, the menu or the toolbars.
  const leftLimit = (host?.left ?? 0) + margin;
  const rightLimit = (host?.right ?? window.innerWidth) - margin;
  const topLimit = (host?.top ?? 0) + margin;
  const bottomLimit = (host?.bottom ?? window.innerHeight) - margin;

  if (surface.panel === "under-bar") {
    const bar = el(BAR_ID)?.getBoundingClientRect();
    if (!bar) {
      closePanel();
      return;
    }
    const wasHidden = panel.hidden;
    if (wasHidden) {
      panel.style.visibility = "hidden";
      panel.hidden = false;
    }
    if (host) {
      const nextMax = `${Math.max(80, Math.round(host.height - margin * 2))}px`;
      if (panel.style.maxHeight !== nextMax) panel.style.maxHeight = nextMax;
    }
    const box = panel.getBoundingClientRect();
    const center = (host?.left ?? 0) + (host?.width ?? window.innerWidth) / 2;
    let left = center - box.width / 2;
    left = Math.max(leftLimit, Math.min(left, rightLimit - box.width));
    // topLimit is the editor's own top edge: it used to clamp the panel every
    // time, so changing the additive gap never moved it. For the under-bar panel
    // use half of the current bar-to-editor space and never go above the bar.
    const gap = Math.max(0, topLimit - bar.bottom) / 2;
    let top = bar.bottom + gap;
    top = Math.max(bar.bottom, Math.min(top, bottomLimit - box.height));

    const nextLeft = `${Math.round(left)}px`;
    const nextTop = `${Math.round(top)}px`;
    if (panel.style.left !== nextLeft) panel.style.left = nextLeft;
    if (panel.style.top !== nextTop) panel.style.top = nextTop;
    if (wasHidden) panel.style.visibility = "";
    return;
  }

  const node = anchorFor(currentView, surface);
  if (!node) {
    closePanel();
    return;
  }

  const anchor = node.getBoundingClientRect();
  if (anchor.bottom < topLimit || anchor.top > bottomLimit) {
    panel.hidden = true;
    return;
  }

  const wasHidden = panel.hidden;
  if (wasHidden) {
    panel.style.visibility = "hidden";
    panel.hidden = false;
  }
  if (host) {
    const nextMax = `${Math.max(80, Math.round(host.height - margin * 2))}px`;
    if (panel.style.maxHeight !== nextMax) panel.style.maxHeight = nextMax;
  }
  const box = panel.getBoundingClientRect();

  let left = anchor.left + anchor.width / 2 - box.width / 2;
  left = Math.max(leftLimit, Math.min(left, rightLimit - box.width));
  let top = anchor.top - box.height - margin;
  if (top < topLimit) top = anchor.bottom + margin;
  top = Math.max(topLimit, Math.min(top, bottomLimit - box.height));

  const nextLeft = `${Math.round(left)}px`;
  const nextTop = `${Math.round(top)}px`;
  if (panel.style.left !== nextLeft) panel.style.left = nextLeft;
  if (panel.style.top !== nextTop) panel.style.top = nextTop;
  if (wasHidden) panel.style.visibility = "";
}
