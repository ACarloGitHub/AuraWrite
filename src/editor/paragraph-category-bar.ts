// ============================================================================
// Paragraph categories — the strip inside the Paragraph row.
//
// The row stays under the main bar; this module only builds the category signs
// and shows one group at a time. The real fields never move: they are already
// in the groups declared in `index.html`, so the spacing, indent and drop-cap
// modules keep their ids and their sync.
//
// No anchor, no follow loop, no overflow pause: a paragraph is not an object.
// ============================================================================

import { setPressed } from "../ui/pressed";
import { PARAGRAPH_CATEGORIES } from "./paragraph-category-table";

const STRIP_ID = "paragraph-categories";
const OPTIONS_ID = "paragraph-options";
const GROUP_SELECTOR = "[data-paragraph-category]";

let active: string | null = null;
let listenersBound = false;

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function buttons(): HTMLButtonElement[] {
  return [...(el(STRIP_ID)?.querySelectorAll<HTMLButtonElement>("[data-paragraph-category]") ?? [])];
}

/** Close the open group; returns whether one was open. */
export function closeParagraphCategory(): boolean {
  const wasOpen = active !== null;
  active = null;
  for (const button of buttons()) setPressed(button, false);
  for (const group of el(OPTIONS_ID)?.querySelectorAll<HTMLElement>(GROUP_SELECTOR) ?? []) {
    group.hidden = true;
  }
  return wasOpen;
}

/** Back to the strip-only state; used when the row opens or closes. */
export function resetParagraphCategory(): void {
  closeParagraphCategory();
}

function toggleCategory(category: string): void {
  if (active === category) {
    closeParagraphCategory();
    return;
  }
  active = category;
  for (const button of buttons()) {
    setPressed(button, button.dataset.paragraphCategory === category);
  }
  for (const group of el(OPTIONS_ID)?.querySelectorAll<HTMLElement>(GROUP_SELECTOR) ?? []) {
    group.hidden = group.dataset.paragraphCategory !== category;
  }
}

/** Build the category strip once. The groups already exist in the markup. */
export function setupParagraphCategoryBar(): void {
  const strip = el(STRIP_ID);
  if (!strip || listenersBound) return;
  listenersBound = true;

  strip.replaceChildren();
  for (const category of PARAGRAPH_CATEGORIES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "image-toolbar__btn";
    button.dataset.paragraphCategory = category.id;
    button.setAttribute("aria-pressed", "false");
    button.title = category.label;
    button.innerHTML =
      `<svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true">${category.sign}</svg>` +
      `<span class="toolbar__btn-text">${category.label}</span>`;
    button.addEventListener("click", () => toggleCategory(category.id));
    strip.appendChild(button);
  }

  resetParagraphCategory();
}