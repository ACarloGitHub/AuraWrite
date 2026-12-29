/**
 * E8 — the screen's own drawing of the page decoration
 * ([[concepts/editor-enrichment-page-decor]]).
 *
 * One box per page, behind the text, `pointer-events: none`: not a container.
 * The page in a paged view is the interval between two dividers, and the
 * project's dead ends are exactly the attempts to wrap the text in a node
 * ([[concepts/abandoned-approaches]]). So this layer draws OVER the flat flow
 * and never touches it: no document node, no attribute, no second measurement.
 *
 * The geometry is the one the calculator already knows: page `n` occupies
 * `(n-1) × height` in the sheet's own axis, and the text area starts at the
 * margins. The layer is a sibling of the sheet, inside the element that carries
 * the visual zoom, so it scales and scrolls with the page and no coordinate has
 * to cross the zoom border.
 *
 * WHAT IS DRAWN, AND WHEN: only the pages the viewport shows (one page of
 * overscan). The sheets are painted even with no decoration, because the paper
 * lives here now (the sheet's own background is transparent, so the layer can
 * sit between paper and text); border and watermark join them when they exist.
 * A keystroke that does not change the page count changes no box, because the
 * boxes do not depend on where the text stopped — only on format and margins.
 */
import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { getPageFormat, getContentWidth, getContentHeight, type PageFormat } from "./pagination-cassie";
import { getMargins } from "./pagination-state";
import { appliedScale, ZOOM_SYNCED_EVENT } from "./editor-zoom";
import {
  PAGE_DECOR_EVENT,
  WATERMARK_FONT_PX,
  borderBox,
  borderStrokePx,
  getPageDecor,
  watermarkOpacity,
  type PageBorder,
  type PageDecor,
  type PageWatermark,
} from "./page-decor";

const pageDecorPluginKey = new PluginKey("pageDecorLayer");

/** Pages drawn beyond the viewport, so a fast scroll does not show a gap. */
const OVERSCAN_PAGES = 1;

type Box = { left: number; top: number; width: number; height: number };

/** The text area of the sheet, in the sheet's own coordinates. */
function textAreaOf(): Box {
  const margins = getMargins();
  return {
    left: margins.left,
    top: margins.top,
    width: getContentWidth(margins),
    height: getContentHeight(margins),
  };
}

function borderElement(): HTMLElement {
  const el = document.createElement("div");
  el.className = "aw-page-decor__border";
  return el;
}

function watermarkElement(watermark: PageWatermark): HTMLElement {
  const box = document.createElement("div");
  box.className = "aw-page-decor__watermark";
  const text = document.createElement("span");
  text.textContent = watermark.text;
  text.style.fontFamily = watermark.font;
  text.style.fontSize = `${WATERMARK_FONT_PX}px`;
  text.style.color = watermark.color;
  text.style.opacity = String(watermarkOpacity(watermark));
  // LibreOffice counts the angle counter-clockwise; CSS turns clockwise.
  text.style.transform = `rotate(${-watermark.angle}deg)`;
  box.appendChild(text);
  return box;
}

function placedWatermark(watermark: PageWatermark, area: Box): HTMLElement {
  const mark = watermarkElement(watermark);
  mark.style.left = `${area.left}px`;
  mark.style.top = `${area.top}px`;
  mark.style.width = `${area.width}px`;
  mark.style.height = `${area.height}px`;
  return mark;
}

function borderRule(border: PageBorder, area: Box, page: PageFormat): HTMLElement {
  const box = borderBox({ ...area, sheetWidth: page.widthPx, sheetHeight: page.heightPx }, border);
  const rule = borderElement();
  rule.style.left = `${box.left}px`;
  rule.style.top = `${box.top}px`;
  rule.style.width = `${box.width}px`;
  rule.style.height = `${box.height}px`;
  rule.style.border = `${borderStrokePx(border)}px solid ${border.color}`;
  return rule;
}

function sheetElement(number: number, page: PageFormat, area: Box, decor: PageDecor): HTMLElement {
  const sheet = document.createElement("div");
  sheet.className = "aw-page-decor__sheet";
  sheet.style.top = `${(number - 1) * page.heightPx}px`;
  sheet.style.width = `${page.widthPx}px`;
  sheet.style.height = `${page.heightPx}px`;

  if (decor.watermark) {
    sheet.appendChild(placedWatermark(decor.watermark, area));
  }
  if (decor.border) {
    sheet.appendChild(borderRule(decor.border, area, page));
  }
  return sheet;
}

/**
 * The layer, as one element. It lives in the zoom mount (the sheet's own box)
 * and is positioned on the sheet's corner: the mount is the sheet's frame, the
 * padding of the paged editor is the page's margins, and the boxes below are in
 * layout pixels like every other page number in the project.
 */
class PageDecorLayer {
  private readonly view: EditorView;
  private readonly layer: HTMLElement;
  private readonly mount: HTMLElement | null;
  private frame = 0;
  private pages = 1;
  private pagesDirty = true;

  constructor(view: EditorView) {
    this.view = view;
    this.mount = view.dom.parentElement;
    this.layer = document.createElement("div");
    this.layer.className = "aw-page-decor";
    this.mount?.appendChild(this.layer);

    this.listen();
    this.schedule();
  }

  private listen(): void {
    // The scroll does not bubble: capture is the only way to hear every
    // container the page may be scrolled in.
    window.addEventListener("scroll", this.schedule, { capture: true, passive: true });
    window.addEventListener("resize", this.schedule);
    window.addEventListener(PAGE_DECOR_EVENT, this.schedule);
    // The zoom sync runs AFTER this layer's own paint when the paged mode is
    // switched: the mount is re-measured in a later frame, so a paint that
    // reads the sheet's corner before that sync draws the sheets where the
    // sheet no longer is (the "overlapped pages" of the paged switch). The
    // sync says so when it is done, and the paint runs again on the numbers
    // it has just written.
    window.addEventListener(ZOOM_SYNCED_EVENT, this.schedule);
  }

  private unlisten(): void {
    window.removeEventListener("scroll", this.schedule, { capture: true });
    window.removeEventListener("resize", this.schedule);
    window.removeEventListener(PAGE_DECOR_EVENT, this.schedule);
    window.removeEventListener(ZOOM_SYNCED_EVENT, this.schedule);
  }

  /** A document changed: the number of pages may have, the boxes have not. */
  update(): void {
    this.pagesDirty = true;
    this.schedule();
  }

  destroy(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.unlisten();
    this.layer.remove();
  }

  private readonly schedule = (): void => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  };

  /** How many sheets the document has, read from the dividers it already drew. */
  private countPages(host: HTMLElement): number {
    let pages = 1;
    host.querySelectorAll<HTMLElement>(".aw-page-break--paged").forEach((divider) => {
      const page = Number(divider.dataset.page || "0");
      if (page > pages) pages = page;
    });
    return pages;
  }

  private placeLayer(host: HTMLElement): void {
    this.layer.style.top = `${host.offsetTop}px`;
    this.layer.style.left = `${host.offsetLeft}px`;
    this.layer.style.width = `${host.offsetWidth}px`;
    this.layer.style.height = `${host.offsetHeight}px`;
  }

  private visiblePages(host: HTMLElement, pageHeightPx: number): { first: number; last: number } {
    const scale = appliedScale(host) || 1;
    const scroller = host.closest("#editor") as HTMLElement | null;
    const sheetTop = host.getBoundingClientRect().top;
    const viewTop = scroller ? scroller.getBoundingClientRect().top : 0;
    const viewHeight = scroller ? scroller.clientHeight : window.innerHeight;
    const visibleTop = Math.max(0, viewTop - sheetTop) / scale;
    const visibleBottom = visibleTop + viewHeight / scale;
    const first = Math.max(1, Math.floor(visibleTop / pageHeightPx) + 1 - OVERSCAN_PAGES);
    const last = Math.min(
      this.pages,
      Math.floor(visibleBottom / pageHeightPx) + 1 + OVERSCAN_PAGES,
    );
    return { first, last };
  }

  private paint(): void {
    const host = this.view.dom as HTMLElement;
    const mount = this.mount;
    const decor = getPageDecor();
    const paged = host.classList.contains("is-cassie-paged") && !document.body.classList.contains("codemirror-mode");
    if (!mount || !paged) {
      this.layer.replaceChildren();
      return;
    }

    if (this.pagesDirty) {
      this.pages = this.countPages(host);
      this.pagesDirty = false;
    }

    // The sheet's corner inside the mount (the mount carries a strip of
    // background above the page in the paged view). The mount is the offset
    // parent now (position: relative), so the host's own offsets are already
    // relative to the layer's containing block.
    this.placeLayer(host);

    // Which sheets the screen shows, in the sheet's own (unscaled) pixels.
    const page = getPageFormat();
    const { first, last } = this.visiblePages(host, page.heightPx);
    if (last < first) {
      this.layer.replaceChildren();
      return;
    }

    const area = textAreaOf();
    const fragment = document.createDocumentFragment();
    for (let number = first; number <= last; number++) {
      fragment.appendChild(sheetElement(number, page, area, decor));
    }
    this.layer.replaceChildren(fragment);
  }
}

/**
 * Draw the page decoration on screen. Registered AFTER the pagination plugin:
 * ProseMirror updates plugin views in order, so this one paints with the
 * dividers the closing pass has just put in place.
 */
export function createPageDecorLayerPlugin(): Plugin {
  return new Plugin({
    key: pageDecorPluginKey,
    view: (view) => {
      const layer = new PageDecorLayer(view);
      return {
        update: () => layer.update(),
        destroy: () => layer.destroy(),
      };
    },
  });
}