// ============================================================================
// Table menu on the main bar — it only INSERTS a table.
//
// The commands that change a table (rows, columns, merge, split, header,
// delete) live in the secondary bar, `table-menu.ts`, which appears while the
// caret is inside a table. One command, one place.
//
// How a size is chosen: the grid is the quick gesture (8 rows by 10 columns,
// the block under the pointer lights up), the two fields are the free one, the
// way EdenText's TablePicker does it. The fields are clamped: more than 20
// columns does not fit the text column, and 50 rows are already a table that
// spans page after page.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import type { NodeType, ResolvedPos } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";

const GRID_ROWS = 8;
const GRID_COLS = 10;
const MAX_ROWS = 50;
const MAX_COLS = 20;

const MANUAL_MARKUP =
  '<label class="table-picker-field">Rows <input id="table-insert-rows" type="text" inputmode="numeric" value="3" /></label>' +
  '<label class="table-picker-field">Cols <input id="table-insert-cols" type="text" inputmode="numeric" value="3" /></label>' +
  '<button id="table-insert-apply" type="button" class="table-picker-apply">Insert</button>';

let dropdownEl: HTMLElement | null = null;
let labelEl: HTMLElement | null = null;
let gridEl: HTMLElement | null = null;
let rowsInput: HTMLInputElement | null = null;
let colsInput: HTMLInputElement | null = null;

function clamp(value: string, min: number, max: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function createGridCell(rows: number, cols: number): HTMLButtonElement {
  const cell = document.createElement("button");
  cell.type = "button";
  cell.dataset.cmd = "table-picker-cell";
  cell.dataset.cmdKey = `${rows}x${cols}`;
  cell.className = "table-picker-grid__cell";
  cell.dataset.rows = String(rows);
  cell.dataset.cols = String(cols);
  cell.setAttribute("aria-label", `${cols} × ${rows}`);
  return cell;
}

function createGrid(): HTMLElement {
  const grid = document.createElement("div");
  grid.className = "table-picker-grid";
  for (let rows = 1; rows <= GRID_ROWS; rows++) {
    const line = document.createElement("div");
    line.className = "table-picker-grid__row";
    for (let cols = 1; cols <= GRID_COLS; cols++) {
      line.appendChild(createGridCell(rows, cols));
    }
    grid.appendChild(line);
  }
  return grid;
}

/** Light up the block from the top-left corner to the cell under the pointer. */
function highlight(rows: number, cols: number): void {
  if (!gridEl) return;
  for (const cell of gridEl.querySelectorAll<HTMLElement>(".table-picker-grid__cell")) {
    const r = Number(cell.dataset.rows);
    const c = Number(cell.dataset.cols);
    cell.classList.toggle("is-hot", r <= rows && c <= cols);
  }
  if (labelEl) {
    labelEl.textContent = rows > 0 && cols > 0 ? `${cols} × ${rows}` : "Insert table";
  }
}

function createDropdown(): HTMLElement {
  if (dropdownEl) return dropdownEl;

  dropdownEl = document.createElement("div");
  dropdownEl.className = "table-dropdown hidden";

  labelEl = document.createElement("div");
  labelEl.className = "table-picker-label";
  labelEl.textContent = "Insert table";
  dropdownEl.appendChild(labelEl);

  gridEl = createGrid();
  dropdownEl.appendChild(gridEl);

  const manual = document.createElement("div");
  manual.className = "table-picker-manual";
  manual.innerHTML = MANUAL_MARKUP;
  dropdownEl.appendChild(manual);

  document.body.appendChild(dropdownEl);
  rowsInput = dropdownEl.querySelector<HTMLInputElement>("#table-insert-rows");
  colsInput = dropdownEl.querySelector<HTMLInputElement>("#table-insert-cols");
  return dropdownEl;
}

function tableInsertPos(
  $from: ResolvedPos,
  table: NodeType,
): { depth: number; pos: number } | null {
  for (let d = $from.depth; d >= 0; d--) {
    const parent = $from.node(d);
    const match = parent.contentMatchAt($from.index(d)).matchType(table);
    if (match) return { depth: d, pos: $from.end(d) };
  }
  return null;
}

function createTable(rows: number, cols: number, view: EditorView): void {
  if (!view || !view.state) return;

  view.focus();

  const { state } = view;
  const { table, table_row, table_cell, table_header, paragraph } = state.schema.nodes;

  if (!table || !table_row || !table_cell || !table_header) return;

  const cellContent = paragraph ? [paragraph.create()] : [];
  let tableNode;
  try {
    const headerCells = Array.from({ length: cols }, () => table_header.create(null, cellContent));
    const dataCells = Array.from({ length: cols }, () => table_cell.create(null, cellContent));
    const headerRow = table_row.create(null, headerCells);
    const dataRows = Array.from({ length: rows - 1 }, () => table_row.create(null, dataCells));
    tableNode = table.create(null, [headerRow, ...dataRows]);
  } catch (e) {
    console.error("[table] FAILED to create tableNode:", e);
    return;
  }

  const { $from } = state.selection;
  const insert = tableInsertPos($from, table);
  if (!insert) {
    console.error("[table] FAILED: no valid depth found");
    return;
  }

  const insertPos = insert.pos;
  const tr = state.tr.insert(insertPos, tableNode);
  if (tr.doc.content.size <= state.doc.content.size) {
    console.error("[table] FAILED: insert did not change doc size");
    return;
  }
  // The caret goes into the first cell, as both word processors do — and that is
  // also what makes the new table lay itself out once: without a view update after
  // the insert, a wide table kept the width it measured before the column had one
  // (780px for twenty columns, until the first click).
  tr.setSelection(TextSelection.near(tr.doc.resolve(insertPos + 4)));
  view.dispatch(tr);
}

function insertFromFields(view: EditorView): void {
  createTable(
    clamp(rowsInput?.value ?? "3", 1, MAX_ROWS),
    clamp(colsInput?.value ?? "3", 1, MAX_COLS),
    view,
  );
  hideDropdown();
}

function onPickerOver(e: MouseEvent): void {
  const cell = (e.target as HTMLElement).closest<HTMLElement>(".table-picker-grid__cell");
  if (!cell) return;
  highlight(Number(cell.dataset.rows), Number(cell.dataset.cols));
}

function onPickerClick(e: MouseEvent, view: EditorView): void {
  const target = e.target as HTMLElement;

  const cell = target.closest<HTMLElement>(".table-picker-grid__cell");
  if (cell) {
    e.preventDefault();
    createTable(Number(cell.dataset.rows), Number(cell.dataset.cols), view);
    hideDropdown();
    return;
  }

  if (target.closest("#table-insert-apply")) {
    e.preventDefault();
    insertFromFields(view);
  }
}

export function setupTableToolbar(view: EditorView): void {
  const dropdown = createDropdown();

  // The grid: hovering lights the block up, a click inserts that size.
  dropdown.addEventListener("mouseover", onPickerOver);
  dropdown.addEventListener("mouseleave", () => highlight(0, 0));
  dropdown.addEventListener("click", (e: MouseEvent) => onPickerClick(e, view));

  // Enter in either field inserts, as in the picker both word processors show.
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    insertFromFields(view);
  };
  rowsInput?.addEventListener("keydown", onKey);
  colsInput?.addEventListener("keydown", onKey);
}

export function showTableDropdown(): void {
  const dropdown = createDropdown();
  highlight(0, 0);

  // The panel hangs under the button that opened it. At a narrow width the table
  // button lives in the overflow menu and has no rect of its own (0x0), so the
  // anchor is the overflow button instead — otherwise the panel opened at the
  // corner of the window, far from the click.
  const anchor = tableDropdownAnchor();
  if (anchor) {
    // Keep the panel inside the window, whatever it hangs from.
    const width = dropdown.offsetWidth || 200;
    const left = clampedPanelLeft(anchor.left, width, window.innerWidth);
    const top = Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - 60));
    dropdown.style.left = `${Math.round(left)}px`;
    dropdown.style.top = `${Math.round(top)}px`;
  }

  dropdown.classList.remove("hidden");
}

function tableDropdownAnchor(): DOMRect | null {
  return (
    visibleRect(document.getElementById("btn-table")) ??
    visibleRect(document.getElementById("overflow-menu")) ??
    visibleRect(document.getElementById("btn-overflow-menu")) ??
    visibleRect(document.getElementById("btn-insert-menu"))
  );
}

function clampedPanelLeft(anchorLeft: number, width: number, viewportWidth: number): number {
  return Math.max(8, Math.min(anchorLeft, viewportWidth - width - 8));
}

/** The element's box, or null when it is not on screen (hidden, or in the overflow). */
function visibleRect(element: HTMLElement | null): DOMRect | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

export function hideDropdown(): void {
  if (dropdownEl) {
    dropdownEl.classList.add("hidden");
  }
}

export function toggleTableDropdown(): void {
  if (dropdownEl && !dropdownEl.classList.contains("hidden")) {
    hideDropdown();
  } else {
    showTableDropdown();
  }
}
