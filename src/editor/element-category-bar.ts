// ============================================================================
// Element category bar — one engine, many distinct toolbars.
//
// The engine is shared: it builds the category strip, moves the real controls
// into the floating panel and positions that panel. What is NOT shared is the
// bar: the object bar and the paragraph bar are two instances with their own
// identity, state and visibility. Paragraph is not a section of the object bar.
//
// Adding a bar later is one descriptor plus one instance. Adding a surface is
// still one entry in `element-category-table.ts`.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { isInTable } from "prosemirror-tables";
import type { BarOverflow } from "./bar-overflow";
import { getSelectedElement } from "./element-commands";
import { ELEMENT_KINDS, elementTypeOf } from "./element-types";
import { isParagraphMode } from "./paragraph-mode";
import {
  ELEMENT_DELETE_ID,
  controlIdsOfSurface,
  surfaceForSection,
  type CategorySpec,
  type ElementCategorySurface,
} from "./element-category-table";
import { setPressed } from "../ui/pressed";

interface Home {
  parent: Node;
  anchor: Node | null;
}

interface CategoryBarConfig {
  /** The row that carries the categories. */
  barId: string;
  /** The strip of category signs inside that row. */
  stripId: string;
  /** The floating panel where the real controls are moved. */
  panelId: string;
  /** The class that means "this bar is in category mode". */
  barClass: string;
  /** The class that shows the row, for rows that are not hidden with `.hidden`. */
  visibleClass: string | null;
  /** The surface this bar answers to, or null when the bar has nothing to show. */
  surfaceFor: (view: EditorView) => ElementCategorySurface | null;
}

interface CategoryBar {
  setup(view: EditorView, overflow: BarOverflow | null): void;
  sync(view: EditorView): void;
}

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** The node that really moves: the field label when the id is on its input. */
function movableFor(id: string): HTMLElement | null {
  const node = document.getElementById(id);
  if (!node) return null;
  return node.closest<HTMLElement>(".image-toolbar__field") ?? (node as HTMLElement);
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

function createCategoryButton(
  category: CategorySpec,
  onToggle: (id: string) => void
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.cmd = "element-category";
  button.dataset.cmdKey = category.id;
  button.className = "image-toolbar__btn";
  button.dataset.category = category.id;
  setPressed(button, false);
  button.title = category.label;
  button.innerHTML =
    `<svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true">${category.sign}</svg>` +
    `<span class="toolbar__btn-text">${category.label}</span>`;
  button.addEventListener("click", () => onToggle(category.id));
  return button;
}

function captureHomes(nodes: Set<HTMLElement>): Map<HTMLElement, Home> {
  const homes = new Map<HTMLElement, Home>();
  for (const node of nodes) {
    const parent = node.parentNode;
    if (!parent) continue;
    let anchor = node.nextSibling;
    while (anchor && nodes.has(anchor as HTMLElement)) anchor = anchor.nextSibling;
    homes.set(node, { parent, anchor });
  }
  return homes;
}

function restoreHomes(moved: Map<HTMLElement, Home>): void {
  for (const [node, home] of moved) {
    if (!home.parent.isConnected) continue;
    const anchor = home.anchor && home.anchor.parentNode === home.parent ? home.anchor : null;
    home.parent.insertBefore(node, anchor);
  }
  moved.clear();
}

function fillCategoryGroups(panel: HTMLElement, surface: ElementCategorySurface): void {
  for (const category of surface.categories) {
    const group = panel.querySelector<HTMLElement>(`[data-category="${category.id}"]`);
    if (!group) continue;
    for (const id of category.controls) {
      const node = movableFor(id);
      if (node) group.appendChild(node);
    }
  }
}

function bindPanelGuards(panel: HTMLElement | null): void {
  panel?.addEventListener("mousedown", (event) => {
    const tag = (event.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT") return;
    event.preventDefault();
  });
  panel?.addEventListener("keydown", (event) => {
    const tag = (event.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT") event.stopPropagation();
  });
}

function markCategoryButtons(strip: HTMLElement | null, activeCategory: string | null): void {
  for (const button of strip?.querySelectorAll<HTMLButtonElement>("[data-category]") ?? []) {
    setPressed(button, button.dataset.category === activeCategory);
  }
}

function markCategoryGroups(panel: HTMLElement | null, activeCategory: string | null): void {
  for (const group of panel?.querySelectorAll<HTMLElement>("[data-category]") ?? []) {
    group.classList.toggle("is-active", group.dataset.category === activeCategory);
  }
}

function resetSurfaceDom(config: CategoryBarConfig): void {
  el(config.barId)?.classList.remove(config.barClass);
  const strip = el(config.stripId);
  if (strip) {
    strip.hidden = true;
    strip.replaceChildren();
  }
  const panel = el(config.panelId);
  if (panel) {
    panel.hidden = true;
    panel.replaceChildren();
  }
}

/** One open category panel in the whole interface: opening another closes the first. */
let activePanel: (() => void) | null = null;

function createCategoryBar(config: CategoryBarConfig): CategoryBar {
  let overflow: BarOverflow | null = null;
  let currentView: EditorView | null = null;
  /** The id of the surface currently expanded, or null when the bar has none. */
  let mode: string | null = null;
  /** The open category id, or null when the panel is closed. */
  let active: string | null = null;
  let moved = new Map<HTMLElement, Home>();
  let followFrame = 0;
  let listenersBound = false;

  function barElement(): HTMLElement | null {
    return el(config.barId);
  }

  function barShown(): boolean {
    const bar = barElement();
    if (!bar) return false;
    if (bar.classList.contains("hidden")) return false;
    if (config.visibleClass && !bar.classList.contains(config.visibleClass)) return false;
    return true;
  }

  /** Bind the panel and the follow loop once per bar. */
  function setup(view: EditorView, barOverflow: BarOverflow | null): void {
    currentView = view;
    overflow = barOverflow;
    if (listenersBound) return;
    listenersBound = true;

    bindPanelGuards(el(config.panelId));

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && active && activePanel === closePanel) closePanel();
    });
  }

  /** Called from `syncSecondaryToolbar` after the row visibility is written. */
  function sync(view: EditorView): void {
    currentView = view;

    // A bar that is not on screen has no panel and no moved controls: put them
    // back home, or hiding the row would leave its panel floating over the text.
    if (!barShown()) {
      if (mode) leaveSurface();
      else closePanel();
      return;
    }

    const surface = config.surfaceFor(view);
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

    moved = captureHomes(moving);

    overflow?.pause();
    el(config.barId)?.classList.add(config.barClass);

    const strip = el(config.stripId);
    const panel = el(config.panelId);
    if (!strip || !panel) return;
    strip.replaceChildren();
    panel.replaceChildren();
    panel.hidden = true;

    for (const category of surface.categories) {
      const button = createCategoryButton(category, toggleCategory);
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

    fillCategoryGroups(panel, surface);

    strip.hidden = false;
    mode = surface.id;
    active = null;
  }

  function leaveSurface(): void {
    if (!mode) return;
    closePanel();

    restoreHomes(moved);

    resetSurfaceDom(config);
    mode = null;
    overflow?.resume();
  }

  function toggleCategory(category: string): void {
    if (!mode) return;
    if (active === category) {
      closePanel();
      return;
    }
    if (activePanel && activePanel !== closePanel) activePanel();
    active = category;
    markCategoryButtons(el(config.stripId), category);
    const panel = el(config.panelId);
    markCategoryGroups(panel, category);
    if (panel) panel.hidden = false;
    activePanel = closePanel;
    positionPanel();
    startFollowing();
  }

  function closePanel(): void {
    active = null;
    if (activePanel === closePanel) activePanel = null;
    if (followFrame) {
      cancelAnimationFrame(followFrame);
      followFrame = 0;
    }
    markCategoryButtons(el(config.stripId), null);
    const panel = el(config.panelId);
    markCategoryGroups(panel, null);
    if (panel) panel.hidden = true;
  }

  /**
   * Follow the element while the panel is open. A `scroll` listener was not
   * enough: the editor scrolls inside its own box and the panel could stay at
   * its old place for a while, drifting away from the element.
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
    const panel = el(config.panelId);
    if (!panel || !active || !currentView) return;
    // The category strip is a toolbar row: when the row stack hides it, the
    // floating panel has no anchor the writer can see. Close it with the row.
    if (!barShown()) {
      closePanel();
      return;
    }

    const surface = config.surfaceFor(currentView);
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
      const bar = barElement()?.getBoundingClientRect();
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
      // time, so changing the additive gap never moved it. For the under-bar
      // panel use half of the current bar-to-editor space and never go above the bar.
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

    // Choose the side that really has room. The old fallback always went below
    // the object and then clamped to the bottom of the editor: with a tall
    // object that moved the panel far away from it.
    const needed = box.height + margin;
    const spaceAbove = anchor.top - topLimit;
    const spaceBelow = bottomLimit - anchor.bottom;
    let top: number;
    if (needed <= spaceAbove) {
      top = anchor.top - box.height - margin;
    } else if (needed <= spaceBelow) {
      top = anchor.bottom + margin;
    } else if (spaceAbove >= spaceBelow) {
      top = topLimit;
    } else {
      top = bottomLimit - box.height;
    }
    top = Math.max(topLimit, Math.min(top, bottomLimit - box.height));

    const nextLeft = `${Math.round(left)}px`;
    const nextTop = `${Math.round(top)}px`;
    if (panel.style.left !== nextLeft) panel.style.left = nextLeft;
    if (panel.style.top !== nextTop) panel.style.top = nextTop;
    if (wasHidden) panel.style.visibility = "";
  }

  return { setup, sync };
}

/** The object toolbar: the selected element or the table. Paragraph is not here. */
function elementSurface(view: EditorView): ElementCategorySurface | null {
  const info = getSelectedElement(view, ELEMENT_KINDS);
  if (info) return surfaceForSection(elementTypeOf(info.node)?.toolbarSection);
  if (isInTable(view.state)) return surfaceForSection("table");
  return null;
}

/** The Paragraph toolbar: its own bar, with its own categories and fields. */
function paragraphSurface(): ElementCategorySurface | null {
  return isParagraphMode() ? surfaceForSection("paragraph") : null;
}

const elementBar = createCategoryBar({
  barId: "image-toolbar",
  stripId: "element-categories",
  panelId: "element-options",
  barClass: "element-bar--categories",
  visibleClass: "image-toolbar--visible",
  surfaceFor: elementSurface,
});

const paragraphBar = createCategoryBar({
  barId: "paragraph-toolbar",
  stripId: "paragraph-categories",
  panelId: "paragraph-options",
  barClass: "element-bar--categories",
  visibleClass: null,
  surfaceFor: paragraphSurface,
});

export function setupElementCategoryBar(view: EditorView, barOverflow: BarOverflow | null): void {
  elementBar.setup(view, barOverflow);
}

export function syncElementCategoryBar(view: EditorView): void {
  elementBar.sync(view);
}

export function setupParagraphCategoryBar(view: EditorView): void {
  paragraphBar.setup(view, null);
}

export function syncParagraphCategoryBar(view: EditorView): void {
  paragraphBar.sync(view);
}