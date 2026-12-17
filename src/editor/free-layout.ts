// ============================================================================
// Free layout (F3) — the data model of "distribuzione libera".
//
// A top-level element (image, figure, styled box) may leave the text flow:
// `free` then holds its position RELATIVE TO ITS ANCHOR, never an absolute
// page coordinate (legge dei motori: [[concepts/editor-enrichment-plan]]).
// The anchor is the block that precedes the node in the document, so no
// invisible marker is ever written into the text (contract §5).
//
// DEPTH (contract §3, revised 2026-09-07 after the rejected delivery):
//  - the text has ONE fixed level for the whole document: `TEXT_Z`. It is a
//    constant, not data: paragraphs and headings carry no depth attribute;
//  - depth is LOCAL TO THE PAGE. Free elements form a group per page and each
//    element is one level inside that group. Two elements on different pages
//    never overlap, so their numbers never need to be compared: a 300-page
//    book cannot produce a 900-row stack;
//  - numbers are a consequence of the row order in the Layers window: never
//    shown, never typed;
//  - a group is not a stored object: it exists while its elements exist, and
//    its name is derived from the first member in document order (see
//    `groupNameOf`), so an element that flows onto another page needs no
//    migration at all.
//
// This module has no DOM and no ProseMirror instances: pure functions, so the
// rules (validation, column geometry, group numbering) are probeable on their
// own and reusable by the print path (F3.2).
// ============================================================================

import type { Node as PMNode } from "prosemirror-model";
import { bandOfRect } from "./text-obstacles";
import { isOverlap, textConditionOf } from "./element-condition";
import { ELEMENT_KINDS, ELEMENT_TYPES, elementTypeOf } from "./element-types";
import { TEXT_Z } from "./element-depth";

export { TEXT_Z } from "./element-depth";

/** Which edge of the text column the horizontal offset is measured from. */
export type FreeXFrom = "left" | "center" | "right";

/** Position of a free element, always relative to its anchor block. */
export interface FreeSpec {
  xFrom: FreeXFrom;
  /** px from the xFrom reference edge (positive to the right). */
  xOff: number;
  /** px below the top of the anchor block. */
  yOff: number;
  /** Name of the group this element belongs to ("" = unnamed). */
  g: string;
}

/**
 * Nodes that can leave the flow, derived from the element-type table so there
 * is no second list to forget (TT). Text blocks cannot: they have no depth data.
 */
export const FREE_CAPABLE_TYPES: readonly string[] = ELEMENT_KINDS.filter(
  (kind) => ELEMENT_TYPES[kind].freeCapable
);

/**
 * Blocks an element can hang from: the text itself. Contract §2.3 makes the
 * anchor a paragraph (empty lines included). An element is never an anchor:
 * chaining pictures would measure one picture from another, so deleting the
 * first would teleport the second. Tables, lists and code blocks are not text
 * either, and never hold a floating element.
 */
export const ANCHOR_BLOCK_TYPES: readonly string[] = ["paragraph", "heading"];

export const LEVEL_MIN = 1;
/** In-flow elements carry the default; it has no effect until they are free. */
export const LEVEL_DEFAULT = 1;

/** Upper bound for stored offsets: beyond this a value is certainly a mistake. */
export const FREE_OFFSET_MAX = 20000;

const X_FROMS: readonly FreeXFrom[] = ["left", "center", "right"];

function finiteInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? ""));
  if (!isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Normalise whatever is stored in the `free` attribute. Anything unusable
 * becomes null (= in flow), so a half-written or imported value can never
 * leave an element floating at an undefined position.
 */
export function parseFreeSpec(value: unknown): FreeSpec | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const xFrom = X_FROMS.includes(raw.xFrom as FreeXFrom) ? (raw.xFrom as FreeXFrom) : null;
  if (!xFrom) return null;
  if (typeof raw.xOff !== "number" || !isFinite(raw.xOff)) return null;
  if (typeof raw.yOff !== "number" || !isFinite(raw.yOff)) return null;
  return {
    xFrom,
    xOff: finiteInt(raw.xOff, 0, -FREE_OFFSET_MAX, FREE_OFFSET_MAX),
    yOff: finiteInt(raw.yOff, 0, -FREE_OFFSET_MAX, FREE_OFFSET_MAX),
    g: typeof raw.g === "string" ? raw.g.slice(0, 120) : "",
  };
}

/** Starting position when an element is freed: the column edge, at the anchor. */
export function defaultFreeSpec(groupName = ""): FreeSpec {
  return { xFrom: "left", xOff: 0, yOff: 0, g: groupName };
}

/** Clamp a user-typed offset (the drag produces floats, the data is integer). */
export function clampFreeOffset(value: unknown): number {
  return finiteInt(value, 0, -FREE_OFFSET_MAX, FREE_OFFSET_MAX);
}

function normalizeZLevel(value: unknown): number {
  const raw = finiteInt(value, LEVEL_DEFAULT, LEVEL_MIN, Number.MAX_SAFE_INTEGER);
  // Imported or half-written data must never land on the text's own level.
  return raw === TEXT_Z ? TEXT_Z + 1 : raw;
}

/** Depth level of a node, clamped to the legal scale and off the text level. */
export function zLevelOf(node: PMNode | null | undefined): number {
  if (!node) return LEVEL_DEFAULT;
  return normalizeZLevel(node.attrs?.zLevel);
}

/** True when the block can serve as an anchor (text only). */
export function isAnchorBlock(node: PMNode | null | undefined): boolean {
  return !!node && !node.isInline && ANCHOR_BLOCK_TYPES.includes(node.type.name);
}

/**
 * The CSS depth a level becomes on screen and in print.
 *
 * A level below `TEXT_Z` has to turn NEGATIVE. This is not a stylistic choice:
 * in CSS painting order the in-flow text of a box is painted before its
 * positioned descendants, so an absolutely positioned element sits ON TOP of
 * the words whatever positive number it carries. Only a negative depth is
 * painted before the text, which is exactly the "image as background" the
 * contract promises (§4: wrap off / lower than the text). Front rows keep a
 * positive depth and cover the words, as Word does.
 *
 * `TEXT_Z` itself is never used (see planGroupLevels), so the mapping has no
 * collision: 1001 and above go in front, 999 and below go behind.
 */
export function stackDepthOf(level: number): number {
  // One subtraction does the whole job: 1001 becomes +1 (in front of the
  // words), 999 becomes -1 (behind them), and the text's own level 1000 would
  // become 0 - a value the allocator never produces.
  return level - TEXT_Z;
}

/** True when the element is painted behind the words. */
export function isBehindText(level: number): boolean {
  return level < TEXT_Z;
}

/**
 * Every free element of the document with the position of the block it hangs
 * from (null when nothing text-like precedes it: that is the case where the
 * program opens an empty line instead of leaving the element unanchored).
 *
 * ONE walk, used by the painter, by the anchoring rule and by the page groups,
 * so the four of them can never disagree about what an anchor is.
 */
export function freeLayoutMap(doc: PMNode): { pos: number; anchorPos: number | null }[] {
  const out: { pos: number; anchorPos: number | null }[] = [];
  let anchor: number | null = null;
  doc.forEach((node, offset) => {
    if (isAnchorBlock(node)) anchor = offset;
    else if (isFreeNode(node)) out.push({ pos: offset, anchorPos: anchor });
  });
  return out;
}

/** True when the node type can be taken out of the flow. */
export function isFreeCapable(node: PMNode | null | undefined): boolean {
  const type = elementTypeOf(node);
  return !!type && type.freeCapable;
}

/** True when the node is a block element sitting outside the text flow. */
export function isFreeNode(node: PMNode | null | undefined): boolean {
  if (!node || !isFreeCapable(node)) return false;
  return parseFreeSpec(node.attrs?.free) !== null;
}

/** The level a freshly freed element gets: just in front of the words (Word). */
export function freeLevelAboveText(): number {
  return TEXT_Z + 1;
}

/**
 * The depth an element shows in the Layers window and that is painted on
 * screen. Every element has a depth, not only the free ones (Carlo, 2026-09-11).
 *
 * A free element and an in-flow Overlap element use their stored level (Overlap
 * defaults BEHIND the words). An in-flow element that claims space (Wrapped,
 * Unwrapped) is ordinary content: it sits IN FRONT of the words until the user
 * orders it in the Layers window. Painting it `position: relative` with that
 * z-index is what makes the ordering effective for it too.
 */
export function layerLevelOf(node: PMNode | null | undefined): number {
  if (!node) return LEVEL_DEFAULT;
  const z = zLevelOf(node);
  if (!isFreeNode(node) && !isOverlap(textConditionOf(node)) && z <= LEVEL_DEFAULT) {
    return freeLevelAboveText();
  }
  return z;
}

/**
 * The name of a group = the name carried by its FIRST member in document
 * order. Deriving it instead of storing it separately is what makes an element
 * that flows onto another page correct with no write and no migration.
 */
export function groupNameOf(members: { name: string }[]): string {
  // The first member that CARRIES a name wins: a group now mixes free elements
  // (which store the name on their own spec) with in-flow ones (which have no
  // place to store it yet), so looking only at the first member would lose a
  // name written on any of the others.
  return members.find((m) => m.name)?.name ?? "";
}

// ---------------------------------------------------------------------------
// Column geometry. The SAME formulas are used on screen by the node views and,
// from F3.2, by the print sheets, so the two cannot drift apart.
// ---------------------------------------------------------------------------

/** Left edge of a free element inside the text column (contract §5). */
export function freeLeftPx(
  column: { left: number; width: number },
  spec: FreeSpec,
  elementWidth: number,
): number {
  const anchorX =
    spec.xFrom === "left"
      ? column.left
      : spec.xFrom === "center"
        ? column.left + (column.width - elementWidth) / 2
        : column.left + column.width - elementWidth;
  return anchorX + spec.xOff;
}

/** Top edge of a free element: always measured from the anchor's top. */
export function freeTopPx(anchorTop: number, spec: FreeSpec): number {
  return anchorTop + spec.yOff;
}

/** Width a free element must keep, from the attribute the table names. */
export function freeElementWidth(node: PMNode): number | null {
  const type = elementTypeOf(node);
  if (!type) return null;
  const attrs = node.attrs as Record<string, unknown>;
  const raw = attrs[type.widthAttr];
  const n = typeof raw === "number" ? raw : parseFloat(String(raw ?? ""));
  return isFinite(n) && n > 0 ? Math.round(n) : null;
}

// ---------------------------------------------------------------------------
// F3.2c: the band a free element claims from the text.
//
// ONE function computes it and the screen, the calculator and the paper all
// call it, because a one-pixel difference between them is a visible misprint.
//
// What the rules are NOT, after Carlo's collaudo of F3.2b (rev. 2026-09-07):
// no minimum text width, no refused second element, no clamping to the anchor.
// An element with wrap ON always claims its own rectangle, wherever that
// rectangle lands - even two letters of text still pass beside it. A band is
// only ever absent when the GEOMETRY says so: no size, or the box lies outside
// the column, or it covers the column (there is then no side left to claim).
//
// What the rules ARE:
// - the band IS the drawn rectangle: `y0`/`y1` come from where the element
//   paints, not from its anchor's paragraph;
// - text keeps the WIDER side. A browser cannot split one line into a left and
//   a right half, so a centred element shortens lines from one side only. This
//   is the deferred point in the todo (F3.2d), not a refusal.
// ---------------------------------------------------------------------------

/** The horizontal claim of one free element, on the flow axis. */
export interface FreeWrapBand {
  /** Column side the element occupies; the text keeps the other one. */
  side: "left" | "right";
  /** Column width it claims, air gap included. */
  widthPx: number;
  /** Flow y of the band's top edge: the element's drawn top edge. */
  y0: number;
  /** Flow y of its bottom edge. */
  y1: number;
}

/**
 * The band a free element claims from the text, from its own `free` spec.
 *
 * The geometry lives in `text-obstacles.ts` (`bandOfRect`) so there is ONE
 * definition of "how wide is the claim" for the screen, the paper and the
 * page count. This function only resolves the spec against the column, which
 * is what callers holding a document node need.
 *
 * The text keeps the WIDER side: a browser cannot split one line into a left
 * and a right half, so a centred element shortens lines from one side only.
 */
export function freeWrapBand(input: {
  column: { left: number; width: number };
  spec: FreeSpec;
  elementWidthPx: number;
  elementHeightPx: number;
  /** Flow y where the element is DRAWN, anchor top + yOff, sign included. */
  drawnTop: number;
  wrapOn: boolean;
  /** Extra room the frame/shadow need on the text side (T1.4), px. */
  extraClaimPx?: number;
  /** Extra room below, for a bottom shadow, px. */
  extraHeightPx?: number;
  /**
   * The element's own turn, in degrees. The measures above are the element's OWN box
   * (photo, caption, frame: the unit that turns); the claim is then taken from the
   * rectangle that unit PAINTS, which is what the screen has always measured with
   * `getBoundingClientRect`. Without this the page count and the paper reserve a
   * smaller rectangle than the editor does - defect 12.
   */
  rotationDeg?: number;
}): FreeWrapBand | null {
  const { column, spec, elementWidthPx: w, elementHeightPx: h, drawnTop, wrapOn } = input;
  if (!wrapOn) return null;
  const painted = paintedBoxOf(w, h, input.rotationDeg ?? 0);
  // `freeLeftPx` resolves the `xFrom` edge from the OWN width, because that is what
  // the booked distance refers to; the claim starts where the turn put the painted box,
  // i.e. half its growth further out on each side.
  const leftPx = freeLeftPx(column, spec, w) - column.left - painted.leftShift;
  const band = bandOfRect({
    columnWidth: column.width,
    xFrom: "left",
    xOff: leftPx,
    elementWidthPx: painted.widthPx,
    elementHeightPx: painted.heightPx,
    drawnTop: drawnTop - painted.topShift,
  });
  if (!band) return null;
  return expandWrapBand(band, column.width, input.extraClaimPx ?? 0, input.extraHeightPx ?? 0);
}

function expandWrapBand(band: FreeWrapBand, columnWidth: number, extraX: number, extraY: number): FreeWrapBand {
  if (extraX === 0 && extraY === 0) return band;
  return {
    side: band.side,
    widthPx: Math.round(Math.min(columnWidth, band.widthPx + extraX)),
    y0: band.y0,
    y1: band.y1 + extraY,
  };
}

/**
 * The rectangle a turned element actually PAINTS, and how far it sits outside the
 * element's own box.
 *
 * `leftShift`/`topShift` are how far the painted rectangle's top-left corner sits
 * BEFORE the own box's: the callers place the claim at `own - shift`, so a centre
 * pivot grows symmetrically and a pivot at a vertex grows on one side only.
 *
 * The pivot defaults to the centre, which is the rule for every element (L2). The
 * drawn arrow is the one exception: it turns around its tip, and it passes that
 * point explicitly, so the screen, the page count and the paper keep agreeing
 * without any of them learning a second formula.
 *
 * At zero degrees this returns the input unchanged, which is what keeps the whole
 * F1 pagination chain identical for every document that never turns anything - the
 * control test of the plan is satisfied by construction, not by luck.
 */
export function paintedBoxOf(
  widthPx: number,
  heightPx: number,
  rotationDeg: number,
  pivot?: { x: number; y: number }
): { widthPx: number; heightPx: number; leftShift: number; topShift: number } {
  const deg = ((rotationDeg || 0) % 360 + 360) % 360;
  if (!deg || widthPx <= 0 || heightPx <= 0) {
    return { widthPx, heightPx, leftShift: 0, topShift: 0 };
  }
  const cx = pivot?.x ?? widthPx / 2;
  const cy = pivot?.y ?? heightPx / 2;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of [
    [0, 0],
    [widthPx, 0],
    [0, heightPx],
    [widthPx, heightPx],
  ]) {
    const dx = x - cx;
    const dy = y - cy;
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (ry < minY) minY = ry;
    if (ry > maxY) maxY = ry;
  }
  return {
    widthPx: maxX - minX,
    heightPx: maxY - minY,
    leftShift: -minX,
    topShift: -minY,
  };
}


/** A box with a top and a bottom, in whatever ruler the caller measured it with. */
export interface FlatRect {
  top: number;
  bottom: number;
}

/**
 * Where the screen's band goes, measured with the SAME ruler as the picture.
 *
 * This is the fix for the F3.2c rejection. The picture is painted from the
 * anchor's DOM offset (`free-style.ts`), so on screen its vertical position
 * includes the page-divider widgets; the calculator's flow coordinates do not.
 * Placing the band from flow numbers put it below the picture by exactly the
 * height of those widgets: text next to the image did not shorten, and text
 * further down shortened for nothing. So the band is now derived from the two
 * rectangles the browser already has - the painted element, and the text blocks -
 * and never converted between rulers.
 *
 * @param picture the element's painted box, in the editor's own axis
 * @param blocks  the top-level text blocks, same axis, in document order
 * @returns       which block to place the spacer in front of, its offset inside
 *                that block, and the band's height
 */
/** A top-level text block: its document position plus its box on the screen. */
export type PlacedBlock = FlatRect & { pos: number };

function hostBlockOf(pictureTop: number, blocks: PlacedBlock[]): PlacedBlock {
  let host = blocks[0]; // the picture sits above every block: shorten from the first
  for (const block of blocks) {
    if (block.top <= pictureTop) host = block;
    else break;
  }
  return host;
}

export function freeWrapPlacement(
  picture: FlatRect,
  blocks: PlacedBlock[],
): { blockPos: number; marginTop: number; height: number } | null {
  if (blocks.length === 0 || picture.bottom <= picture.top) return null;

  // The LAST block that starts at or above the picture's top edge - not the
  // first one the picture overlaps. The difference is the bug this rule fixes:
  // a picture dropped in the space BETWEEN two paragraphs overlaps the second
  // one, but a spacer in front of the second cannot begin above it, because a
  // float never moves up. Picking the overlapped block and clamping its offset
  // to zero narrowed the text from that block's first line, leaving a column of
  // empty paper above the picture - as if the picture were a head taller.
  // Starting from the block before the gap puts the band's top exactly on the
  // picture's top, which is the only placement that can ever line up with it.
  const host = hostBlockOf(picture.top, blocks);

  const marginTop = Math.max(0, picture.top - host.top);
  const height = picture.bottom - (host.top + marginTop);
  if (height <= 0) return null; // the picture ends above the text: nothing to shorten
  return { blockPos: host.pos, marginTop: Math.round(marginTop), height: Math.round(height) };
}

// ---------------------------------------------------------------------------
// Group numbering (contract §3.2-§3.5 rev. 2026-09-07).
//
// The Layers window shows ONE group: the free elements of one page, topmost
// first, with the fixed text row somewhere in the list. The user drags rows;
// the program turns that order into numbers. Nothing is stored as an order.
// ---------------------------------------------------------------------------

/**
 * Turn the rows of a group into depth numbers.
 *
 * @param count    number of element rows
 * @param textRow  index (0-based, 0..count) where the fixed text row sits:
 *                 rows BEFORE it are in front of the words, rows AFTER it are
 *                 behind them
 * @returns        `count` levels, one per row, in the row order given
 *
 * The topmost row is the front-most element, so it gets the highest number;
 * the level TEXT_Z is never handed out (§3.1).
 */
export function planGroupLevels(count: number, textRow: number): number[] {
  const clamped = Math.max(0, Math.min(count, textRow));
  const levels: number[] = [];
  // Rows above the text row: in front of the words, highest at the top.
  for (let i = 0; i < clamped; i++) levels.push(TEXT_Z + (clamped - i));
  // Rows below it: behind the words, the closest to the text the deepest.
  for (let i = clamped + 1; i <= count; i++) {
    const rank = i - (clamped + 1);
    levels.push(Math.max(LEVEL_MIN, TEXT_Z - 1 - rank));
  }
  return levels;
}

/** Where the text row sits, given the current levels of a group's rows. */
export function textRowOf(levels: number[]): number {
  let row = 0;
  while (row < levels.length && levels[row] > TEXT_Z) row++;
  return row;
}

/** What `planLevelMove` answers: the row order `setGroupOrder` takes, or why not. */
export interface LevelMovePlan {
  /** The element positions, top row first (the fixed text row excluded). */
  orderedPositions: number[];
  /** Index of the fixed text row among the element rows (0..count). */
  textRow: number;
  /** 1-based row the element takes in the window, the text row counted. */
  row: number;
  /** How many rows the window shows, the text row included. */
  rows: number;
  /** Whether the element ends in front of the words. */
  inFront: boolean;
}

export type LevelMove = { ok: true; plan: LevelMovePlan } | { ok: false; reason: string };

/**
 * Bring an element row to level N of its group, as the Layers window counts:
 * 1 is the top row (the front-most) and the fixed text row counts as a row.
 *
 * `entries` are the group's rows with their current levels. The rows are the
 * window's: the element rows sorted by level (highest first) with the text row
 * where `textRowOf` puts it. The element is taken out and put back at row N;
 * the rows around it keep their order, and the text row follows where it ends up.
 */
export function planLevelMove(
  entries: readonly { pos: number; level: number }[],
  targetPos: number,
  level: number,
): LevelMove {
  const sorted = [...entries].sort((a, b) => b.level - a.level);
  const ordered = sorted.map((entry) => entry.pos);
  if (!ordered.includes(targetPos)) {
    return { ok: false, reason: "The selected element is not in a page group." };
  }
  const asked = Math.round(Number(level));
  if (!Number.isFinite(asked) || asked < 1) {
    return { ok: false, reason: `A level is a whole number from 1 up, not "${level}".` };
  }
  const textRow = textRowOf(sorted.map((entry) => entry.level));
  const rows: (number | "text")[] = [...ordered];
  rows.splice(textRow, 0, "text");
  rows.splice(rows.indexOf(targetPos), 1);
  rows.splice(Math.max(0, Math.min(rows.length, asked - 1)), 0, targetPos);
  const textAt = rows.indexOf("text");
  const rowIndex = rows.indexOf(targetPos);
  return {
    ok: true,
    plan: {
      orderedPositions: rows.filter((row): row is number => row !== "text"),
      textRow: textAt,
      row: rowIndex + 1,
      rows: rows.length,
      inFront: rowIndex < textAt,
    },
  };
}

// ---------------------------------------------------------------------------
// D10 dialect for the free-layout attributes.
//
// D10 rule 1: emit BOTH a stable marker and the inline style, and only when
// the value differs from the default, so exported HTML stays clean and
// re-imports exactly. Geometry travels as its own markers (never as a JSON
// string in an attribute: HTML editors and Word round-trips mangle payloads).
// ---------------------------------------------------------------------------

/** Markers for the export side; empty object when in flow at default level. */
export function freeLayoutToDOM(node: PMNode): Record<string, string> {
  const out: Record<string, string> = {};
  const spec = parseFreeSpec(node.attrs?.free);
  if (spec) {
    out["data-free"] = "";
    out["data-free-x-from"] = spec.xFrom;
    out["data-free-x"] = String(spec.xOff);
    out["data-free-y"] = String(spec.yOff);
    if (spec.g) out["data-free-group"] = spec.g;
  }
  const z = zLevelOf(node);
  if (z !== LEVEL_DEFAULT) out["data-z-level"] = String(z);
  return out;
}

function freeSpecFromDom(dom: HTMLElement): FreeSpec | null {
  if (!dom.hasAttribute("data-free")) return null;
  const free = parseFreeSpec({
    xFrom: dom.getAttribute("data-free-x-from") || "left",
    xOff: parseFloat(dom.getAttribute("data-free-x") || "0"),
    yOff: parseFloat(dom.getAttribute("data-free-y") || "0"),
    g: dom.getAttribute("data-free-group") || "",
  });
  // A bare `data-free` with unusable geometry still means "free": land it at
  // the reference edge instead of silently dropping the user's intent.
  return free ?? defaultFreeSpec(dom.getAttribute("data-free-group") || "");
}

/** Re-import side: markers win over anything else on the element. */
export function freeLayoutGetDOM(
  dom: HTMLElement,
): { free: FreeSpec | null; zLevel: number } {
  return { free: freeSpecFromDom(dom), zLevel: normalizeZLevel(dom.getAttribute("data-z-level")) };
}
