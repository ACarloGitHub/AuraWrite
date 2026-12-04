// ============================================================================
// Image category bar — the secondary bar shows categories, the panel shows the
// controls of the chosen category above the selected image.
//
// The real control nodes are moved into the panel and back; no copies. The bar
// overflow is paused while the controls are out of the bar, otherwise its
// "home" placeholders would pull them back.
//
// This is the first validation of the model for images and figures only: the
// boxes, shapes, bubbles and tables keep the old bar unchanged.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import type { BarOverflow } from "./bar-overflow";
import { getSelectedElement } from "./element-commands";
import {
  IMAGE_CATEGORIES,
  IMAGE_CONTROL_IDS,
  IMAGE_DELETE_ID,
  type ImageCategory,
} from "./image-category-table";
import { setPressed } from "../ui/pressed";

const CATEGORY_BUTTON: Record<ImageCategory, string> = {
  wrap: "cat-wrap",
  size: "cat-size",
  rotation: "cat-rotation",
  frame: "cat-frame",
  shadow: "cat-shadow",
  caption: "cat-caption",
  opacity: "cat-opacity",
};

/** The one control that stays before the details wrapper, and the wrapper it opens. */
const TOGGLE_BEFORE_DETAILS: Partial<
  Record<ImageCategory, { toggle: string; details: string }>
> = {
  shadow: { toggle: "img-shadow-toggle", details: "image-shadow-details" },
  caption: { toggle: "img-add-caption", details: "image-caption-details" },
};

interface Home {
  parent: Node;
  anchor: Node | null;
}

let overflow: BarOverflow | null = null;
let currentView: EditorView | null = null;
let mode: "none" | "categories" | "other" = "none";
let active: ImageCategory | null = null;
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

function categoryButton(category: ImageCategory): HTMLButtonElement | null {
  return el<HTMLButtonElement>(CATEGORY_BUTTON[category]);
}

function groupFor(category: ImageCategory): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-image-category="${category}"]`);
}

/** Bind the category buttons and the panel once. */
export function setupImageCategoryBar(view: EditorView, barOverflow: BarOverflow | null): void {
  currentView = view;
  overflow = barOverflow;
  if (listenersBound) return;
  listenersBound = true;

  for (const category of IMAGE_CATEGORIES) {
    categoryButton(category.id)?.addEventListener("click", () => toggleCategory(category.id));
  }

  const panel = el("image-options");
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
export function syncImageCategoryBar(view: EditorView): void {
  currentView = view;
  const info = getSelectedElement(view, ["image", "figure"]);
  if (info) {
    if (mode !== "categories") enterCategories();
    updateDetailVisibility();
    if (active) positionPanel();
    return;
  }
  if (mode === "categories") leaveCategories();
  else closePanel();
}

function updateDetailVisibility(): void {
  // The options are visible as soon as the category opens: the toggle inside
  // the panel is the on/off, not a second gate in front of the fields.
  const shadowDetails = el("image-shadow-details");
  if (shadowDetails) shadowDetails.hidden = false;
  const captionDetails = el("image-caption-details");
  if (captionDetails) captionDetails.hidden = false;
}

function enterCategories(): void {
  if (mode === "categories") return;

  // Record the homes BEFORE moving. The anchor is the first following sibling
  // that is not itself moving, so restoring cannot depend on the order.
  const moving = new Set<HTMLElement>();
  for (const id of [...IMAGE_CONTROL_IDS, IMAGE_DELETE_ID]) {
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
  el("image-toolbar")?.classList.add("image-toolbar--categories");
  const strip = el("image-categories");
  if (strip) strip.hidden = false;

  for (const category of IMAGE_CATEGORIES) {
    const container = groupFor(category.id);
    if (!container) continue;
    const special = TOGGLE_BEFORE_DETAILS[category.id];
    const details = special ? el(special.details) : null;
    for (const id of category.controls) {
      const node = movableFor(id);
      if (!node) continue;
      if (special && details && id === special.toggle) {
        container.insertBefore(node, details);
      } else if (special && details) {
        details.appendChild(node);
      } else {
        container.appendChild(node);
      }
    }
  }

  const deleteNode = el(IMAGE_DELETE_ID);
  const deleteSlot = el("image-category-delete");
  if (deleteNode && deleteSlot) deleteSlot.appendChild(deleteNode);

  mode = "categories";
}

function leaveCategories(): void {
  if (mode !== "categories") return;
  closePanel();

  for (const [node, home] of moved) {
    if (!home.parent.isConnected) continue;
    const anchor = home.anchor && home.anchor.parentNode === home.parent ? home.anchor : null;
    home.parent.insertBefore(node, anchor);
  }
  moved.clear();

  el("image-toolbar")?.classList.remove("image-toolbar--categories");
  const strip = el("image-categories");
  if (strip) strip.hidden = true;
  mode = "other";
  overflow?.resume();
}

function toggleCategory(category: ImageCategory): void {
  if (mode !== "categories") return;
  if (active === category) {
    closePanel();
    return;
  }
  active = category;
  for (const spec of IMAGE_CATEGORIES) {
    groupFor(spec.id)?.classList.toggle("is-active", spec.id === category);
    setPressed(categoryButton(spec.id), spec.id === category);
  }
  const panel = el("image-options");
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
  for (const spec of IMAGE_CATEGORIES) {
    groupFor(spec.id)?.classList.remove("is-active");
    setPressed(categoryButton(spec.id), false);
  }
  const panel = el("image-options");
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
  const panel = el("image-options");
  if (!panel || !active || !currentView) return;
  // The category strip is a secondary row: when the row stack hides it, the
  // floating panel has no anchor the writer can see. Close it with the row.
  if (!el("image-toolbar")?.classList.contains("image-toolbar--visible")) {
    closePanel();
    return;
  }

  const info = getSelectedElement(currentView, ["image", "figure"]);
  if (!info) {
    closePanel();
    return;
  }
  const node = currentView.nodeDOM(info.pos);
  if (!(node instanceof HTMLElement)) return;

  const image = node.getBoundingClientRect();
  const editor = document.getElementById("editor");
  const host = editor?.getBoundingClientRect();
  const margin = 8;
  // Stay inside the writing area, not the whole window: the panel above the
  // image must never cover the title bar, the menu or the toolbars.
  const leftLimit = (host?.left ?? 0) + margin;
  const rightLimit = (host?.right ?? window.innerWidth) - margin;
  const topLimit = (host?.top ?? 0) + margin;
  const bottomLimit = (host?.bottom ?? window.innerHeight) - margin;

  if (image.bottom < topLimit || image.top > bottomLimit) {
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

  let left = image.left + image.width / 2 - box.width / 2;
  left = Math.max(leftLimit, Math.min(left, rightLimit - box.width));
  let top = image.top - box.height - margin;
  if (top < topLimit) top = image.bottom + margin;
  top = Math.max(topLimit, Math.min(top, bottomLimit - box.height));

  const nextLeft = `${Math.round(left)}px`;
  const nextTop = `${Math.round(top)}px`;
  if (panel.style.left !== nextLeft) panel.style.left = nextLeft;
  if (panel.style.top !== nextTop) panel.style.top = nextTop;
  if (wasHidden) panel.style.visibility = "";
}