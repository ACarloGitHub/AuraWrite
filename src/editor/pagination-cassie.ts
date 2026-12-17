/**
 * Cassie-style deterministic pagination measurements.
 *
 * This module replaces DOM-based block height measurement with a
 * deterministic text-based estimate. The previous approach used
 * `scrollHeight`, which is asynchronous and often returned stale
 * values right after a ProseMirror transaction. That made the
 * pagination plugin decide badly: text would "slide" to page 2 and
 * could never come back because every subsequent rebalance saw the
 * same stale measurement.
 *
 * The approach here is borrowed from CassieEditor (see
 * https://github.com/Cassielxd/CassieEditor and its PAGE.md):
 * use Pretext to measure the height of each line of a block given
 * a font, a content width, and a line height. Pretext is a fast,
 * pure-JS text shaper that does not need the browser layout
 * pipeline, so the measurements are stable across transactions.
 *
 * Why this is sound:
 *
 * - The editor uses Lora at 11pt (=14.67px). With 1.5 line-height
 *   that is 22px per line, and ~7.3px per character average.
 * - Content width inside the A4 page is 794px - 2*96px = 602px
 *   (matches the CSS in src/styles.css).
 * - Content height per page is 1123 - 2*96 - 48 (header) - 24
 *   (footer) = 859px (matches the constant below).
 *
 * The functions in this module are pure: given a node, return
 * measurements. They have no side effects, no DOM access, and no state.
 * That makes them trivial to test in isolation.
 */

import { prepare, layout, prepareWithSegments, layoutWithLines, layoutNextLine } from "@chenglou/pretext";
import type { Node as PMNode } from "prosemirror-model";
import { normalizeBoxStyle } from "./box-style";
import { shapeBoxSize, shapeRotationPivot } from "./shape-params";
import {
  bubbleLayout,
  normalizeBubbleParams,
  type BubbleLayout,
} from "./bubble-geometry";
import {
  isAnchorBlock, isFreeNode, parseFreeSpec, zLevelOf, freeWrapBand, freeElementWidth, paintedBoxOf,
  type FreeWrapBand,
} from "./free-layout";
import { isOverlap, isUnwrapped, isWrapping, textConditionOf } from "./element-condition";
import { elementDecorationExtent } from "./element-decoration";
import { assertNeverKind, elementTypeOf } from "./element-types";
// The width a cell's border takes: the same number the browser paints, so the
// page count and the screen agree (table-borders.ts).
import { borderWidthPx } from "./table-borders";
import { cellPaddingOf } from "./table-padding";
// The rule "how wide is a text line at this height" lives in its own module:
// the three text conditions (Wrapped / Unwrapped / Overlap) are three answers
// to that one question, and they must be written once for screen, paper and
// page count alike.
import {
  ObstacleSet,
  floatGapPx,
  MIN_LINE_WIDTH_PX,
  type Obstacle,
  type ObstacleSide,
  type SolidStrip,
} from "./text-obstacles";
// Text metrics (fonts, line heights, block spacing) live in their own module:
// this file answers "where do the pages break", that one answers "how tall is a
// line and how wide is a word". The generation counter is what invalidates the
// per-block cache when a probe finds different styles.
import {
  baseMetricsFor,
  fontOfChild,
  getEditorMetrics,
  getMetricsGeneration,
  resolvedLineFactor,
  paragraphStyle,
  textStyleFor,
  type BlockSpacing,
  type EditorMetrics,
  type TextMetrics,
} from "./text-metrics";
import { spacingOverride } from "./paragraph-spacing";
import { fieldText } from "./field-value";
import { dropCapBandOf, dropCapOf, dropCapRanges } from "./drop-cap";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { lineIndentOf, type LineIndent } from "./paragraph-indent";
// E3: the tab advanced maths lives in the model module; the WALK below is the
// one that decides lines, so the engine and the screen cannot disagree (D13).
import {
  DEFAULT_TAB_CM,
  resolveTab,
  stopsInPx,
  tabAdvancePx,
  tabStopsOf,
  type TabStopPx,
} from "./paragraph-tabs";

// The probed metrics, read through the module so every call sees the latest
// probe without this file having to hold a second copy of the state.
function metrics(): EditorMetrics {
  return getEditorMetrics();
}

// ============================================================================
// THE PAGE (one place)
//
// A page is a rectangle plus the two bands reserved for header and footer:
//   content height = height - top margin - bottom margin - header - footer
// Everything that draws or measures a page reads it from here: the calculator,
// the divider on screen, the print sheets, the DOCX section. Before this block
// the same numbers were written in five places (this file, the plugin's CSS,
// print-pages, docx.ts, 11-print-sheet.css) and a change in one of them moved
// the pages of the others - the reason the editor and the preview could not
// agree on where page 4 began.
//
// The A4 values stay exported as constants because the DOCX writer uses them as
// defaults; the LIVE page is always `getPageFormat()`.
// ============================================================================

export interface PageFormat {
  id: string;
  label: string;
  /** Full sheet width, px. */
  widthPx: number;
  /** Full sheet height, px. */
  heightPx: number;
  /** Band reserved for the running header, px. */
  headerPx: number;
  /** Band reserved for the page number, px. */
  footerPx: number;
}

/** The formats AuraWrite knows. Add one here and every surface follows. */
export const PAGE_FORMATS: Record<string, PageFormat> = {
  a4: { id: "a4", label: "A4", widthPx: 794, heightPx: 1123, headerPx: 48, footerPx: 24 },
  a3: { id: "a3", label: "A3", widthPx: 1123, heightPx: 1587, headerPx: 48, footerPx: 24 },
  letter: { id: "letter", label: "Letter", widthPx: 816, heightPx: 1056, headerPx: 48, footerPx: 24 },
};

const PAGE_FORMAT_KEY = "aurawrite-page-format";
const DEFAULT_PAGE_FORMAT = PAGE_FORMATS.a4;

let currentPageFormat: PageFormat = DEFAULT_PAGE_FORMAT;

/** The page everything must draw and measure right now. */
export function getPageFormat(): PageFormat {
  return currentPageFormat;
}

/** Change the page of the document. Persisted; listeners recompute. */
export function setPageFormat(id: string): PageFormat {
  const next = PAGE_FORMATS[id] ?? DEFAULT_PAGE_FORMAT;
  if (next.id === currentPageFormat.id) return currentPageFormat;
  currentPageFormat = next;
  try {
    localStorage.setItem(PAGE_FORMAT_KEY, next.id);
  } catch {
    /* storage unavailable: the page still changes for this session */
  }
  window.dispatchEvent(new CustomEvent("aurawrite:page-format-changed", { detail: { format: next } }));
  return next;
}

/** Read the stored page at start-up (A4 when nothing was stored). */
export function initPageFormat(): void {
  try {
    const saved = localStorage.getItem(PAGE_FORMAT_KEY);
    if (saved && PAGE_FORMATS[saved]) currentPageFormat = PAGE_FORMATS[saved];
  } catch {
    currentPageFormat = DEFAULT_PAGE_FORMAT;
  }
}

// A4 defaults, kept as names for the callers that need a constant (DOCX).
export const PAGE_WIDTH_PX = DEFAULT_PAGE_FORMAT.widthPx;
export const PAGE_HEIGHT_PX = DEFAULT_PAGE_FORMAT.heightPx;
export const PAGE_HEADER_PX = DEFAULT_PAGE_FORMAT.headerPx;
export const PAGE_FOOTER_PX = DEFAULT_PAGE_FORMAT.footerPx;

export const DEFAULT_MARGIN_TOP = 96;
export const DEFAULT_MARGIN_BOTTOM = 96;
export const DEFAULT_MARGIN_LEFT = 96;
export const DEFAULT_MARGIN_RIGHT = 96;

export const MARGIN_MIN = 0;
export const MARGIN_MAX = 200;

export const PAGE_MARGIN_PX = 96;

export interface PageMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export function getContentWidth(margins: PageMargins): number {
  const page = getPageFormat();
  return page.widthPx - margins.left - margins.right;
}

export function getContentHeight(margins: PageMargins): number {
  const page = getPageFormat();
  return page.heightPx - margins.top - margins.bottom - page.headerPx - page.footerPx;
}

export const CONTENT_WIDTH_PX = PAGE_WIDTH_PX - DEFAULT_MARGIN_LEFT - DEFAULT_MARGIN_RIGHT;
export const CONTENT_HEIGHT_PX =
  PAGE_HEIGHT_PX - DEFAULT_MARGIN_TOP - DEFAULT_MARGIN_BOTTOM - PAGE_HEADER_PX - PAGE_FOOTER_PX;

const WORD_TOKENIZER = new Intl.Segmenter(undefined, { granularity: "word" });

const WORD_WIDTH_CACHE = new Map<string, number>();

/** Width of one word (or whitespace run) in a given font, via the shaper. */
function measureWord(word: string, font: string): number {
  const key = font + "\u0000" + word;
  const hit = WORD_WIDTH_CACHE.get(key);
  if (hit !== undefined) return hit;
  let w: number;
  try {
    const prepared = prepareWithSegments(word, font, WS_OPTIONS);
    const ln = layoutNextLine(prepared, { segmentIndex: 0, graphemeIndex: 0 }, 1e6);
    w = ln ? ln.width : word.length * 7;
  } catch {
    w = word.length * 7;
  }
  if (WORD_WIDTH_CACHE.size > 80000) WORD_WIDTH_CACHE.clear();
  WORD_WIDTH_CACHE.set(key, w);
  return w;
}

/**
 * Intl word granularity: break opportunities match the browser's
 * (hyphenated words split after the hyphen). Apostrophes GLUE: the
 * word splitter cuts "l'orlo" into "l'"+"orlo" but the browser never
 * breaks there - merge glue tokens back together.
 */
function wordTokens(text: string): string[] {
  const parts: string[] = [];
  for (const s of WORD_TOKENIZER.segment(text)) parts.push(s.segment);
  const merged: string[] = [];
  for (const tok of parts) {
    const prev = merged[merged.length - 1];
    if (prev && !/\s/.test(prev) && /['\u2019\u02BC]$/u.test(prev) && /^[\p{L}]/u.test(tok)) {
      merged[merged.length - 1] = prev + tok;
    } else {
      merged.push(tok);
    }
  }
  return merged;
}

/**
 * v2b greedy line breaker for MIXED-style paragraphs: each word measured in
 * its own font, line height = max of the inline boxes on the line (CSS line
 * box model), trailing whitespace hangs at line end (never counted toward
 * fit), widths come from the same shaper the browser-matching batch uses.
 * `widthAt(relY)` gives the available width at a line's RELATIVE height
 * (floats). Returns lines with absolute-from-0 y and their own height.
 */
function mixedParagraphLines(
  node: PMNode,
  widthAt: (relY: number) => number,
  base: TextMetrics,
  advances?: TabAdvanceIn,
): LaidLine[] {
  const lines: LaidLine[] = [];
  // The SAME effective factor the uniform measure and the CSS use: the Word
  // spacing times the natural line, or the probed base when no spacing is set.
  const factor = resolvedLineFactor(node, base);
  // CSS line boxes include the block STRUT: the block's OWN line-height at its
  // own size (not the container's — that one feeds stray text, not paragraphs).
  const strut = base.sizePx * factor;
  let y = 0;
  let x = 0;
  let curH = strut;
  let pendingSpace = 0;
  let lineStart = 0;
  let lineOpen = false;
  // E5: DOCUMENT units inside the run. `pmInRun` is where the current child
  // starts inside the run; a text child adds its characters as `placeRun`
  // walks them (`runChars`), while a `field` atom counts one for its whole
  // string. Every line start (`off`) and tab position is a document position
  // built from these units, never from a field's displayed character count.
  let pmInRun = 0;
  let runPmStart = 0;
  let pm = 0;
  // E3: a tab holds no glyph of its own — it moves the pen to the next stop.
  // `blockChar` counts the block's characters (the key the paper's DOM carries),
  // `runPmStart + pmInRun` is the same place as a document position.
  const ind = lineIndentOf(node);
  const stops: TabStopPx[] = tabStopsOf(node).length ? stopsInPx(node, widthAt(0), ind.left) : [];
  const gridPx = DEFAULT_TAB_CM * CM_TO_PX;
  let blockChar = 0;
  // E7: the drop cap reserves a band on the left of the first N lines, and its
  // letter leaves the flow (the screen floats it). Both are decided HERE, before
  // any width is asked for: a float applied after the measure is a pagination
  // that disagrees with the paper (law D13).
  const band = dropCapBandOf(node, base, factor, measureWord);
  let skipChar = band ? band.index : -1;
  const availAt = (relY: number): number => {
    const plain = widthAt(relY);
    const inside = band && relY + 0.5 < band.heightPx;
    return Math.max(MIN_LINE_WIDTH_PX, inside ? plain - band.widthPx : plain);
  };
  const flushLine = (nextStart: number) => {
    lines.push({ off: lineStart, y, h: curH });
    y += curH;
    x = 0;
    curH = strut;
    pendingSpace = 0;
    lineStart = nextStart;
    lineOpen = false;
  };
  /** Advance the pen over one tab; returns nothing, writes `x` and the line. */
  const placeTab = (at: number): void => {
    let pen = x + pendingSpace;
    pendingSpace = 0;
    const avail = availAt(y);
    let stop = resolveTab(pen, stops, gridPx);
    if (stop.pos > avail - 0.5) {
      // No room left: the run continues on the next line, as LibreOffice lays
      // it out (Chromium would hang the leftover tab past the margin).
      if (lineOpen || pen > 0) {
        flushLine(at);
        pen = 0;
        stop = resolveTab(0, stops, gridPx);
      }
      if (stop.pos > avail - 0.5) stop = { ...stop, pos: Math.max(pen, avail) };
    }
    let segmentPx = 0;
    let decimalPx = 0;
    if (stop.align !== "left") {
      const seg = tabSegment(node, blockChar, base);
      segmentPx = seg.widthPx;
      decimalPx = seg.decimalPx;
    }
    const advance = tabAdvancePx(stop.pos, pen, stop.align, segmentPx, decimalPx);
    if (!lineOpen) {
      lineStart = at;
      lineOpen = true;
    }
    x = pen + advance;
    advances?.push({ offset: blockChar, pos: at, widthPx: advance, leader: stop.leader });
    blockChar++;
  };
  /**
   * Lay one piece of text — a run's own, or a field's cached string (E5) —
   * into lines: tabs move the pen, words are measured, the pen wraps when the
   * line is full. The atom's text is text for the pen and ONE unit for the
   * document, and the two counters keep that difference.
   */
  const placeRun = (text: string, font: string, h: number, countsCharacters: boolean): void => {
    // E3/E5: document units consumed inside this child. A text node adds every
    // character it walks (tabs, spaces and the drop-cap letter included); a
    // `field` atom adds nothing here because `pmInRun` counts it once after
    // the child.
    let runChars = 0;
    const docOffset = (): number => runPmStart + pmInRun + runChars;
    // E3: a tab is a token of its own: split the run on it, keep the order.
    const pieces = text.split("\t");
    for (let pi = 0; pi < pieces.length; pi++) {
      if (pi > 0) {
        placeTab(docOffset());
        if (countsCharacters) runChars++;
      }
      let piece = pieces[pi];
      if (!piece) continue;
      // E7: the drop cap's letter is drawn as a float, so it takes no room in
      // the flow. Remove it exactly once, where the walk meets it.
      if (skipChar >= 0 && skipChar >= blockChar && skipChar < blockChar + piece.length) {
        const local = skipChar - blockChar;
        piece = piece.slice(0, local) + piece.slice(local + 1);
        skipChar = -1;
        blockChar += 1;
        if (countsCharacters) runChars++;
      }
      for (const part of wordTokens(piece)) {
        const w = measureWord(part, font);
        if (/^\s/.test(part)) {
          pendingSpace += w;
          blockChar += part.length;
          if (countsCharacters) runChars += part.length;
          continue;
        }
        const avail = availAt(y);
        if (lineOpen && x + pendingSpace + w > avail) {
          flushLine(docOffset());
        }
        if (!lineOpen) {
          lineStart = docOffset();
          lineOpen = true;
        } else {
          x += pendingSpace;
        }
        pendingSpace = 0;
        x += w;
        curH = Math.max(curH, h);
        blockChar += part.length;
        if (countsCharacters) runChars += part.length;
      }
    }
  };
  const layChild = (child: PMNode): void => {
    if (child.isText) {
      const { font, sizePx } = fontOfChild(child, base);
      placeRun(child.text || "", font, sizePx * factor, true);
      pm += child.nodeSize;
      pmInRun += child.nodeSize;
      return;
    }
    // E5: a field is an atom that shows a string. The string IS its width (the
    // cache, never a clock read here), and the document counts the atom once.
    if (child.type.name === "field") {
      const { font, sizePx } = fontOfChild(child, base);
      placeRun(fieldText(child.attrs as Record<string, unknown>), font, sizePx * factor, false);
      pm += child.nodeSize;
      pmInRun += child.nodeSize;
      return;
    }
    // hard break: ends the line; the next run starts fresh after it
    if (lineOpen) flushLine(pm + 1);
    else {
      lines.push({ off: runPmStart + pmInRun, y, h: curH });
      y += curH;
      curH = strut;
    }
    pm += child.nodeSize;
    runPmStart = pm;
    pmInRun = 0;
    lineOpen = false;
  };
  node.forEach(layChild);
  if (lineOpen) flushLine(runPmStart + pmInRun);
  else lines.push({ off: lineStart, y, h: curH });
  return lines;
}

/** A tab's advance, as the walk records it (offset in chars, position in PM units). */
type TabAdvanceIn = Array<{ offset: number; pos: number; widthPx: number; leader: string | null }>;

/** A tab as the editor and the paper need it: where it is, how wide, what fills it. */
export interface TabPlacement {
  /** Document position of the tab character (for the editor's decorations). */
  pos: number;
  /** Characters before it inside the top-level node (for the serialized fragment). */
  offset: number;
  widthPx: number;
  leader: string | null;
}

function hasTabs(node: PMNode): boolean {
  let found = false;
  node.forEach((child) => {
    if (child.isText && (child.text ?? "").includes("\t")) found = true;
  });
  return found;
}

/**
 * E5: does the block hold a `field` atom? Then the uniform batch lane cannot
 * be used: its character count is not the document's count (an atom is one
 * unit and many characters), and the line start of a wrapped line would land
 * on the wrong place. The mixed walk keeps both counters.
 */
/** E7: does the block drop a cap? Then its first lines are not as wide. */
function hasDropCap(node: PMNode): boolean {
  return dropCapOf(node) !== null;
}

function hasField(node: PMNode): boolean {
  let found = false;
  node.forEach((child) => {
    if (!child.isText && child.type.name === "field") found = true;
  });
  return found;
}

/**
 * The width a tab's ALIGNED segment takes: the text after it, up to the next tab
 * (or the end of the line), measured unwrapped — plus the part before the decimal
 * separator, which is what a decimal stop lines up. Only the stops that are not
 * left-aligned need it, so an ordinary tab pays nothing.
 */
function tabSegment(node: PMNode, tabChar: number, base: TextMetrics): { widthPx: number; decimalPx: number } {
  let chars = 0;
  let collecting = false;
  const pieces: Array<{ text: string; font: string }> = [];
  node.forEach((child) => {
    if (!child.isText) {
      if (child.type.name === "hard_break") collecting = false;
      // E5: a field's cached string is text for the pen, so an aligned tab
      // whose segment runs through a field lines up on what the reader sees.
      if (child.type.name === "field") {
        const text = fieldText(child.attrs as Record<string, unknown>);
        const start = chars;
        chars += text.length;
        if (!collecting && tabChar + 1 < start + text.length) collecting = true;
        if (collecting) {
          const { font } = fontOfChild(child, base);
          const piece = text.slice(Math.max(0, tabChar + 1 - start));
          pieces.push({ text: piece, font });
        }
      }
      return;
    }
    const text = child.text ?? "";
    const start = chars;
    chars += text.length;
    if (!collecting && tabChar + 1 < start + text.length) collecting = true;
    if (!collecting) return;
    const { font } = fontOfChild(child, base);
    const piece = text.slice(Math.max(0, tabChar + 1 - start));
    const cut = piece.indexOf("	");
    pieces.push({ text: cut >= 0 ? piece.slice(0, cut) : piece, font });
    if (cut >= 0) collecting = false;
  });
  const all = pieces.map((p) => p.text).join("");
  let width = 0;
  let decimal = 0;
  // The LAST separator of the segment is the number's decimal one: in "1.234,56"
  // (Italian) that is the comma, in "1,234.56" (English) the dot. Taking the
  // first would align the thousands mark, which is never what the writer meant.
  const sep = Math.max(all.lastIndexOf("."), all.lastIndexOf(","));
  let at = 0;
  for (const piece of pieces) {
    const whole = measureWord(piece.text, piece.font);
    width += whole;
    if (sep >= 0 && sep >= at && sep <= at + piece.text.length) {
      decimal = width - measureWord(piece.text.slice(sep - at), piece.font);
    }
    at += piece.text.length;
  }
  return { widthPx: width, decimalPx: sep >= 0 ? decimal : width };
}

/**
 * Every tab of a node, with the advance the walk gives it: the ONE number the
 * editor's span and the paper's span carry. `basePos` shifts the reported
 * positions to the document (the caller passes the node's own start).
 *
 * Known limit: a tab inside a table cell is measured against the page's column,
 * not the narrower cell, so the screen's advance is consistent with itself while
 * the cell's own page measurement is the engine's (a stop can only be clamped
 * once, at the narrower width).
 */
export function tabAdvancesFor(node: PMNode, contentWidth: number, basePos = 0): TabPlacement[] {
  const out: TabPlacement[] = [];
  let chars = 0;
  const walk = (n: PMNode, absPos: number): void => {
    if (n.isTextblock) {
      if (hasTabs(n)) {
        const { widthAt } = paragraphLineWidths(n, contentWidth);
        const found: TabAdvanceIn = [];
        mixedParagraphLines(n, widthAt, baseMetricsFor(n), found);
        for (const a of found) {
          out.push({ pos: basePos + absPos + 1 + a.pos, offset: chars + a.offset, widthPx: a.widthPx, leader: a.leader });
        }
      }
      chars += n.textContent.length;
      return;
    }
    let p = absPos + 1;
    n.forEach((child) => {
      walk(child, p);
      p += child.nodeSize;
    });
  };
  walk(node, 0);
  return out;
}

/**
 * The width of a paragraph's lines, shortened by its indents; the first line
 * carries the signed first-line indent. Returns the indent too, for the lanes
 * that must know whether the first line differs.
 */
function paragraphLineWidths(
  node: PMNode,
  contentWidth: number,
): { ind: LineIndent; width: number; widthAt: (relY: number) => number } {
  const ind = lineIndentOf(node);
  const width = Math.max(MIN_LINE_WIDTH_PX, contentWidth - ind.left - ind.right);
  const widthAt = (relY: number): number =>
    Math.max(MIN_LINE_WIDTH_PX, relY === 0 ? width - ind.first : width);
  return { ind, width, widthAt };
}

/** Height of a paragraph/heading measured exactly (uniform batch or mixed). */
function measureParagraph(node: PMNode, contentWidth: number, base: TextMetrics): BlockMetrics {
  const ps = paragraphStyle(node, base);
  // E2: the indents shorten the lines; the first line alone carries the
  // first-line indent, so a paragraph that has one is measured line by line.
  const { ind, width, widthAt } = paragraphLineWidths(node, contentWidth);
  // E3: a block with tabulations is walked line by line too — its pen depends
  // on the stops, which the uniform batch cannot see.
  if (!ps.mixed && ind.first === 0 && !hasTabs(node) && !hasField(node) && !hasDropCap(node)) {
    if (!hasHardBreak(node)) {
      // cheap batch height (line count only); exact line positions are
      // computed later, and only for paragraphs that cross a boundary
      return measureTextBlock(node, width, ps.style);
    }
    const offs = paragraphLineOffsets(node, width, ps.style);
    const n = Math.max(1, offs.length);
    return { heightPx: n * ps.style.linePx, lineCount: n };
  }
  const lines = mixedParagraphLines(node, widthAt, base);
  const last = lines[lines.length - 1];
  return { heightPx: last.y + last.h, lineCount: lines.length };
}


// Grapheme splitter used to resolve line-start cursors that fall inside a
// fragment (same segmentation the layout engine works with).
const LINE_START_GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// The editor renders paragraphs with `white-space: pre-wrap` (styles.css),
// so pagination MUST measure in the same mode: spaces preserved, no
// collapsing, fragment lengths identical to the source. The default "normal"
// mode collapses runs and desyncs line starts from document positions.
const WS_OPTIONS = { whiteSpace: "pre-wrap" } as const;

export interface BlockMetrics {
  heightPx: number;
  lineCount: number;
}

export interface LineInfo {
  heightPx: number;
  lines: string[];
  fullText: string;
}

// ---------------------------------------------------------------------------
// TABLES
//
// The cell box is Word's default, the same one the stylesheet draws
// (05-document.css): 0.19cm left and right (108 twips), nothing above or below,
// and a 1px border with `border-collapse: collapse`. The border rule was probed
// on a real table (Tests/verifica-concordanza, famiglia T, 02-11): with 6px of
// vertical padding a one-line row measured 50px — 22 (line) + 14.67 (space after
// the paragraph) + 12 (padding) + its share of the border — and four such rows
// were 200px, which is 4 x 48.67 plus 5 borders: one per row and one for the
// table, not two per row. A cell with eight paragraphs measured 306px, so a cell
// keeps the space after its last block: a cell is a formatting context of its
// own.
//
// NOT counted here: the table's own `margin: 1em 0`. It is the block's spacing,
// not its height, and it is given by `spacingFor` like every other block.
// ---------------------------------------------------------------------------

const CM_TO_PX = 96 / 2.54;

interface TableCellRef {
  node: PMNode;
  col: number;
  colspan: number;
  rowspan: number;
}

/**
 * The width of every column, from the `colwidth` weights the editor writes.
 *
 * `colwidth` is a list of WEIGHTS: only the ratios between them mean anything
 * (table-widths.ts — the view turns the same numbers into percentages). A column
 * that carries none takes the average of the known ones, and with no known weight
 * at all the columns are equal. The table fills the text column (`width: 100%` in
 * the stylesheet).
 */
function tableColumnWidths(
  rows: TableCellRef[][],
  columns: number,
  contentWidth: number,
): number[] {
  const weights: (number | null)[] = new Array(columns).fill(null);
  for (const row of rows) {
    for (const cell of row) {
      const raw = cell.node.attrs.colwidth;
      if (!Array.isArray(raw)) continue;
      for (let i = 0; i < cell.colspan && cell.col + i < columns; i++) {
        const weight = Number(raw[i]);
        if (weights[cell.col + i] === null && Number.isFinite(weight) && weight > 0) {
          weights[cell.col + i] = weight;
        }
      }
    }
  }
  const known = weights.reduce<number>((sum, weight) => sum + (weight ?? 0), 0);
  const missing = weights.filter((weight) => weight === null).length;
  const fallback = missing === 0 ? 0 : known > 0 ? known / (columns - missing) : 1;
  const resolved = weights.map((weight) => weight ?? fallback);
  const total = resolved.reduce((sum, weight) => sum + weight, 0);
  const scale = total > 0 ? contentWidth / total : 0;
  return resolved.map((weight) => weight * scale);
}

/** The height of what a cell holds, measured at the width of the cell's text. */
function measureCellContent(cell: PMNode, width: number): number {
  let height = 0;
  let pendingAfter = 0;
  cell.forEach((block) => {
    const measured = block.type.name === "table"
      ? measureTable(block, width)
      : block.type.name === "paragraph" || block.type.name === "heading"
        ? measureParagraph(block, width, baseMetricsFor(block))
        : measureTextBlock(block, width);
    const spacing = spacingFor(block);
    height += Math.max(pendingAfter, spacing.beforePx) + measured.heightPx;
    pendingAfter = spacing.afterPx;
  });
  return height + pendingAfter;
}

/** What a table's rows cost, kept apart so a page can be filled row by row. */
export interface TableRowLayout {
  /** Content height of each row, without the horizontal lines. */
  heights: number[];
  /** Thickness of the horizontal lines: one per row, plus the table's own two. */
  borders: number[];
  /** Whole table, borders included. */
  total: number;
}

/** The table's rows as cell references, with the column count it spans. */
function collectTableRows(node: PMNode): { rows: TableCellRef[][]; rowNodes: PMNode[]; columns: number } {
  const rows: TableCellRef[][] = [];
  const rowNodes: PMNode[] = [];
  let columns = 1;
  node.forEach((row) => {
    const cells: TableCellRef[] = [];
    let col = 0;
    row.forEach((cell) => {
      const colspan = Math.max(1, Number(cell.attrs.colspan) || 1);
      const rowspan = Math.max(1, Number(cell.attrs.rowspan) || 1);
      cells.push({ node: cell, col, colspan, rowspan });
      col += colspan;
    });
    columns = Math.max(columns, col);
    rows.push(cells);
    rowNodes.push(row);
  });
  return { rows, rowNodes, columns };
}

/**
 * The horizontal lines of a table: a boundary takes the wider of the two sides
 * facing it (the rule a collapsed border follows on screen and in Word). A cell
 * that spans rows pushes its bottom border to the line its span ends on, so a
 * merged cell carries no line through itself.
 */
function tableRowBorders(rows: TableCellRef[][], rowCount: number): number[] {
  const boundaryPx = new Array<number>(rowCount + 1).fill(0);
  rows.forEach((cells, index) => {
    for (const cell of cells) {
      const last = Math.min(rowCount, index + cell.rowspan) - 1;
      boundaryPx[index] = Math.max(
        boundaryPx[index],
        borderWidthPx(cell.node.attrs.borderTop),
      );
      boundaryPx[last + 1] = Math.max(
        boundaryPx[last + 1],
        borderWidthPx(cell.node.attrs.borderBottom),
      );
    }
  });
  return boundaryPx;
}

/**
 * A table, row by row. A row is as tall as its tallest cell; a cell is its
 * blocks measured at the width of the columns it spans, plus the padding.
 *
 * A cell that covers several rows cannot make one single row taller than its
 * content: the rows it covers must add up to it, and what is missing goes to the
 * last of them — which is what the browser does when it grows the row the cell
 * ends in.
 */
export function tableRowLayout(node: PMNode, contentWidth: number): TableRowLayout {
  const { rows, rowNodes, columns } = collectTableRows(node);

  // Il margine interno della cella: quello che la tabella porta, o quello di Word
  // (0,19 cm a destra e a sinistra), in pixel — la stessa misura del foglio di
  // stile, così il testo va a capo dove va a capo davvero (table-padding.ts).
  const padding = cellPaddingOf(node.attrs);
  const padX = (padding.left + padding.right) * CM_TO_PX;
  const padY = (padding.top + padding.bottom) * CM_TO_PX;

  const widths = tableColumnWidths(rows, columns, contentWidth);
  const heights = rows.map(() => 0);
  const spanning: { first: number; last: number; needed: number }[] = [];

  rows.forEach((cells, index) => {
    for (const cell of cells) {
      let cellWidth = 0;
      for (let i = 0; i < cell.colspan; i++) cellWidth += widths[cell.col + i] ?? 0;
      // The cell's own borders take their width from the text, as on screen: the
      // default line is 1px, "none" is nothing, a pen stroke is its own width.
      const inner = Math.max(
        20,
        cellWidth
          - padX
          - borderWidthPx(cell.node.attrs.borderLeft)
          - borderWidthPx(cell.node.attrs.borderRight),
      );
      const needed = measureCellContent(cell.node, inner) + padY;
      if (cell.rowspan === 1) {
        heights[index] = Math.max(heights[index], needed);
      } else {
        spanning.push({
          first: index,
          last: Math.min(rows.length, index + cell.rowspan) - 1,
          needed,
        });
      }
    }
  });

  // A row may ask for a minimum height (the line under it, dragged): the row is at
  // least that tall, and its cells cannot make it shorter.
  rows.forEach((_cells, index) => {
    const min = Number(rowNodes[index]?.attrs?.rowHeight);
    if (Number.isFinite(min) && min > 0) heights[index] = Math.max(heights[index], min);
  });

  for (const span of spanning) {
    let covered = 0;
    for (let row = span.first; row <= span.last; row++) covered += heights[row];
    if (covered < span.needed) heights[span.last] += span.needed - covered;
  }

  const body = heights.reduce((sum, height) => sum + height, 0);
  const boundaryPx = tableRowBorders(rows, rows.length);
  const borders = boundaryPx.reduce((sum, px) => sum + px, 0);
  return { heights, borders: boundaryPx, total: body + borders };
}

/** The measure a block needs: the whole height, in the block's own shape. */
function measureTable(node: PMNode, contentWidth: number): BlockMetrics {
  const layout = tableRowLayout(node, contentWidth);
  return { heightPx: layout.total, lineCount: layout.heights.length };
}

/**
 * A row whose every cell is a header cell: the table's head. It is the row Word
 * repeats at the top of every sheet the table continues on (`w:tblHeader`), and
 * the one the page count reserves space for after a cut.
 */
export function isHeaderRow(row: PMNode): boolean {
  if (row.childCount === 0) return false;
  let header = true;
  row.forEach((cell) => {
    if (cell.type.name !== "table_header") header = false;
  });
  return header;
}

// The row-by-row layout, cached by node identity and width like every other
// measure (`cachedMeasure`): the page walk asks for it on every pass, and a
// table of forty rows must not be measured once per pass.
const TABLE_LAYOUT_CACHE = new WeakMap<PMNode, { g: number; w: number; layout: TableRowLayout }>();

export function cachedTableRowLayout(node: PMNode, contentWidth: number): TableRowLayout {
  const hit = TABLE_LAYOUT_CACHE.get(node);
  if (hit && hit.g === getMetricsGeneration() && hit.w === contentWidth) return hit.layout;
  const layout = tableRowLayout(node, contentWidth);
  TABLE_LAYOUT_CACHE.set(node, { g: getMetricsGeneration(), w: contentWidth, layout });
  return layout;
}

/**
 * Measure a single block node's height in CSS pixels using Pretext.
 *
 * R-b: styles come from the LIVE cascade (probed node types), the block's
 * own attrs (`lineHeight`) and its inline `fontSize` marks (dominant size â€”
 * exact per-run measurement lands with v2b). Composite elements
 * (styled_box, figure, image) are measured structurally from their attrs.
 * A table is measured from its own grid, row by row (`measureTable`); lists
 * keep a deliberate simplification. What matters is that
 * the decision is consistent, follows the document, and does not depend on
 * the browser having laid out the page already.
 */
export function measureBlock(node: PMNode | null | undefined, margins?: PageMargins): BlockMetrics {  if (!node) {
    return { heightPx: metrics().body.linePx, lineCount: 1 };
  }
  const contentWidth = margins ? getContentWidth(margins) : CONTENT_WIDTH_PX;
  const element = elementTypeOf(node);
  if (element) {
    switch (element.kind) {
      case "styled_box":
        return measureBoxNode(node, contentWidth);
      case "figure":
        return measureFigureNode(node, contentWidth);
      case "image":
        return measureImageNode(node);
      case "shape":
        return measureShapeNode(node);
      case "bubble":
        return measureBubbleNode(node);
      default:
        return assertNeverKind(element.kind);
    }
  }
  // R-b/v2b: paragraphs and headings are measured through the line model
  // (hard breaks split runs, mixed styles measure word by word). A table's title
  // and note are small paragraphs (12px in the stylesheet), so they are measured
  // with the caption's metrics, not the body's.
  if (node.type.name === "paragraph" || node.type.name === "heading") {
    const base = node.attrs?.tableCaption ? metrics().caption : baseMetricsFor(node);
    return measureParagraph(node, contentWidth, base);
  }
  // A table is measured from its own grid: rows, cells, padding and borders.
  if (node.type.name === "table") {
    return measureTable(node, contentWidth);
  }
  return measureTextBlock(node, contentWidth);
}

/**
 * Line-start offsets of a text block, for the callers that need to know WHICH
 * CHARACTER a line begins at without measuring the live page.
 *
 * The screen's wrap band cannot ask the browser which line a picture sits on:
 * once a float is published the paragraph reports merged rectangles instead of
 * lines, and reading them back feeds the previous pass into the next
 * measurement. The font metrics here are the same ones the `R-b` probe keeps in
 * step with the DOM (`syncEditorMetricsFromDom`), so the line the screen picks
 * is the line the paper picks.
 */
export function blockLineStartOffsets(
  node: PMNode,
  contentWidth: number,
): number[] | null {
  if (node.type.name !== "paragraph" && node.type.name !== "heading") return null;
  const { ind, widthAt } = paragraphLineWidths(node, contentWidth);
  if (ind.first !== 0 || hasTabs(node) || hasField(node) || hasDropCap(node)) {
    // the first line is not as wide as the others, or a tab moves the pen,
    // or a field's text must be placed character by character:
    // walk the block line by line
    const base = baseMetricsFor(node);
    const lines = mixedParagraphLines(node, widthAt, base);
    return lines.map((l) => l.off);
  }
  return paragraphLineOffsets(node, contentWidth, baseMetricsFor(node));
}


/** Measure a text string at an explicit width with an explicit style. */
function measureTextHeight(
  text: string,
  contentWidth: number,
  font: string,
  lineHeight: number,
): BlockMetrics {
  if (!text.trim()) {
    return { heightPx: lineHeight, lineCount: 1 };
  }
  try {
    const prepared = prepare(text, font, WS_OPTIONS);
    const result = layout(prepared, contentWidth, lineHeight);
    const lineCount = Math.max(1, result.lineCount ?? Math.ceil(result.height / lineHeight));
    return { heightPx: result.height, lineCount };
  } catch {
    const charPerLine = 70;
    const lineCount = Math.max(1, Math.ceil(text.length / charPerLine));
    return { heightPx: lineCount * lineHeight, lineCount };
  }
}

/**
 * Measure a text block at an explicit content width. R-b: the style is
 * resolved from the block itself â€” node type cascade base (body/heading/
 * code), its `lineHeight` attr, its dominant inline size â€” unless an
 * explicit style is passed (caption strips measure at 12px italic).
 */
function measureTextBlock(
  node: PMNode,
  contentWidth: number,
  explicit?: TextMetrics,
): BlockMetrics {
  const style = explicit ?? textStyleFor(node, baseMetricsFor(node));
  return measureTextHeight(node.textContent || "", contentWidth, style.font, style.linePx);
}

/**
 * Caption vertical paddings (attrs shared by `image` and `figure`, clamped
 * exactly like the NodeViews do: 0..60 px).
 */
function captionPaddings(node: PMNode): { top: number; bottom: number } {
  const rawTop = Number(node.attrs.captionPadTop);
  const rawBottom = Number(node.attrs.captionPadBottom);
  const top = isFinite(rawTop) ? Math.max(0, Math.min(60, rawTop)) : 0;
  const bottom = isFinite(rawBottom) ? Math.max(0, Math.min(60, rawBottom)) : 0;
  return { top, bottom };
}

const BOX_PADDING_X_PX = 32; // 16px left + 16px right
const BOX_PADDING_Y_PX = 28; // 14px top + 14px bottom

/**
 * styled_box: inner lines at the box's inner width + vertical paddings and
 * borders (contract "Interazione con la paginazione Cassie").
 */
function measureBoxNode(node: PMNode, contentWidth: number): BlockMetrics {
  const style = normalizeBoxStyle(node.attrs as Record<string, unknown>);
  const outerWidth = style.widthPx ?? contentWidth;
  const borders = style.borderWidth > 0 && style.borderStyle !== "none" ? style.borderWidth * 2 : 0;
  const innerWidth = Math.max(120, outerWidth - BOX_PADDING_X_PX - borders);
  let height = BOX_PADDING_Y_PX + borders;
  let lines = 0;
  node.forEach((child) => {
    const m = child.type.name === "paragraph"
      ? measureParagraph(child, innerWidth, metrics().body)
      : measureTextBlock(child, innerWidth);
    height += m.heightPx;
    lines += m.lineCount;
  });
  if (lines === 0) {
    height += metrics().body.linePx;
    lines = 1;
  }
  return { heightPx: height, lineCount: lines };
}

const FALLBACK_IMAGE_HEIGHT_PX = 220;

/**
 * image (F1.1): the block's vertical footprint is the photo height from the
 * stored attrs (set at insertion and on resize; the NodeView also self-heals
 * missing sizes by persisting the natural ones). Rotation is a CSS transform: the layout box â€”
 * the space subsequent blocks actually see â€” is always the unrotated one, so
 * rotation does NOT change the measured height.
 */
function measureImageNode(node: PMNode): BlockMetrics {
  const h = Number(node.attrs.height);
  const imageHeight = isFinite(h) && h > 0 ? h : FALLBACK_IMAGE_HEIGHT_PX;
  return { heightPx: imageHeight, lineCount: Math.ceil(imageHeight / metrics().body.linePx) };
}

/**
 * shape: the box HUGS the drawing (§6), so the footprint is the box's own
 * height - the stroke's for a line, the head's for an arrow. Rotation is a CSS
 * transform and does not change the layout box, exactly as for the photo.
 */
function measureShapeNode(node: PMNode): BlockMetrics {
  const box = shapeBoxSize(node.attrs as Record<string, unknown>);
  return { heightPx: Math.max(1, box.height), lineCount: 1 };
}

/**
 * bubble: the body's box is the author's (width and height from the attrs),
 * exactly like a shape's. The text inside does not move the balloon: if it
 * outgrows it, that is the document's choice. The block's footprint is the body
 * alone — the tail is a drawing that leaves the box.
 */
function measureBubbleNode(node: PMNode): BlockMetrics {
  const params = normalizeBubbleParams(node.attrs as Record<string, unknown>);
  return { heightPx: Math.max(1, params.height), lineCount: 1 };
}

/** The balloon's geometry for the markup, from the same numbers the view uses. */
export function bubbleLayoutOf(node: PMNode): BubbleLayout {
  return bubbleLayout(normalizeBubbleParams(node.attrs as Record<string, unknown>));
}

/**
 * figure (Phase 1 G3, refactor 2026-08-29; caption metrics fixed in F1.1):
 * the photo is carried as node attrs and the caption is real text content.
 * Height = photo height (from the stored attrs; documented fallback when
 * missing) + gap + caption block (12px italic lines + vertical paddings).
 * While the aspect is locked the rendered photo keeps its ratio, so the
 * stored height attr is the authoritative value.
 */
function measureFigureNode(node: PMNode, contentWidth: number): BlockMetrics {
  const rawGap = Number(node.attrs.captionGap);
  const gap = isFinite(rawGap) ? Math.max(0, Math.min(120, rawGap)) : 0;

  const w = Number(node.attrs.width);
  const h = Number(node.attrs.height);
  const imageWidth = isFinite(w) && w > 0 ? w : contentWidth;
  const imageHeight = isFinite(h) && h > 0 ? h : FALLBACK_IMAGE_HEIGHT_PX;

  // Caption spans the figure width (= the photo width, capped to the column).
  const captionWidth = Math.max(120, Math.min(imageWidth, contentWidth));
  let captionHeight = 0;
  let captionLines = 0;
  node.forEach((child) => {
    const m = child.type.name === "paragraph"
      ? measureParagraph(child, captionWidth, metrics().caption)
      : measureTextBlock(child, captionWidth, textStyleFor(child, metrics().caption));
    captionHeight += m.heightPx;
    captionLines += m.lineCount;
  });
  if (captionLines === 0) {
    captionHeight += textStyleFor(node, metrics().caption).linePx;
    captionLines = 1;
  }
  const pad = captionPaddings(node);
  captionHeight += pad.top + pad.bottom;

  const height = imageHeight + gap + captionHeight;
  return { heightPx: height, lineCount: Math.ceil(height / metrics().body.linePx) };
}

/**
 * Get per-line information for a block. Used by mid-paragraph features.
 * R-b: line height and font follow the block's own style resolution.
 */
export function getBlockLines(node: PMNode | null | undefined, margins?: PageMargins): LineInfo {
  const style = node ? textStyleFor(node, baseMetricsFor(node)) : metrics().body;
  if (!node) {
    return { heightPx: style.linePx, lines: [], fullText: "" };
  }
  const text = node.textContent || "";
  if (!text.trim()) {
    return { heightPx: style.linePx, lines: [], fullText: text };
  }
  const contentWidth = margins ? getContentWidth(margins) : CONTENT_WIDTH_PX;
  try {
    const prepared = prepareWithSegments(text, style.font, WS_OPTIONS);
    const result = layoutWithLines(prepared, contentWidth, style.linePx);
    const lines = (result.lines ?? []).map((l: { text: string }) => l.text);
    return { heightPx: result.height, lines, fullText: text };
  } catch {
    return { heightPx: style.linePx, lines: [], fullText: text };
  }
}

export interface PageBreakAt {
  pos: number;
  pageNumber: number;
  /** True when the break falls INSIDE a paragraph (mid-paragraph split). */
  midParagraph?: boolean;
  /** True when the break falls between two rows of a table. */
  inTable?: boolean;
}

/**
 * Where a free element is DRAWN, in the same flow-y axis the calculator uses
 * internally (contract §6: one source for screen, print and the bench).
 * `page` is the page holding the element's middle, not the page of the block
 * it hangs from: a picture dropped into the white space below the last line of
 * page 2 belongs to page 3, because that is where it covers and is covered.
 */
export interface FreeGeometry {
  pos: number;
  page: number;
  /** Flow y of the element's top edge. */
  top: number;
  /** Flow y of the block the element is anchored to. */
  anchorTop: number;
  /** Measured height of the element itself (0 when it cannot be measured). */
  heightPx: number;
  level: number;
  /**
   * F3.2b: the band it claims from the text, or null when it wraps nothing
   * (wrap off, no measured size, or it covers the column). `top` above and
   * `topPx` here are different numbers: `topPx` is measured from the anchor and
   * is the one a screen spacer and a print spacer both position themselves by.
   */
  band: FreeBandInput | null;
}

export interface PaginationCalculation {
  breaks: PageBreakAt[];
  totalPages: number;
  freeGeometry: FreeGeometry[];
}

/**
 * F1.2 / R-b: mid-paragraph splitting.
 *
 * Top-level `paragraph` nodes whose inline content is text and/or HARD
 * BREAKS are splittable. Position mapping is exact: offsets are relative to
 * the paragraph's content start (blockStart + 1 + offset); a hard break
 * consumes one position and starts a fresh visual line, so each run between
 * breaks is laid out independently from the left edge. Anything else keeps
 * the all-or-nothing placement (still counted for the pages it occupies).
 *
 * Line starts come from the fragment cursor mapping (see
 * `lineStartOffsets`): exact, no string guessing, no silent give-up.
 */
const MIN_LINES_PER_PAGE_FRAGMENT = 2; // widow/orphan guard (Word-style minimum)

/** Cumulative character start of every prepared segment, plus the total at the end. */
function segmentStarts(segments: string[]): number[] {
  const starts: number[] = new Array(segments.length + 1);
  starts[0] = 0;
  for (let i = 0; i < segments.length; i++) {
    starts[i + 1] = starts[i] + (segments[i]?.length ?? 0);
  }
  return starts;
}

function hasHardBreak(node: PMNode): boolean {
  let found = false;
  node.forEach((child) => {
    if (!child.isText && child.type.name === "hard_break") found = true;
  });
  return found;
}

function isSplittableParagraph(node: PMNode): boolean {
  if (node.type.name !== "paragraph") return false;
  let ok = node.textContent.trim().length > 0;
  node.forEach((child) => {
    if (!child.isText && child.type.name !== "hard_break") ok = false;
  });
  return ok;
}

/**
 * EXACT line-start offsets for a run of text, derived from the prepared
 * fragments themselves (layoutWithLines): fragment k of the source begins
 * at sum(lengths of fragments 0..k-1), so a line starts exactly where its
 * FIRST fragment starts. Whitespace swallowed at a break cannot desync the
 * mapping â€” there is no string guessing and no silent give-up path.
 * Returns null only when the text cannot be measured at all.
 */
export function lineStartOffsets(
  text: string,
  contentWidth: number,
  style: TextMetrics = metrics().body,
): number[] | null {
  try {
    const prepared = prepareWithSegments(text, style.font, WS_OPTIONS);
    const result = layoutWithLines(prepared, contentWidth, style.linePx);
    const lines = result.lines;
    if (!lines || lines.length < 2) return null;
    const segments: string[] | undefined = (prepared as unknown as { segments?: string[] }).segments;
    if (!segments) return null;
    const segStart = segmentStarts(segments);
    const offsets: number[] = [];
    for (const line of lines as { start: { segmentIndex: number; graphemeIndex: number } }[]) {
      // A line may start inside a fragment (a long word broken): cursorOffsetOf
      // advances by graphemes; normalizeCut snaps to a word start and never
      // cuts inside whitespace (trailing whitespace hangs at line end).
      const off = normalizeCut(
        text,
        cursorOffsetOf(text, segments, segStart, line.start.segmentIndex, line.start.graphemeIndex),
      );
      // Keep line starts strictly increasing (two snapped lines sharing a
      // word start collapse into one).
      if (offsets.length && off <= offsets[offsets.length - 1]) continue;
      if (!offsets.length && off <= 0) {
        offsets.push(0); // line 0 anchor
        continue;
      }
      offsets.push(off);
    }
    return offsets;
  } catch {
    return null;
  }
}

/**
 * Line starts (PM offsets relative to the paragraph content start) across
 * hard-break-separated runs. Each run wraps independently from the left
 * edge; an empty run still renders one line.
 */
function paragraphLineOffsets(node: PMNode, contentWidth: number, style: TextMetrics): number[] {
  // E2: left/right indents shorten every line (the first-line indent never
  // reaches this lane: such paragraphs are measured line by line).
  const ind = lineIndentOf(node);
  contentWidth = Math.max(MIN_LINE_WIDTH_PX, contentWidth - ind.left - ind.right);
  const out: number[] = [];
  let runText = "";
  let runPmStart = 0;
  let pm = 0;
  const emitRun = () => {
    const starts = runText ? lineStartOffsets(runText, contentWidth, style) : null;
    if (starts) {
      for (const s of starts) out.push(runPmStart + s);
    } else {
      out.push(runPmStart); // empty or single-line run = one line
    }
    runText = "";
  };
  node.forEach((child) => {
    if (child.isText) {
      runText += child.text || "";
      pm += child.nodeSize;
    } else {
      emitRun();
      pm += child.nodeSize; // hard_break: size 1, contributes no text
      runPmStart = pm;
    }
  });
  emitRun();
  const clean: number[] = [];
  for (const o of out) {
    if (!clean.length || o > clean[clean.length - 1]) clean.push(o);
  }
  return clean;
}

// ---------------------------------------------------------------------------
// F1.3: float-aware page accounting.
//
// A wrapped image/figure (attrs.wrap + align left/right) renders as a CSS
// float: it does NOT advance the flow; text lines that overlap its vertical
// span are shorter by its width. The calculator models exactly that: floats
// keep absolute spans [y0,y1) on a shared global-y axis and every text line
// is measured at the width available at ITS height. Without floats the
// arithmetic reduces to the previous floor(space/line) model by
// construction, so no-float behaviour is unchanged.
// ---------------------------------------------------------------------------

function spacingFor(node: PMNode): BlockSpacing {
  // E1: the node's own before/after (pt) beats the probed base; null keeps it.
  // The walk's model (Math.max collapse, before at a page top) is unchanged.
  return spacingOverride(node, baseSpacingFor(node));
}

function baseSpacingFor(node: PMNode): BlockSpacing {
  const sp = metrics().spacing;
  // Elements take their row from the table: one fact, one place (TT).
  const element = elementTypeOf(node);
  if (element) return sp[element.spacingKey];
  switch (node.type.name) {
    case "paragraph": return sp.paragraph;
    case "heading": {
      const level = Number(node.attrs.level);
      const per = sp.headings && Number.isFinite(level)
        ? sp.headings[Math.min(6, Math.max(1, level)) - 1]
        : undefined;
      return per ?? sp.heading;
    }
    case "code_block": return sp.code;
    // The stylesheet gives a table `margin: 1em 0`: 1em is the body size, and
    // the probe has no entry for a table (it measures text, not grids).
    case "table": {
      const em = metrics().body.sizePx;
      return { beforePx: em, afterPx: em };
    }
    default: return sp.other;
  }
}

/** E2: the width a line of this node may use at absolute height yAbs.
 *  The indent moves the line's start; a float intrudes only for the part
 *  that reaches past it (a left indent can clear a left float entirely).
 *  `firstLine` carries the signed first-line indent. */
function indentedWidthAt(
  node: PMNode,
  set: ObstacleSet,
  columnWidth: number,
  yAbs: number,
  firstLine: boolean,
): number {
  const ind = lineIndentOf(node);
  if (ind.left === 0 && ind.right === 0 && ind.first === 0) return set.widthAt(yAbs);
  const start = ind.left + (firstLine ? ind.first : 0);
  const sides = set.sidesAt(yAbs);
  const avail = columnWidth - ind.right - start
    - Math.max(0, sides.left - start) - Math.max(0, sides.right - ind.right);
  return Math.max(MIN_LINE_WIDTH_PX, avail);
}

function floatSpecOf(node: PMNode): { side: "left" | "right"; widthPx: number } | null {
  if (!isWrapping(textConditionOf(node))) return null;
  // U3: every element in the type table joins the same float rule (TT).
  if (!elementTypeOf(node)) return null;
  const align = String(node.attrs.align ?? "");
  if (align !== "left" && align !== "right") return null;
  // ONE definition of the element's own width, shared with the free bands.
  const w = freeElementWidth(node);
  if (w === null) return null;
  // Frame and shadow reach beyond the photo: the text must keep clear of them
  // too (T1.4), and that sum is the same one the node views paint with - one
  // function, `floatGapPx`, instead of the formula written out here.
  const gap = floatGapPx(node.attrs as Record<string, unknown>, node.type.name);
  return { side: align, widthPx: w + gap };
}

/** Normalise a raw line-start to a word start (never inside whitespace). */
function normalizeCut(text: string, raw: number): number {
  let off = raw;
  while (off < text.length && /\s/.test(text[off])) off++;
  if (off > 0 && off < text.length && !/\s/.test(text[off - 1])) {
    let b = off;
    while (b > 0 && !/\s/.test(text[b - 1])) b--;
    off = b;
    while (off < text.length && /\s/.test(text[off])) off++;
  }
  return off;
}

function cursorOffsetOf(
  text: string,
  segments: string[],
  segStart: number[],
  segmentIndex: number,
  graphemeIndex: number,
): number {
  let off = segStart[Math.min(segmentIndex, segments.length)] ?? text.length;
  if (graphemeIndex > 0 && segments[segmentIndex]) {
    let g = 0;
    for (const gr of LINE_START_GRAPHEMES.segment(segments[segmentIndex])) {
      if (g++ >= graphemeIndex) break;
      off += gr.segment.length;
    }
  }
  return off;
}

interface LaidLine { off: number; y: number; h: number; }

/**
 * Le righe di un paragrafo accanto a una foto si possono riusare.
 *
 * La forma delle righe dipende solo da CHE COSA c'e' attorno al paragrafo,
 * espresso relativamente al suo inizio: se scrivi altrove, paragrafo e figure
 * si spostano insieme e il profilo relativo non cambia, quindi le spezzature
 * sono identiche. Il profilo e' l'elenco degli ostacoli (foto e strisce solide)
 * che stanno dal paragrafo in giu', con le altezze misurate a partire dal
 * paragrafo stesso. Se coincide, si riusa; altrimenti si rifa'.
 *
 * Profilo del 26-10: le righe attorno alle foto erano 1.140 ms su sei battute,
 * il pezzo singolo piu' caro del tasto.
 */
interface ShapedLines {
  key: string;
  /** Le righe con y relativa all'inizio del paragrafo. */
  lines: LaidLine[];
}
const SHAPED_CACHE = new WeakMap<PMNode, ShapedLines>();

function floatProfile(
  obstacles: readonly Obstacle[],
  strips: readonly SolidStrip[],
  startY: number,
  columnWidth: number,
  extra: string,
): string {
  // FNV-1a a 32 bit: una chiave numerica invece di una stringa da centinaia di
  // pezzi. Il profilo del 26-10 contava 63 ms su sei battute solo per costruire
  // le stringhe del profilo.
  let h = 2166136261;
  const mix = (n: number): void => {
    h ^= n | 0;
    h = Math.imul(h, 16777619);
  };
  mix(columnWidth);
  for (let i = 0; i < extra.length; i++) mix(extra.charCodeAt(i));
  for (const o of obstacles) {
    if (o.y1 <= startY - 1) continue;
    mix(Math.round(o.y0 - startY));
    mix(Math.round(o.y1 - startY));
    mix(o.side === "left" ? 1 : 2);
    mix(o.widthPx);
  }
  for (const z of strips) {
    if (z.y1 <= startY - 1) continue;
    mix(3);
    mix(Math.round(z.y0 - startY));
    mix(Math.round(z.y1 - startY));
  }
  return String(h >>> 0);
}

/**
 * Lay out one text run line by line (layoutNextLine: width may change per
 * line), tracking absolute y through float-affected widths.
 */
function walkRunLines(
  text: string,
  style: TextMetrics,
  startY: number,
  widthAt: (y: number) => number,
): LaidLine[] {
  const out: LaidLine[] = [];
  try {
    const prepared = prepareWithSegments(text, style.font, WS_OPTIONS);
    const segments = (prepared as unknown as { segments?: string[] }).segments;
    if (!segments || !text.trim()) return [{ off: 0, y: startY, h: style.linePx }];
    const segStart = segmentStarts(segments);
    let cursor = { segmentIndex: 0, graphemeIndex: 0 };
    let y = startY;
    for (let i = 0; i < 20000; i++) {
      const ln = layoutNextLine(prepared, cursor, widthAt(y));
      if (!ln) break;
      out.push({
        off: normalizeCut(text, cursorOffsetOf(text, segments, segStart, ln.start.segmentIndex, ln.start.graphemeIndex)),
        y,
        h: style.linePx,
      });
      cursor = ln.end;
      y += style.linePx;
    }
  } catch {
    // whatever was collected stands
  }
  if (!out.length) out.push({ off: 0, y: startY, h: style.linePx });
  return out;
}

/**
 * All visual lines of a splittable paragraph (runs split at hard breaks),
 * laid out with float-aware widths from absolute startY. Offsets are
 * relative to the paragraph content start.
 */
function walkParagraphLines(
  node: PMNode,
  style: TextMetrics,
  startY: number,
  widthAt: (y: number) => number,
): LaidLine[] {
  const all: LaidLine[] = [];
  let runText = "";
  let runPmStart = 0;
  let pm = 0;
  let y = startY;
  const emitRun = () => {
    if (!runText.trim()) {
      all.push({ off: runPmStart, y, h: style.linePx });
      y += style.linePx;
      runText = "";
      return;
    }
    const lines = walkRunLines(runText, style, y, widthAt);
    for (const l of lines) all.push({ off: runPmStart + l.off, y: l.y, h: l.h });
    y = lines[lines.length - 1].y + style.linePx;
    runText = "";
  };
  node.forEach((child) => {
    if (child.isText) {
      runText += child.text || "";
      pm += child.nodeSize;
    } else {
      emitRun();
      pm += child.nodeSize;
      runPmStart = pm;
    }
  });
  emitRun();
  const clean: LaidLine[] = [];
  for (const l of all) {
    if (clean.length && l.off <= clean[clean.length - 1].off) continue;
    clean.push(l);
  }
  return clean;
}

// ---------------------------------------------------------------------------
// F1.4: incremental measurement cache.
//
// ProseMirror nodes are persistent: an edit rebuilds only the touched block
// (and its ancestors), every other top-level block keeps its object identity.
// So a block's OWN layout (height, uniform line starts, mixed-style lines at
// full width) can be cached per node and reused as long as the probed styles
// and the content width are unchanged â€” page arithmetic then re-runs over
// cheap cached numbers on every keystroke, while text shaping runs ONLY on
// blocks that actually changed. Float-overlapping lines are NOT cached:
// their widths depend on absolute float bands, so those blocks keep being
// measured fresh (translation-invariance would not hold).
// ---------------------------------------------------------------------------

interface CachedLayout {
  /** metrics generation + content width the entry was computed with */
  g: number;
  w: number;
  splittable: boolean;
  heightPx: number;
  /** resolved style for splittable paragraphs (uniform; first-child fallback) */
  style: TextMetrics;
  mixed: boolean;
  /** uniform line starts relative to content start (full width); lazy */
  relOffsets: number[] | null;
  /** mixed-style relative lines (full width); null until computed */
  relMixed: LaidLine[] | null;
}

const LAYOUT_CACHE = new WeakMap<PMNode, CachedLayout>();

function computeLayout(node: PMNode, margins: PageMargins | undefined, contentWidth: number): CachedLayout {
  const base = baseMetricsFor(node);
  const e: CachedLayout = {
    g: getMetricsGeneration(), w: contentWidth, splittable: false,
    heightPx: 0, style: base, mixed: false, relOffsets: null, relMixed: null,
  };
  if (!isSplittableParagraph(node)) {
    e.heightPx = measureBlock(node, margins).heightPx;
    return e;
  }
  e.splittable = true;
  const ps = paragraphStyle(node, base);
  e.style = ps.style;
  e.mixed = ps.mixed;
  // E2: a first-line indent makes the first line wider/narrower than the
  // rest — the uniform lanes would miscount it, so it joins the mixed lane.
  // E3: same for a tabulation, whose advance depends on the stop it lands on.
  const { ind, width, widthAt } = paragraphLineWidths(node, contentWidth);
  if (ps.mixed || ind.first !== 0 || hasTabs(node) || hasField(node) || hasDropCap(node)) {
    e.mixed = true;
    const lines = mixedParagraphLines(node, widthAt, base);
    e.relMixed = lines;
    const last = lines[lines.length - 1];
    e.heightPx = last.y + last.h;
  } else if (hasHardBreak(node)) {
    e.relOffsets = paragraphLineOffsets(node, width, ps.style);
    e.heightPx = Math.max(1, e.relOffsets.length) * ps.style.linePx;
  } else {
    e.heightPx = measureTextBlock(node, width, ps.style).heightPx;
  }
  return e;
}

function cachedMeasure(node: PMNode, margins: PageMargins | undefined, contentWidth: number): CachedLayout {
  const hit = LAYOUT_CACHE.get(node);
  if (hit && hit.g === getMetricsGeneration() && hit.w === contentWidth) return hit;
  const made = computeLayout(node, margins, contentWidth);
  LAYOUT_CACHE.set(node, made);
  return made;
}

function ensureRelOffsets(e: CachedLayout, node: PMNode, contentWidth: number): number[] {
  if (!e.relOffsets) e.relOffsets = paragraphLineOffsets(node, contentWidth, e.style);
  return e.relOffsets;
}

/**
 * Lines of a splittable paragraph at absolute flow position `sy`, shaped at
 * the width the obstacles leave at each line. A float profile hit reuses the
 * shaped lines relative to the paragraph; otherwise they are shaped fresh and
 * cached. `e.relMixed` covers the mixed lane without any overlapping float.
 */
function shapedLinesFor(
  node: PMNode,
  e: CachedLayout,
  sy: number,
  contentWidth: number,
  obstacles: readonly Obstacle[],
  obstacleSet: ObstacleSet,
): LaidLine[] {
  const heightPx = e.heightPx;
  const style = e.style;
  if (e.mixed) {
    if (e.relMixed && !obstacleSet.overlaps(sy, sy + heightPx)) {
      return e.relMixed.map((l) => ({ off: l.off, y: sy + l.y, h: l.h }));
    }
    const key = floatProfile(obstacles, obstacleSet.solid, sy, contentWidth,
      `m:${style.font}:${style.linePx}`);
    const hit = SHAPED_CACHE.get(node);
    if (hit && hit.key === key) {
      return hit.lines.map((l) => ({ off: l.off, y: sy + l.y, h: l.h }));
    }
    const rel = mixedParagraphLines(
      node,
      (relY) => indentedWidthAt(node, obstacleSet, contentWidth, sy + relY, relY === 0),
      baseMetricsFor(node),
    );
    SHAPED_CACHE.set(node, { key, lines: rel.map((l) => ({ off: l.off, y: l.y, h: l.h })) });
    return rel.map((l) => ({ ...l, y: sy + l.y }));
  }
  const key = floatProfile(obstacles, obstacleSet.solid, sy, contentWidth,
    `u:${style.font}:${style.linePx}`);
  const hit = SHAPED_CACHE.get(node);
  if (hit && hit.key === key) {
    return hit.lines.map((l) => ({ off: l.off, y: sy + l.y, h: l.h }));
  }
  const rel = walkParagraphLines(
    node, style, 0,
    (relY) => indentedWidthAt(node, obstacleSet, contentWidth, sy + relY, relY === 0),
  );
  SHAPED_CACHE.set(node, { key, lines: rel.map((l) => ({ off: l.off, y: l.y, h: l.h })) });
  return rel.map((l) => ({ off: l.off, y: sy + l.y, h: l.h }));
}

/**
 * Walk the top-level children of the document on a global-y axis and
 * decide where to insert page breaks (F1.2 splits, F1.3 floats, R-b
 * styles, F1.4 incremental cache). See the block comment above for the model.
 *
 * MEMOISED (F3.2b): more than one plugin needs the same calculation on the same
 * keystroke - the page dividers, the free-element wrap bands, the layers window
 * and, on demand, the print sheets. The result is shared read-only, and the key
 * is everything the walk depends on: the document object identity (the F1.4
 * cache already invalidates per node), the metrics generation the DOM probe
 * bumps on a style change, and the four margin numbers.
 */
let calcMemo: {
  doc: PMNode;
  gen: number;
  width: number;
  height: number;
  marginKey: string;
  result: PaginationCalculation;
} | null = null;

export function calculatePageBreaks(doc: PMNode, margins?: PageMargins): PaginationCalculation {
  const contentHeight = margins ? getContentHeight(margins) : CONTENT_HEIGHT_PX;
  const contentWidth = margins ? getContentWidth(margins) : CONTENT_WIDTH_PX;
  const marginKey = margins
    ? `${margins.top}/${margins.right}/${margins.bottom}/${margins.left}`
    : "default";
  const memo = calcMemo;
  if (
    memo &&
    memo.doc === doc &&
    memo.gen === getMetricsGeneration() &&
    memo.width === contentWidth &&
    memo.height === contentHeight &&
    memo.marginKey === marginKey
  ) {
    return memo.result;
  }
  const first = computePageBreaks(doc, margins, []);
  const finish = (run: CalcRun): PaginationCalculation => {
    const { bands: _bands, ...publicResult } = run;
    calcMemo = { doc, gen: getMetricsGeneration(), width: contentWidth, height: contentHeight, marginKey, result: publicResult };
    return publicResult;
  };
  if (first.bands.length === 0) return finish(first); // no wrapping free element: one walk

  // The rectangles depend on where the anchors ended up, and the anchors ended
  // up where the text broke around those rectangles. The first pass answered
  // "where is the text without any band"; feed its rectangles back in and the
  // second pass answers the real question. A third pass confirms: if the
  // rectangles stop moving, the answer is stable, and the last run is the one
  // whose page breaks and bands agree with each other.
  let bands = first.bands;
  let run = first;
  for (let pass = 0; pass < 3; pass++) {
    run = computePageBreaks(doc, margins, bands);
    if (sameBands(run.bands, bands)) return finish(run);
    bands = run.bands;
  }
  return finish(run);
}

/** Did any band move, between one pass and the next? */
function sameBands(a: FreeBandInput[], b: FreeBandInput[]): boolean {
  if (a.length !== b.length) return false;
  const byPos = new Map(a.map((x) => [x.pos, x]));
  for (const x of b) {
    const y = byPos.get(x.pos);
    if (!y) return false;
    if (y.side !== x.side || y.widthPx !== x.widthPx || y.full !== x.full) return false;
    if (Math.abs(y.y0 - x.y0) > 0.5 || Math.abs(y.y1 - x.y1) > 0.5) return false;
  }
  return true;
}

/**
 * F3.2c: one free element's band, positioned on the flow axis by the PREVIOUS
 * pass, plus where its spacer must go.
 *
 * `spacerPos` is the top-level block whose lines the band starts shortening -
 * the first block its rectangle crosses, which is NOT necessarily the element's
 * anchor (contract §13 rev. 2026-09-07: the anchor gives coordinates, nothing
 * else). `spacerTop` is where the invisible float begins, and the screen and
 * the print sheets position themselves by it.
 */
export interface FreeBandInput extends FreeWrapBand {
  pos: number;
  /**
   * Document position INSIDE the text, at the start of the first line the band
   * touches, and the flow y of that line. Print puts its float there - never in
   * front of the block with a `margin-top`, because a float narrows the lines
   * from its margin box and that leaves a column of narrowed text above the
   * picture (the defect of the rejected F3.2c delivery, on paper as on screen).
   */
  insertPos: number | null;
  lineTop: number;
  /**
   * True for an Unwrapped free element: the band claims the WHOLE width, so no
   * line lives beside it (the text resumes under it). It is booked as a solid
   * strip, not as a sided obstacle.
   */
  full: boolean;
}

/** A pass of the walk: the public result plus the bands the NEXT pass should use. */
interface CalcRun extends PaginationCalculation {
  bands: FreeBandInput[];
}

function computePageBreaks(doc: PMNode, margins: PageMargins | undefined, bands: FreeBandInput[]): CalcRun {
  const contentHeight = margins ? getContentHeight(margins) : CONTENT_HEIGHT_PX;
  const contentWidth = margins ? getContentWidth(margins) : CONTENT_WIDTH_PX;
  const breaks: PageBreakAt[] = [];
  const freeGeometry: FreeGeometry[] = [];
  // Every claim on the column, in one set: floats already in the flow and the
  // bands the free elements claim. The width of a line at a height, the
  // unwritable strips and the queueing of a new float all come from here.
  const obstacles: Obstacle[] = [];
  // The bands claimed by the free elements, kept as their own list: they are
  // the only claims that may pair up into an unwritable strip (see
  // `ObstacleSet`). The wrapped images of the flow shorten lines but never
  // make a height unwritable, which is how the page count has always worked.
  const bandObstacles: Obstacle[] = [];
  // Unwrapped free elements: strips where no line fits at all, stated directly.
  const fullStrips: SolidStrip[] = [];
  let obstacleSet = new ObstacleSet(contentWidth, obstacles, bandObstacles, fullStrips);
  const sideBottom: Record<ObstacleSide, number> = { left: 0, right: 0 };
  let y = 0; // absolute flow height (bottom of last placed box, no trailing gap)
  let pendingAfter = 0; // margin-bottom of the previous in-flow block (collapses)
  // Top of the last ANCHOR block (free-layout.ts), settled one step late, at
  // the start of the next block, so a block moved to the following page reports
  // the top it really ended up with. It is only used to say WHERE the free
  // element is drawn - the wrap itself ignores it (contract §13 rev. 2026-09-07).
  // The REAL top, taken from the layout lanes: deriving it from the measured
  // height was wrong whenever the block's laid height differs from its measure
  // (a wrap band makes the block a line taller), and the free element on paper
  // sank by the difference while the text stayed right (Carlo, 2026-09-13).
  let lastBlockTop = 0;
  let lastBlockWasAnchor = false;
  let anchorTopY = 0;
  let hasAnchor = false;

  const pageOf = (yq: number): number => Math.floor(yq / contentHeight) + 1;
  const pageRemainder = (yq: number): number => contentHeight - (yq % contentHeight);
  const pushBreak = (atPos: number, yTop: number, mid: boolean, inTable = false): void => {
    // UNIFIED LABEL SEMANTICS (F1.4 fix): pageNumber is ALWAYS the page that
    // STARTS after this divider. Mid-paragraph cuts used to carry the page
    // they left, which could equal the number already used by a block-level
    // divider earlier in the list (out-of-order labels, merged-page audits).
    const bp: PageBreakAt = mid
      ? { pos: atPos, pageNumber: pageOf(yTop) + 1, midParagraph: true }
      : { pos: atPos, pageNumber: pageOf(yTop), ...(inTable ? { inTable: true } : {}) };
    // dedup: the same boundary must not be emitted twice (e.g. a gap
    // divider and a whole-block move computed for one and the same cut).
    // Two DIFFERENT boundaries may share a block-start position (an empty
    // page between them is legitimate) and are both kept.
    const prev = breaks[breaks.length - 1];
    if (prev && prev.pos === bp.pos && prev.pageNumber === bp.pageNumber && !!prev.midParagraph === !!bp.midParagraph) return;
    breaks.push(bp);
  };

  // F3.2c: bands arrive ALREADY POSITIONED on the flow axis. They are the
  // drawn rectangles of the free elements, and they are positioned by the
  // caller's previous pass (see the memo loop in `calculatePageBreaks`): the
  // rectangle of an element depends on where its anchor paragraph ended up,
  // and that depends on how the text broke, which depends on the rectangles.
  // Two passes settle it, and a third only confirms.
  const outBands: FreeBandInput[] = [];
  const bandByPos = new Map<number, FreeBandInput>();
  for (const b of bands) bandByPos.set(b.pos, b);
  // The bands arrive ALREADY POSITIONED on the flow axis: they are the drawn
  // rectangles of the free elements, and the width they claim, the unwritable
  // strips and the vertical queueing all come from `ObstacleSet`.
  for (const b of bands) {
    if (b.full) {
      // Unwrapped: no line beside it, the text resumes under it.
      fullStrips.push({ y0: b.y0, y1: b.y1 });
    } else {
      const box: Obstacle = { side: b.side, widthPx: b.widthPx, y0: b.y0, y1: b.y1 };
      bandObstacles.push(box);
      obstacles.push(box);
    }
  }
  obstacleSet = new ObstacleSet(contentWidth, obstacles, bandObstacles, fullStrips);

  /** Bottom of the same-side bands overlapping [y, y+h): a float queues below. */
  const bandQueue = (side: ObstacleSide, y: number, h: number): number => {
    let bottom = 0;
    for (const b of bands) {
      if (b.side === side && b.y0 < y + h && b.y1 > y) bottom = Math.max(bottom, b.y1);
    }
    return bottom;
  };

  /**
   * Does any obstacle overlap the height range [from, to)?
   *
   * Every obstacle, bands of the free elements included: that is what the page
   * walk has always asked here, and narrowing it to the flow floats alone
   * changed which lane the walk took - and silently dropped a page divider
   * (caught by the bench's I5 invariant, not by reading the code).
   */
  const overlapsFloat = (from: number, to: number): boolean => obstacleSet.overlaps(from, to);
  const pushPastSolid = (y: number, lineH: number): number => obstacleSet.pushPastSolid(y, lineH);
  const crossesSolid = (from: number, to: number): boolean => obstacleSet.crossesSolid(from, to);
  // Bands still needing a spacer, and the blocks they will shorten.
  const pendingSpacers = new Map<number, FreeBandInput>();
  for (const b of bands) pendingSpacers.set(b.pos, b);
  /**
   * File a band where it belongs: the first line of the first block it touches.
   * The line comes from the same cached layout the page cuts use, so the float
   * on paper sits at exactly the line the calculator shortened.
   */
  const placeSpacers = (node: PMNode, e: CachedLayout, topOfBlock: number, bottomOfBlock: number, atPos: number): void => {
    for (const b of pendingSpacers.values()) {
      if (b.y1 <= topOfBlock || b.y0 >= bottomOfBlock) continue;
      const spot = bandLineSpot(node, e, b.y0, topOfBlock, atPos);
      b.insertPos = spot.pos;
      b.lineTop = spot.lineTop;
      pendingSpacers.delete(b.pos);
    }
  };

  /** Where the band's first line is, inside this block. */
  const bandLineSpot = (
    node: PMNode, e: CachedLayout, bandTop: number, topOfBlock: number, atPos: number,
  ): { pos: number; lineTop: number } => {
    const fallback = { pos: atPos + 1, lineTop: topOfBlock };
    if (!e.splittable) return fallback;
    if (e.mixed) {
      const rel = e.relMixed ?? mixedParagraphLines(
        node,
        (relY) => indentedWidthAt(node, obstacleSet, contentWidth, topOfBlock + relY, relY === 0),
        baseMetricsFor(node),
      );
      let hit = rel[0];
      for (const l of rel) {
        if (topOfBlock + l.y + l.h <= bandTop) hit = l;
        else break;
      }
      return hit ? { pos: atPos + 1 + hit.off, lineTop: topOfBlock + hit.y } : fallback;
    }
    const offs = ensureRelOffsets(e, node, contentWidth);
    const lh = e.style.linePx;
    if (lh <= 0 || offs.length === 0) return fallback;
    const idx = Math.max(0, Math.min(offs.length - 1, Math.floor((bandTop - topOfBlock) / lh)));
    return { pos: atPos + 1 + offs[idx], lineTop: topOfBlock + idx * lh };
  };

  /** A free element stays out of the flow: its geometry and the band the next pass will use. */
  const recordFreeElement = (node: PMNode, pos: number, anchorTop: number): void => {
    const spec = parseFreeSpec(node.attrs?.free);
    if (!spec) return;
    const h = cachedMeasure(node, margins, contentWidth).heightPx;
    const w = freeElementWidth(node) ?? 0;
    const top = anchorTop + spec.yOff;
    const given = bandByPos.get(pos) ?? null;
    freeGeometry.push({
      pos,
      page: pageOf(top + (h > 0 ? h / 2 : 0)),
      top,
      anchorTop,
      heightPx: h,
      level: zLevelOf(node),
      band: given,
    });
    // The band the NEXT pass will use: same rectangle, but the anchor top
    // is now the one this pass settled on.
    const cond = textConditionOf(node);
    const extent = elementDecorationExtent(node.attrs as Record<string, unknown>, node.type.name);
    // DEFECT 12: the screen had been reserving the PAINTED rectangle since F3.2b,
    // the count and the sheets the stored one. A turned element therefore claimed
    // two different boxes, with line breaks and page numbers disagreeing between the
    // editor and the paper. The element is still POSITIONED by its own box (law L1);
    // only what the text must keep clear follows the turn.
    const rotation = Number(node.attrs?.rotation) || 0;
    // The arrow turns around its tip (L2's one exception); every other
    // element turns around its centre. One pivot function, shared with the
    // screen: `shapeRotationPivot` answers null for "the centre".
    const pivot = shapeRotationPivot(node.attrs as Record<string, unknown>) ?? undefined;
    const painted = paintedBoxOf(w, h, rotation, pivot);
    const paintedTop = top - painted.topShift;
    let next: FreeWrapBand | null = null;
    let full = false;
    if (isWrapping(cond)) {
      next = freeWrapBand({
        column: { left: 0, width: contentWidth },
        spec,
        elementWidthPx: w,
        elementHeightPx: h,
        drawnTop: top,
        wrapOn: true,
        extraClaimPx: extent.x,
        extraHeightPx: extent.y,
        rotationDeg: rotation,
      });
      if (!next && painted.heightPx > 0) {
        // The turned element covers the whole column: no side is left to claim.
        // Saying "nothing reserved" is what let the words run through the picture,
        // so the text goes above and below instead - the promise Unwrapped already
        // makes, and the second half of defect 12.
        next = {
          side: "left",
          widthPx: contentWidth,
          y0: paintedTop,
          y1: paintedTop + painted.heightPx + extent.y,
        };
        full = true;
      }
      // Una fascia che non lascia spazio a una riga NON è una colonna da 120
      // pixel: il browser manda il testo sotto di lei, non accanto. Vale la
      // stessa striscia solida che Unwrapped dichiara, e la fascia resta
      // intera: cambia solo il fatto che nessuna riga le sta di fianco.
      // Senza questo il conto delle pagine impagina righe che il foglio non
      // disegna (B05, Carlo 2026-10-26: il divisorio cadeva a 1181).
      if (next && contentWidth - next.widthPx < MIN_LINE_WIDTH_PX) {
        next = { side: "left", widthPx: contentWidth, y0: next.y0, y1: next.y1 };
        full = true;
      }
    } else if (isUnwrapped(cond) && painted.heightPx > 0) {
      // Unwrapped claims the WHOLE width over its drawn rectangle: the text
      // above stays, the text below resumes under the element.
      next = {
        side: "left",
        widthPx: contentWidth,
        y0: paintedTop,
        y1: paintedTop + painted.heightPx + extent.y,
      };
      full = true;
    }
    if (next) outBands.push({ ...next, pos, insertPos: null, lineTop: next.y0, full });
  };

  // F1.4 boundary-gap fix: the flow can cross a page boundary INSIDE the
  // collapsed margin between two blocks (previous content ends just before
  // the cut line, the gap pushes the next block just past it). No block
  // spans the boundary, so historically no divider was emitted and the
  // pages silently merged (defect present since the first version).
  // Any boundary crossed inside the gap gets a divider at this block.
  const gapBreaksUpTo = (fromY: number, pos: number, topY: number): void => {
    for (let k = Math.max(1, Math.floor(fromY / contentHeight - 1e-6) + 1); k * contentHeight <= topY + 1e-6; k++) {
      pushBreak(pos, k * contentHeight, false);
    }
  };

  /** A table breaks between rows: the rows that fit stay, the rest go on the next sheet. */
  const layTable = (node: PMNode, pos: number, sp: BlockSpacing): void => {
    const layout = cachedTableRowLayout(node, contentWidth);
    const rowCount = layout.heights.length;
    const rowHeight = (index: number): number => layout.borders[index] + layout.heights[index];
    // The head travels to every sheet the table continues on: the copy costs
    // its own top line plus its content, and the row after it keeps its own
    // top line — the copy is drawn above it, in the gap of the page break.
    const headHeight = rowCount > 0 && node.firstChild && isHeaderRow(node.firstChild)
      ? rowHeight(0)
      : 0;
    let tableTop = y + Math.max(pendingAfter, sp.beforePx);
    gapBreaksUpTo(y, pos, tableTop);
    // The table starts on the page where its first row fits; a first row that
    // does not fit moves the whole table down, as an unbreakable block does.
    if (tableTop % contentHeight !== 0 && rowHeight(0) > pageRemainder(tableTop)) {
      const moved = pageOf(tableTop) * contentHeight;
      pushBreak(pos, moved, false);
      tableTop = moved;
      pendingAfter = 0;
    }
    lastBlockTop = tableTop;
    let cursor = tableTop;
    let rowPos = pos + 1;
    for (let index = 0; index < rowCount; index++) {
      const height = rowHeight(index);
      const boundary = (Math.floor(cursor / contentHeight) + 1) * contentHeight;
      // A row that does not fit starts the next page. A row taller than a whole
      // page starts it too, and there it overflows: the one case the paper
      // cannot save, documented.
      if (cursor + height > boundary + 0.01 && cursor % contentHeight !== 0) {
        pushBreak(rowPos, boundary, false, true);
        // The sheet that continues the table starts with the head, redrawn
        // there (pagination-cassie-plugin.ts, `pageBreakRow`).
        cursor = boundary + headHeight;
      }
      cursor += height;
      rowPos += node.child(index).nodeSize;
    }
    y = cursor + layout.borders[rowCount];
    pendingAfter = sp.afterPx;
  };

  /**
   * F1.4 ARITHMETIC LANE: uniform paragraph, no float interference ->
   * cached line offsets + closed-form page-crossing maths. Zero line
   * objects allocated per keystroke; cost is O(pages the paragraph
   * spans), not O(its lines).
   */
  const layUniformLane = (node: PMNode, e: CachedLayout, pos: number, startY: number, sp: BlockSpacing): boolean => {
    if (e.mixed || overlapsFloat(startY, startY + e.heightPx) || crossesSolid(startY, startY + e.heightPx)) return false;
    const offs = ensureRelOffsets(e, node, contentWidth);
    const lh = e.style.linePx;
    const n = offs.length;
    let y0 = startY;
    if (contentHeight - (y0 % contentHeight) < lh * MIN_LINES_PER_PAGE_FRAGMENT) {
      const moved = pageOf(y0) * contentHeight;
      pushBreak(pos, moved, false);
      y = moved;
      pendingAfter = 0; // the previous block's margin stays on the old page
      y0 = y + sp.beforePx;
    }
    let from = 0;
    let boundary = (Math.floor(y0 / contentHeight) + 1) * contentHeight;
    for (;;) {
      if (from >= n - 1) break;
      const idx0 = Math.max(from + 1, Math.floor((boundary - y0) / lh));
      if (idx0 >= n || y0 + idx0 * lh + lh <= boundary) break; // the remainder fits
      let idx = idx0;
      if (n - idx < MIN_LINES_PER_PAGE_FRAGMENT) {
        const maxCut = n - MIN_LINES_PER_PAGE_FRAGMENT;
        // maxCut <= from cannot make a boundary silent: a paragraph that
        // small near the boundary is moved whole down by the initial
        // guard above (or the fast path fit it). Keep the historical
        // break here.
        if (maxCut <= from) break;
        idx = maxCut;
      }
      pushBreak(pos + 1 + offs[idx], y0 + idx * lh, true);
      from = idx;
      // cut line straddles the boundary: next boundary from its BOTTOM
      boundary = (Math.floor((y0 + idx * lh + lh) / contentHeight) + 1) * contentHeight;
    }
    lastBlockTop = y0;
    y = y0 + n * lh;
    return true;
  };

  // Lines that would land inside a solid strip are moved below it, in order,
  // and the paragraph grows by exactly the space the browser keeps empty.
  const pushPastSolidLines = (laid: LaidLine[], fromY: number): LaidLine[] => {
    if (obstacleSet.solid.length === 0) return laid;
    let bottom = fromY;
    return laid.map((l) => {
      const y = pushPastSolid(Math.max(l.y, bottom), l.h);
      bottom = y + l.h;
      return { ...l, y };
    });
  };

  /**
   * Line model (v2b) over the F1.4 cache â€” remaining lanes:
   *  - mixed   + no float  -> cached relative mixed lines (v2b breaker at
   *                          full width, translation-invariant)
   *  - floats overlapping  -> fresh per-line walk (widthAt not cacheable)
   */
  const layShapedLane = (node: PMNode, e: CachedLayout, pos: number, startY: number, sp: BlockSpacing): void => {
    const computeLines = (sy: number): LaidLine[] =>
      shapedLinesFor(node, e, sy, contentWidth, obstacles, obstacleSet);

    let lines = pushPastSolidLines(computeLines(startY), startY);
    // If not even the widow-guard minimum fits left on the page, move the
    // paragraph down first (matches the old whole-block semantics).
    if (pageRemainder(startY) < lines[0].h * MIN_LINES_PER_PAGE_FRAGMENT) {
      const moved = pageOf(startY) * contentHeight;
      pushBreak(pos, moved, false);
      y = moved;
      pendingAfter = 0; // the previous block's margin stays on the old page
      startY = y + sp.beforePx;
      lines = pushPastSolidLines(computeLines(startY), startY);
    }
    // Una striscia solida (Unwrapped, o una fascia che occupa la colonna) può
    // spingere la prima riga sotto il bordo di pagina anche se il blocco è
    // cominciato in questa. Senza confine la pagina si terrebbe righe che il
    // foglio, tagliando al bordo della carta, perde (B05, Carlo 2026-10-26).
    const startPage = Math.floor(startY / contentHeight);
    if (lines.length > 0 && Math.floor(lines[0].y / contentHeight) > startPage) {
      const moved = (startPage + 1) * contentHeight;
      pushBreak(pos, moved, false);
      y = moved;
      pendingAfter = 0;
      startY = y + sp.beforePx;
      lines = pushPastSolidLines(computeLines(startY), startY);
    }
    let n = lines.length;
    let from = 0;
    let boundary = (Math.floor(lines[0].y / contentHeight) + 1) * contentHeight;
    for (;;) {
      if (from >= n - 1) break;
      let idx = -1;
      for (let i = from + 1; i < n; i++) {
        if (lines[i].y + lines[i].h > boundary) { idx = i; break; }
      }
      if (idx === -1) break; // the remainder fits before the boundary
      // orphan guard: never leave fewer than MIN lines on the NEXT page;
      // cutting EARLIER underfills the current page (Word behaviour) -
      // cutting later would overflow it, which is the worse failure.
      if (n - idx < MIN_LINES_PER_PAGE_FRAGMENT) {
        const maxCut = n - MIN_LINES_PER_PAGE_FRAGMENT;
        // (same reasoning as the arithmetic lane: never silent here)
        if (maxCut <= from) break;
        idx = maxCut;
      }
      pushBreak(pos + 1 + lines[idx].off, lines[idx].y, true);
      from = idx;
      // The cut line straddles the boundary: the NEXT boundary is the end
      // of the page containing that line's BOTTOM (deriving it from the
      // TOP was the empty-pages bug).
      boundary = (Math.floor((lines[idx].y + lines[idx].h) / contentHeight) + 1) * contentHeight;
    }
    lastBlockTop = startY;
    y = lines[n - 1].y + lines[n - 1].h;
  };

  /**
   * Unbreakable block: owns the pages it needs; pagination resumes below
   * (portion beyond the first page overflows visually - documented).
   */
  const layUnbreakableBlock = (pos: number, sp: BlockSpacing, heightPx: number): void => {
    let blockTop = y + Math.max(pendingAfter, sp.beforePx);
    gapBreaksUpTo(y, pos, blockTop);
    if (heightPx > pageRemainder(blockTop) && blockTop % contentHeight !== 0) {
      const moved = pageOf(blockTop) * contentHeight;
      pushBreak(pos, moved, false);
      y = moved;
      blockTop = y + sp.beforePx;
      pendingAfter = 0;
    }
    lastBlockTop = blockTop;
    y = blockTop + heightPx;
    pendingAfter = sp.afterPx;
  };

  let pos = 0;
  doc.forEach((node) => {
    if (node.isInline) {
      pos += node.nodeSize;
      return;
    }
    // The previous block is over: if it was text, its top is now final.
    if (lastBlockWasAnchor) {
      anchorTopY = lastBlockTop;
      hasAnchor = true;
      lastBlockWasAnchor = false;
    }
    // F3: a free element consumes NO flow (contract §6): it never moves a page
    // boundary by itself. With wrap on it shortens the lines its DRAWN rectangle
    // crosses - the band it was given for this pass - and that is all.
    if (isFreeNode(node)) {
      recordFreeElement(node, pos, hasAnchor ? anchorTopY : 0);
      pos += node.nodeSize;
      return;
    }
    // F1.3: a wrapped image/figure floats - it does not consume the flow.
    const fl = floatSpecOf(node);
    if (fl) {
      const h = cachedMeasure(node, margins, contentWidth).heightPx;
      if (h > 0) {
        const sp = spacingFor(node);
        // collapsed gap like any in-flow block; the float box itself then
        // spans its margin box for line-avoidance purposes
        const natural = y + Math.max(pendingAfter, sp.beforePx);
        const y0 = Math.max(natural, sideBottom[fl.side], bandQueue(fl.side, natural, h));
        const y1 = y0 + h + sp.afterPx;
        obstacles.push({ side: fl.side, widthPx: fl.widthPx, y0, y1 });
        obstacleSet = new ObstacleSet(contentWidth, obstacles, bandObstacles, fullStrips);
        sideBottom[fl.side] = y1;
      }
      pos += node.nodeSize;
      return;
    }
    // T1.2: Overlap takes the element out of the page flow. The text flows as
    // if it were not there; on screen the element is painted absolutely at the
    // place it already had (free-style.applyOverlapLayout).
    if (isOverlap(textConditionOf(node))) {
      pos += node.nodeSize;
      return;
    }
    // F1.5: manual page break (`pageBreakBefore`, imported from markdown
    // `---` or set by document conventions): force the block to the TOP of the
    // next page. The calculator used to ignore it, so the divider lived
    // only in DOCX/HTML export and the live pages disagreed with print.
    if (node.attrs?.pageBreakBefore === true && y > 0) {
      const rem = y % contentHeight;
      if (rem > 0.01 && rem < contentHeight - 0.01) {
        const forced = (Math.floor(y / contentHeight) + 1) * contentHeight;
        pushBreak(pos, forced, false);
        y = forced;
        pendingAfter = 0;
      }
    }
    // F1.4: per-block layout comes from the cache; only untouched nodes
    // (object identity) are trusted, so any edit re-measures exactly its
    // own block and everything downstream reuses cached numbers.
    const e = cachedMeasure(node, margins, contentWidth);
    const heightPx = e.heightPx;
    if (heightPx <= 0) {
      pos += node.nodeSize;
      return;
    }
    // F3.2c: this block is the first one some band crosses? Then the band's
    // spacer goes here, both on screen and on paper. Recorded for every block,
    // splittable or not, before any of the layout lanes decides where to go.
    {
      const bsp = spacingFor(node);
      const btop = y + Math.max(pendingAfter, bsp.beforePx);
      placeSpacers(node, e, btop, btop + heightPx, pos);
    }
    // A text block that consumes the flow is somebody's anchor: each lane
    // records the block's REAL top in `lastBlockTop`, read at the start of the
    // next block.
    lastBlockWasAnchor = isAnchorBlock(node);
    const sp = spacingFor(node);
    if (e.splittable) {
      let startY = y + Math.max(pendingAfter, sp.beforePx);
      gapBreaksUpTo(y, pos, startY);

      // FAST PATH: no float overlap and the paragraph fits the current page
      // whole -> the batch height from measureBlock is exact; skip the walk.
      const boundaryEnd = pageOf(startY) * contentHeight;
      if (
        !overlapsFloat(startY, startY + heightPx) &&
        !crossesSolid(startY, startY + heightPx) &&
        startY + heightPx <= boundaryEnd
      ) {
        lastBlockTop = startY;
        y = startY + heightPx;
        pendingAfter = sp.afterPx;
        pos += node.nodeSize;
        return;
      }

      if (layUniformLane(node, e, pos, startY, sp)) {
        pos += node.nodeSize;
        return;
      }

      layShapedLane(node, e, pos, startY, sp);
      pos += node.nodeSize;
      return;
    }
    // A table breaks BETWEEN rows: the rows that fit stay on this page and the
    // rest go on the next, each row whole (Word's `cantSplit`). Until now the
    // table was one unbreakable block: it moved whole, and one taller than a
    // sheet overflowed and was cut away by the paper — the rest of it reached no
    // sheet at all. The break carries `inTable`, so it is drawn as a row of the
    // table instead of a block between two blocks
    // (pagination-cassie-plugin.ts, `pageBreakRow`).
    if (node.type.name === "table") {
      layTable(node, pos, sp);
      pos += node.nodeSize;
      return;
    }
    layUnbreakableBlock(pos, sp, heightPx);
    pos += node.nodeSize;
  });

  const totalPages = y <= 0 ? 1 : Math.max(1, Math.ceil((y - 0.0001) / contentHeight));
  return { breaks, totalPages, freeGeometry, bands: outBands };
}

/**
 * E7 — the drop caps of the document as decorations: the letter keeps being a
 * character (nothing is inserted, nothing is a node), and the numbers it wears
 * are the ones the walk reserved, so screen and paper agree by construction.
 */
export function createDropCapPlugin(): Plugin {
  return new Plugin({
    key: new PluginKey("aw-drop-cap"),
    props: {
      decorations: (state) => {
        const ranges = dropCapRanges(state.doc, (node) => {
          const base = baseMetricsFor(node);
          const band = dropCapBandOf(node, base, resolvedLineFactor(node, base), measureWord);
          return band
            ? { widthPx: band.widthPx, heightPx: band.heightPx, gapPx: band.gapPx, sizePx: band.sizePx }
            : null;
        });
        return DecorationSet.create(
          state.doc,
          ranges.map((r) =>
            Decoration.inline(r.from, r.to, {
              class: "aw-dropcap",
              style:
                `--aw-dc-size: ${r.band.sizePx.toFixed(2)}px; ` +
                `--aw-dc-height: ${r.band.heightPx.toFixed(2)}px; ` +
                `--aw-dc-gap: ${r.band.gapPx.toFixed(2)}px`,
            }),
          ),
        );
      },
    },
  });
}
