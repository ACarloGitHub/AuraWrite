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
import { getContentWidth, getPageFormat } from "./pagination-cassie";
import { getMargins } from "./pagination-state";
import {
  CM_TO_PX,
  getTabsMode,
  setTabRulerGeometry,
  syncParagraphTabsInputs,
} from "./paragraph-tabs";
import { isSecondaryRowVisible } from "./secondary-bar";

const RULER_ID = "tab-ruler";
const STRIP_ID = "tab-strip";
/** A small visual nudge requested by Carlo: the whole ruler a few px left. */
const LEFT_NUDGE = 16;

let currentView: EditorView | null = null;
let frame = 0;
let following = false;
let lastContentCm = -1;
let lastOriginCm = -1;
let lastVisualWidth = -1;

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function rulerChrome(): { ruler: HTMLElement; strip: HTMLElement } | null {
  const ruler = el(RULER_ID);
  const strip = el(STRIP_ID);
  if (!ruler || !strip) return null;
  return { ruler, strip };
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

function rulerMetrics(view: EditorView): {
  contentCm: number;
  originCm: number;
  pageCm: number;
  scale: number;
  visualWidth: number;
} {
  const margins = getMargins();
  const pageFormat = getPageFormat();
  const contentCm = getContentWidth(margins) / CM_TO_PX;
  const originCm = margins.left / CM_TO_PX;
  const pageCm = pageFormat.widthPx / CM_TO_PX;
  const scale = appliedScale(view.dom as HTMLElement);
  const visualWidth = pageFormat.widthPx * scale;
  return { contentCm, originCm, pageCm, scale, visualWidth };
}

function sheetLeftOf(host: HTMLElement, hostRect: DOMRect, visualWidth: number): number {
  const page = host.querySelector<HTMLElement>(".is-cassie-paged");
  return page
    ? page.getBoundingClientRect().left
    : hostRect.left + (hostRect.width - visualWidth) / 2;
}

function leftEndWidthOf(ruler: HTMLElement): number {
  const leftEnd = ruler.querySelector<HTMLElement>(".tab-ruler__left");
  return leftEnd?.offsetWidth ?? 0;
}

function rememberGeometry(contentCm: number, originCm: number, visualWidth: number): boolean {
  const changed =
    Math.abs(contentCm - lastContentCm) > 0.01 ||
    Math.abs(originCm - lastOriginCm) > 0.01 ||
    Math.abs(visualWidth - lastVisualWidth) > 0.5;
  lastContentCm = contentCm;
  lastOriginCm = originCm;
  lastVisualWidth = visualWidth;
  return changed;
}

function paintStrip(strip: HTMLElement, visualWidth: number, scale: number): void {
  strip.style.width = `${Math.round(visualWidth)}px`;
  strip.style.setProperty("--tab-cm", `${CM_TO_PX * scale}px`);
}

function placeRuler(ruler: HTMLElement, sheetLeft: number, leftWidth: number): void {
  ruler.style.left = `${Math.round(sheetLeft - leftWidth - LEFT_NUDGE)}px`;
  ruler.style.top = `${Math.round(lowestToolbarBottom() + 3)}px`;
}

function stopFollowing(): void {
  following = false;
  if (frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
}

/** Place the ruler and hand the page width to the tab model. */
export function syncTabRuler(view: EditorView): void {
  currentView = view;
  const chrome = rulerChrome();
  if (!chrome) return;
  const { ruler, strip } = chrome;

  // The row owner (`secondary-bar.ts`) decides whether the Tabs toolbar is
  // visible: this module only places the ruler when it is. Remembering the
  // visibility here as well would give the ruler a second owner.
  if (!getTabsMode() || !isSecondaryRowVisible("tabs")) {
    stopFollowing();
    return;
  }

  const host = document.getElementById("editor");
  const hostRect = host?.getBoundingClientRect();
  if (!host || !hostRect) return;

  const { contentCm, originCm, pageCm, scale, visualWidth } = rulerMetrics(view);
  setTabRulerGeometry(contentCm, originCm, pageCm);

  const sheetLeft = sheetLeftOf(host, hostRect, visualWidth);

  // It is visible before the end widths are measured: the row owner has just
  // removed the hidden attribute. A hidden element would report zero width and
  // the ruler would start under its own left buttons.
  const leftWidth = leftEndWidthOf(ruler);
  const geometryChanged = rememberGeometry(contentCm, originCm, visualWidth);
  paintStrip(strip, visualWidth, scale);

  // The ruler is the whole sheet, margins included; the left controls sit
  // outside it, so the sheet's left edge is the strip's left edge.
  placeRuler(ruler, sheetLeft, leftWidth);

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
      stopFollowing();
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