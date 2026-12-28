// ============================================================================
// Split cells — divide a cell, or a rectangular selection of cells, into
// cols x rows.
//
// `prosemirror-tables` ships `splitCell`, which only un-merges. This is Word's
// "Split Cells…" instead: the grid is widened and heightened, and the cells
// that cross the new lines bridge over them, which is what Word does. The shape
// of the algorithm is EdenText's `tableSplit.ts` (read, not copied); the column
// weights are the same proportions the rest of the editor uses (table-widths.ts):
// only the ratios matter, so splitting a 20% column into two gives 10% and 10%.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import type { Node as PMNode } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import { TableMap, isInTable, selectedRect } from "prosemirror-tables";

const MAX_SPLIT = 20;

function clampCount(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(MAX_SPLIT, Math.round(value)));
}

/** How `total` units are shared out in `parts` groups, larger ones first. */
function groupOffsets(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  const rest = total % parts;
  const offsets = [0];
  for (let i = 0; i < parts; i++) offsets.push(offsets[i] + base + (i < rest ? 1 : 0));
  return offsets;
}

/**
 * The column weights a table carries, read off the first row's cells.
 * `null` where the table has none: a table never resized has no widths, and the
 * columns share the width equally.
 */
function columnWeights(table: PMNode, width: number): (number | null)[] {
  const weights: (number | null)[] = new Array(width).fill(null);
  const first = table.firstChild;
  if (!first) return weights;
  let col = 0;
  first.forEach((cell) => {
    const raw = cell.attrs.colwidth;
    const span = Math.max(1, Number(cell.attrs.colspan) || 1);
    if (Array.isArray(raw)) {
      for (let i = 0; i < span && col + i < width; i++) {
        const w = Number(raw[i]);
        if (Number.isFinite(w) && w > 0) weights[col + i] = w;
      }
    }
    col += span;
  });
  return weights;
}

/** One id per distinct cell of the grid, so a merged cell appears once. */
function ownerGridOf(map: TableMap, table: PMNode): { cells: PMNode[]; owner: number[][] } {
  const cells: PMNode[] = [];
  const idOfPos = new Map<number, number>();
  const owner: number[][] = [];
  for (let r = 0; r < map.height; r++) {
    const line: number[] = [];
    for (let c = 0; c < map.width; c++) {
      const pos = map.map[r * map.width + c];
      let id = idOfPos.get(pos);
      if (id === undefined) {
        id = cells.length;
        idOfPos.set(pos, id);
        cells.push(table.nodeAt(pos) as PMNode);
      }
      line.push(id);
    }
    owner.push(line);
  }
  return { cells, owner };
}

interface CellBounds {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** The box each distinct cell occupies on the grid, spans included. */
function cellBoundsOf(owner: number[][], width: number, height: number): Map<number, CellBounds> {
  const bounds = new Map<number, CellBounds>();
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const id = owner[r][c];
      const b = bounds.get(id);
      if (!b) bounds.set(id, { top: r, left: c, bottom: r + 1, right: c + 1 });
      else {
        b.bottom = Math.max(b.bottom, r + 1);
        b.right = Math.max(b.right, c + 1);
      }
    }
  }
  return bounds;
}

/**
 * The region's border may not cut a cell that spans outside it: the same
 * refusal `mergeCells` makes.
 */
function regionFits(
  bounds: Map<number, CellBounds>,
  owner: number[][],
  top: number,
  left: number,
  bottom: number,
  right: number,
): boolean {
  for (let r = top; r < bottom; r++) {
    for (let c = left; c < right; c++) {
      const b = bounds.get(owner[r][c]);
      if (!b) return false;
      if (b.top < top || b.left < left || b.bottom > bottom || b.right > right) return false;
    }
  }
  return true;
}

/** What the first new cell keeps: the region's blocks, in reading order. */
function regionBlocks(
  cells: PMNode[],
  owner: number[][],
  top: number,
  left: number,
  bottom: number,
  right: number,
): PMNode[] {
  const kept: PMNode[] = [];
  const seen = new Set<number>();
  for (let r = top; r < bottom; r++) {
    for (let c = left; c < right; c++) {
      const id = owner[r][c];
      if (seen.has(id)) continue;
      seen.add(id);
      cells[id].forEach((node) => kept.push(node));
    }
  }
  return kept;
}

/**
 * A new grid line is made by duplicating the region's edge column, so the cells
 * crossing it simply bridge: the table widens, nothing is lost.
 */
function insertGridColumns(
  owner: number[][],
  weights: (number | null)[],
  right: number,
  extraCols: number,
): void {
  for (let r = 0; r < owner.length; r++) {
    owner[r].splice(right, 0, ...Array(extraCols).fill(owner[r][right - 1]));
  }
  const last = weights[right - 1];
  weights.splice(right, 0, ...Array(extraCols).fill(last));
}

/** A new grid line is made by duplicating the region's edge row, attributes included. */
function insertGridRows(
  owner: number[][],
  sourceRow: number[],
  bottom: number,
  extraRows: number,
): void {
  const template = owner[bottom - 1];
  for (let k = 0; k < extraRows; k++) {
    owner.splice(bottom, 0, template.slice());
    sourceRow.splice(bottom, 0, sourceRow[bottom - 1]);
  }
}

/** The region becomes cols x rows new cells; the first keeps the content. */
function fillRegionCells(
  owner: number[][],
  cells: PMNode[],
  content: Map<number, PMNode[] | null>,
  kept: PMNode[],
  top: number,
  left: number,
  cols: number,
  rows: number,
  colAt: number[],
  rowAt: number[],
): void {
  let first = true;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const id = cells.length;
      cells.push(cells[owner[top][left]]);
      content.set(id, first ? kept : null);
      first = false;
      const from = left + colAt[i];
      const to = left + colAt[i + 1];
      const firstRow = top + rowAt[j];
      const lastRow = top + rowAt[j + 1];
      for (let r = firstRow; r < lastRow; r++) {
        for (let c = from; c < to; c++) owner[r][c] = id;
      }
    }
  }
}

/** The region's width is shared equally between the new cells' column groups. */
function redistributeWeights(
  weights: (number | null)[],
  left: number,
  newCols: number,
  cols: number,
  colAt: number[],
): void {
  let regionWeight = 0;
  let knownWeights = 0;
  for (let c = left; c < left + newCols; c++) {
    const w = weights[c];
    if (w !== null) {
      regionWeight += w;
      knownWeights += 1;
    }
  }
  if (knownWeights === 0) return;
  const perGroup = regionWeight / cols;
  for (let i = 0; i < cols; i++) {
    const span = colAt[i + 1] - colAt[i];
    for (let c = left + colAt[i]; c < left + colAt[i + 1]; c++) {
      weights[c] = Math.max(1, Math.round(perGroup / span));
    }
  }
}

/** Rebuild the table: every cell is written once, at its own top-left corner. */
function rebuildTable(
  table: PMNode,
  owner: number[][],
  cells: PMNode[],
  content: Map<number, PMNode[] | null>,
  weights: (number | null)[],
  sourceRow: number[],
  gridWidth: number,
  gridHeight: number,
): PMNode {
  const rowType = table.child(0).type;
  const newRowsNodes: PMNode[] = [];
  for (let r = 0; r < gridHeight; r++) {
    const line: PMNode[] = [];
    for (let c = 0; c < gridWidth; c++) {
      const id = owner[r][c];
      const isOrigin = (r === 0 || owner[r - 1][c] !== id) && (c === 0 || owner[r][c - 1] !== id);
      if (!isOrigin) continue;

      let colspan = 1;
      while (c + colspan < gridWidth && owner[r][c + colspan] === id) colspan++;
      let rowspan = 1;
      while (r + rowspan < gridHeight && owner[r + rowspan][c] === id) rowspan++;

      const source = cells[id];
      const spans = weights.slice(c, c + colspan);
      const colwidth = spans.some((w) => w !== null)
        ? spans.map((w) => Math.max(1, Math.round(w ?? 1)))
        : null;
      const attrs = { ...source.attrs, colspan, rowspan, colwidth };

      const own = content.get(id);
      line.push(
        !content.has(id)
          ? source.type.create(attrs, source.content)
          : own && own.length
            ? source.type.create(attrs, own)
            : source.type.createAndFill(attrs) ?? source.type.create(attrs, source.content),
      );
    }
    newRowsNodes.push(rowType.create(table.child(sourceRow[r]).attrs, line));
  }
  return table.type.create(table.attrs, newRowsNodes);
}

/** Put the caret at the start of the first new cell, inside the replaced table. */
function moveCaretInto(
  tr: Transaction,
  tablePos: number,
  newTable: PMNode,
  top: number,
  left: number,
): void {
  const newMap = TableMap.get(newTable);
  const cellPos = tablePos + 1 + newMap.positionAt(top, left, newTable);
  tr.setSelection(TextSelection.near(tr.doc.resolve(cellPos + 1)));
}

export function splitCellInto(view: EditorView, colsArg: number, rowsArg: number): boolean {
  const { state } = view;
  if (!isInTable(state)) return false;

  const cols = clampCount(colsArg);
  const rows = clampCount(rowsArg);

  const rect = selectedRect(state);
  const { map, table, tableStart } = rect;
  const width = map.width;
  const height = map.height;
  const { cells, owner } = ownerGridOf(map, table);

  const { top, left, bottom, right } = rect;
  const regionWidth = right - left;
  const regionHeight = bottom - top;

  const bounds = cellBoundsOf(owner, width, height);
  if (!regionFits(bounds, owner, top, left, bottom, right)) return false;

  const kept = regionBlocks(cells, owner, top, left, bottom, right);

  // The region grows to at least its own size: asking for fewer cells than it
  // already holds cannot shrink it.
  const newCols = Math.max(cols, regionWidth);
  const newRows = Math.max(rows, regionHeight);
  const extraCols = newCols - regionWidth;
  const extraRows = newRows - regionHeight;

  const weights = columnWeights(table, width);
  const sourceRow = Array.from({ length: height }, (_, r) => r);

  if (extraCols > 0) insertGridColumns(owner, weights, right, extraCols);
  if (extraRows > 0) insertGridRows(owner, sourceRow, bottom, extraRows);
  const gridWidth = width + extraCols;
  const gridHeight = height + extraRows;

  const colAt = groupOffsets(newCols, cols);
  const rowAt = groupOffsets(newRows, rows);
  const content = new Map<number, PMNode[] | null>();
  fillRegionCells(owner, cells, content, kept, top, left, cols, rows, colAt, rowAt);

  redistributeWeights(weights, left, newCols, cols, colAt);

  const newTable = rebuildTable(table, owner, cells, content, weights, sourceRow, gridWidth, gridHeight);
  const tablePos = tableStart - 1;
  const tr = state.tr.replaceWith(tablePos, tablePos + table.nodeSize, newTable);
  moveCaretInto(tr, tablePos, newTable, top, left);
  view.dispatch(tr);
  view.focus();
  return true;
}
