// ============================================================================
// Table column widths as RATIOS.
//
// `colwidth` on the cells is a list of WEIGHTS: only the proportions between
// them mean anything. Documents written before this rule store pixels there —
// pixels are weights too, so they keep working untouched, and the first drag
// rewrites them as basis points (percent × 100) anyway.
//
// The view turns the weights into percentages of the text column and keeps the
// table at 100%, so a table follows the page format, the margins and the print
// sheet instead of being nailed to the width it had the day it was resized. Word
// receives the same proportions, converted to twips against the page's text
// width (docx.ts), and the page count already scales the weights to the column
// (pagination-cassie.ts, `tableColumnWidths`): one meaning, three places.
// ============================================================================

import type { Node as PMNode } from "prosemirror-model";
import { cellPaddingOf, cellPaddingVars } from "./table-padding";

export const round2 = (value: number): number => Math.round(value * 100) / 100;

function weightAt(colwidth: number[] | null, index: number): number | null {
  const weight = colwidth ? Number(colwidth[index]) : NaN;
  return Number.isFinite(weight) && weight > 0 ? weight : null;
}

/**
 * The first row's cells, expanded to one weight per grid column. A column
 * without a weight is `null` — it takes the average of the known ones, so a
 * table half resized keeps looking sane.
 */
export function columnWeights(table: PMNode): (number | null)[] {
  const weights: (number | null)[] = [];
  const first = table.firstChild;
  if (!first) return weights;
  first.forEach((cell) => {
    const colspan = Math.max(1, Number(cell.attrs.colspan) || 1);
    const colwidth = Array.isArray(cell.attrs.colwidth) ? cell.attrs.colwidth : null;
    for (let i = 0; i < colspan; i++) {
      weights.push(weightAt(colwidth, i));
    }
  });
  return weights;
}

function positiveWeight(weight: number | null): weight is number {
  return weight !== null && weight > 0;
}

function averageWeight(known: number[]): number {
  return known.reduce((sum, weight) => sum + weight, 0) / known.length;
}

/** The widths as percentages of the text column, summing to 100. */
export function columnPercents(weights: (number | null)[]): number[] {
  const count = weights.length;
  if (count === 0) return [];
  const known = weights.filter(positiveWeight);
  if (known.length === 0) return weights.map(() => 100 / count);
  const average = averageWeight(known);
  const filled = weights.map((weight) => (positiveWeight(weight) ? weight : average));
  const total = filled.reduce((sum, weight) => sum + weight, 0);
  return filled.map((weight) => (weight / total) * 100);
}

function basisPointsOf(percent: number): number {
  return Math.max(1, Math.round(percent * 100));
}

function twipsOf(percent: number, contentPx: number): number {
  return Math.max(1, Math.round((percent / 100) * contentPx * 15));
}

/** Percentages → the basis points written into `colwidth` (never below 1). */
export function percentWeights(percents: number[]): number[] {
  return percents.map(basisPointsOf);
}

/**
 * Percentages → twips against the page's text width (1 px = 15 twips), the unit
 * Word wants: a column is a length there, not a proportion (docx.ts).
 */
export function columnTwips(percents: number[], contentPx: number): number[] {
  return percents.map((percent) => twipsOf(percent, contentPx));
}

/** The `colwidth` array of a cell that starts at `col` and covers `colspan`. */
export function cellColwidth(weights: number[], col: number, colspan: number): number[] {
  const last = weights[weights.length - 1] ?? 1;
  return Array.from({ length: colspan }, (_, i) => weights[col + i] ?? last);
}

function colWidthStyle(percent: number): string {
  return `${round2(percent)}%`;
}

function syncColElements(colgroup: HTMLElement, count: number): NodeListOf<ChildNode> {
  while (colgroup.childNodes.length > count) {
    colgroup.removeChild(colgroup.lastChild as Node);
  }
  while (colgroup.childNodes.length < count) {
    colgroup.appendChild(document.createElement("col"));
  }
  return colgroup.childNodes;
}

function applyTableStyle(table: HTMLTableElement, style: unknown): void {
  if (typeof style === "string" && style) table.setAttribute("data-table-style", style);
  else table.removeAttribute("data-table-style");
}

function applyTablePadding(table: HTMLTableElement, attrs: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(cellPaddingVars(cellPaddingOf(attrs)))) {
    table.style.setProperty(name, value);
  }
}

function isChromeMutation(
  mutation: { type: string; target: Node },
  table: HTMLTableElement,
  colgroup: HTMLElement,
): boolean {
  return (
    mutation.type === "attributes" &&
    (mutation.target === table || colgroup.contains(mutation.target))
  );
}

/**
 * The live table: the colgroup carries the widths as percentages and the table
 * stays at 100% of the text column. This is the node view; the static paths (the
 * print sheet, the HTML export) get the same colgroup from the node's `toDOM`.
 */
export class TableWidthView {
  node: PMNode;
  dom: HTMLElement;
  table: HTMLTableElement;
  colgroup: HTMLElement;
  contentDOM: HTMLElement;

  constructor(node: PMNode) {
    this.node = node;
    this.dom = document.createElement("div");
    this.dom.className = "tableWrapper";
    this.table = this.dom.appendChild(document.createElement("table"));
    this.table.style.width = "100%";
    this.colgroup = this.table.appendChild(document.createElement("colgroup"));
    this.contentDOM = this.table.appendChild(document.createElement("tbody"));
    this.writeColumns();
    this.writeStyle();
    this.writePadding();
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.writeColumns();
    this.writeStyle();
    this.writePadding();
    return true;
  }

  /** The view owns the table's chrome; only the rows are ProseMirror's. */
  ignoreMutation(mutation: { type: string; target: Node }): boolean {
    return isChromeMutation(mutation, this.table, this.colgroup);
  }

  /** Il margine interno, come variabili CSS: lo stesso nome nel foglio di stile. */
  private writePadding(): void {
    applyTablePadding(this.table, this.node.attrs);
  }

  /** Lo stile della tabella è un attributo del nodo: la vista lo porta sul DOM. */
  private writeStyle(): void {
    applyTableStyle(this.table, this.node.attrs.tableStyle);
  }

  private writeColumns(): void {
    const percents = columnPercents(columnWeights(this.node));
    const cols = syncColElements(this.colgroup, percents.length);
    percents.forEach((percent, i) => {
      const style = colWidthStyle(percent);
      const col = cols[i] as HTMLElement;
      if (col.style.width !== style) col.style.width = style;
    });
  }
}
