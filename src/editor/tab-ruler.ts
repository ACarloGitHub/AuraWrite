// ============================================================================
// Tabs — the floating ruler.
//
// The tab model lives in paragraph-tabs.ts. This module is only the view: it
// sizes the ruler from the page text column and the real applied zoom, places
// it under the lowest visible toolbar row, and keeps the markers in sync.
//
// The page truth already exists: getPageFormat/getMargins give the text column,
// appliedScale gives the magnification actually painted. No second page model.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { appliedScale } from "./editor-zoom";
import { getContentWidth } from "./pagination-cassie";
import { getMargins } from "./pagination-state";
import {
  CM_TO_PX,
  getTabsMode,
  setTabContentWidthCm,
  syncParagraphTabsInputs,
} from "./paragraph-tabs";

const RULER_ID = "tab-ruler";
const STRIP_ID = "tab-strip";

let currentView: EditorView | null = null;
let frame = 0;
let following = false;
let lastContentCm = -1;
let lastVisualWidth = -1;

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** The bottom of the lowest visible row above the sheet, or the main tabs row. */
function lowestToolbarBottom(): number {
  const main = document.querySelector<HTMLElement>(".toolbar");
  const tabs = document.querySelector(".tabs-row");
  let bottom = main?.getBoundingClientRect().bottom ?? tabs?.getBoundingClientRect().bottom ?? 0;
  const column = document.querySelector(".editor-column");
  const sheet = column?.querySelector<HTMLElement>(":scope > .zona-foglio") ?? null;
  if (!column) return bottom;
  for (const child of column.children) {
    if (child === sheet) break;
    if (!(child instanceof HTMLElement) || child.id === RULER_ID) continue;
    const rect = child.getBoundingClientRect();
    if (rect.height > 0 && getComputedStyle(child).display !== "none") {
      bottom = Math.max(bottom, rect.bottom);
    }
  }
  return bottom;
}

/** Place the ruler and hand the page width to the tab model. */
export function syncTabRuler(view: EditorView): void {
  currentView = view;
  const ruler = el(RULER_ID);
  const strip = el(STRIP_ID);
  if (!ruler || !strip) return;

  if (!getTabsMode()) {
    ruler.hidden = true;
    following = false;
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    return;
  }

  const host = document.getElementById("editor");
  const hostRect = host?.getBoundingClientRect();
  if (!host || !hostRect) return;

  const margins = getMargins();
  const contentWidth = getContentWidth(margins);
  const contentCm = contentWidth / CM_TO_PX;
  const scale = appliedScale(view.dom as HTMLElement);
  setTabContentWidthCm(contentCm);

  const page = host.querySelector<HTMLElement>(".is-cassie-paged");
  const textLeft = page
    ? page.getBoundingClientRect().left + margins.left * scale
    : hostRect.left + (hostRect.width - contentWidth * scale) / 2;

  // It must be visible before the end widths are measured; a hidden element
  // reports zero width and the ruler would start under its own left buttons.
  ruler.hidden = false;
  const leftEnd = ruler.querySelector<HTMLElement>(".tab-ruler__left");
  const rightEnd = ruler.querySelector<HTMLElement>(".tab-ruler__right");
  const leftWidth = leftEnd?.offsetWidth ?? 0;
  const rightWidth = rightEnd?.offsetWidth ?? 0;
  const available = hostRect.width - leftWidth - rightWidth - 16;
  const visualWidth = Math.max(120, Math.min(contentWidth * scale, available));
  const geometryChanged =
    Math.abs(contentCm - lastContentCm) > 0.01 || Math.abs(visualWidth - lastVisualWidth) > 0.5;
  lastContentCm = contentCm;
  lastVisualWidth = visualWidth;
  strip.style.width = `${Math.round(visualWidth)}px`;
  strip.style.setProperty("--tab-cm", `${CM_TO_PX * scale}px`);

  const left = Math.max(hostRect.left + 8, textLeft - leftWidth);
  ruler.style.left = `${Math.round(left)}px`;
  ruler.style.top = `${Math.round(lowestToolbarBottom() + 3)}px`;

  // Keep the whole artifact on screen when the left/right ends are asymmetric.
  const maxLeft = window.innerWidth - ruler.offsetWidth - 8;
  if (left > maxLeft) ruler.style.left = `${Math.max(hostRect.left + 8, Math.round(maxLeft))}px`;

  if (geometryChanged) syncParagraphTabsInputs(view);
  startFollowing();
}

/** Re-read the page/zoom every frame while the ruler is open. */
function startFollowing(): void {
  if (following) return;
  following = true;
  const tick = (): void => {
    frame = 0;
    if (!getTabsMode() || !currentView) {
      following = false;
      return;
    }
    syncTabRuler(currentView);
    if (following) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

export function setupTabRuler(view: EditorView): void {
  currentView = view;
  syncTabRuler(view);
}