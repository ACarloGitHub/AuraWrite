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
import { elementTypeOf } from "./element-types";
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
let positionFrame = 0;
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

  document.addEventListener("scroll", schedulePosition, true);
  window.addEventListener("resize", schedulePosition);
  el("zoom-slider")?.addEventListener("input", schedulePosition);
}

/** Called from `syncSecondaryToolbar` after the element section is known. */
export function syncImageCategoryBar(view: EditorView): void {
  currentView = view;
  const info = getSelectedElement(view, ["image", "figure"]);
  if (info) {
    if (mode !== "categories") enterCategories();
    updateDetailVisibility(info.node);
    if (active) positionPanel();
    return;
  }
  if (mode === "categories") leaveCategories();
  else closePanel();
}

function updateDetailVisibility(node: Parameters<typeof elementTypeOf>[0]): void {
  const type = elementTypeOf(node);
  const shadowDetails = el("image-shadow-details");
  if (shadowDetails) shadowDetails.hidden = !node?.attrs.shadowEnabled;
  const captionDetails = el("image-caption-details");
  if (captionDetails) captionDetails.hidden = !type?.capabilities.caption;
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
}

function closePanel(): void {
  active = null;
  for (const spec of IMAGE_CATEGORIES) {
    groupFor(spec.id)?.classList.remove("is-active");
    setPressed(categoryButton(spec.id), false);
  }
  const panel = el("image-options");
  if (panel) panel.hidden = true;
}

function schedulePosition(): void {
  if (!active || positionFrame) return;
  positionFrame = requestAnimationFrame(() => {
    positionFrame = 0;
    positionPanel();
  });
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
  if (image.bottom < 0 || image.top > window.innerHeight) {
    panel.hidden = true;
    return;
  }

  panel.style.visibility = "hidden";
  panel.hidden = false;
  const box = panel.getBoundingClientRect();
  const margin = 8;

  let left = image.left + image.width / 2 - box.width / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - box.width - margin));
  let top = image.top - box.height - margin;
  if (top < margin) top = image.bottom + margin;
  top = Math.max(margin, Math.min(top, window.innerHeight - box.height - margin));

  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(top)}px`;
  panel.style.visibility = "";
}