// ============================================================================
// Ordinamento delle righe di una tabella.
//
// Una tabella si ordina per una colonna, in su o in giù, come testo o come numero
// (con il numero «9» che viene prima di «10», cosa che come testo non succede).
// La riga di intestazione resta in cima; le righe di corpo si riordinano tutte
// intere, con i loro attributi, il loro formato e i loro riquadri.
//
// L'ordinamento è **stabile**: due righe con la stessa chiave restano nell'ordine
// in cui erano. È quello che permette le tre chiavi senza costruirle: si ordina
// prima la meno importante, poi la più importante, e il risultato è lo stesso di
// un ordinamento a tre chiavi (Word e LibreOffice fanno così).
//
// Una tabella con celle unite in verticale non si ordina: le righe non sono più
// intercambiabili, e il risultato sarebbe una tabella rotta. Il comando rifiuta
// invece di indovinare.
// ============================================================================

import type { Node as PMNode } from "prosemirror-model";
import { TableMap } from "prosemirror-tables";
import { numericValueOf } from "./table-formula";

export type SortDirection = "asc" | "desc";
export type SortType = "text" | "number";

export interface SortSpec {
  /** 0-based column the sort reads. */
  column: number;
  direction: SortDirection;
  type: SortType;
}

/**
 * Un testo si confronta all'italiana, lettera per lettera: «10» viene prima di
 * «3», come nell'ordinamento per testo di Word. Chi vuole i numeri in ordine li
 * ordina come numeri.
 */
const COLLATOR = new Intl.Collator("it", { sensitivity: "base" });

/** Una cella della riga nella griglia: il nodo, la colonna dove parte, quanto copre. */
interface GridCell {
  cell: PMNode;
  start: number;
  span: number;
  rowspan: number;
}

/** La posizione della riga di testa, se la tabella ne ha una. */
function headerRowIndex(table: PMNode): number {
  const first = table.firstChild;
  if (!first || first.childCount === 0) return -1;
  let header = true;
  first.forEach((cell) => {
    if (cell.type.name !== "table_header") header = false;
  });
  return header ? 0 : -1;
}

/** Quanto copre una cella in una direzione: almeno 1, numero o stringa. */
function spanOf(value: unknown): number {
  return Math.max(1, Number(value) || 1);
}

/** Le celle di ogni riga nell'ordine della griglia, con la loro colonna d'inizio. */
function rowCells(row: PMNode): GridCell[] {
  const cells: GridCell[] = [];
  let col = 0;
  row.forEach((cell) => {
    const span = spanOf(cell.attrs.colspan);
    const rowspan = spanOf(cell.attrs.rowspan);
    cells.push({ cell, start: col, span, rowspan });
    col += span;
  });
  return cells;
}

/** Il testo che una riga ha nella colonna della chiave, o `null` se non la copre. */
function keyTextOf(row: PMNode, column: number): string | null {
  for (const { cell, start, span } of rowCells(row)) {
    if (column >= start && column < start + span) return cell.textContent;
  }
  return null;
}

/** Una cella che copre più righe: la riga non si può ordinare. */
function hasVerticalMerge(row: PMNode): boolean {
  return rowCells(row).some(({ rowspan }) => rowspan > 1);
}

/** Una riga di corpo con la sua chiave già letta e la posizione di partenza. */
interface SortEntry {
  row: PMNode;
  index: number;
  text: string;
  number: number | null;
}

/** La chiave di una riga: il testo della colonna e, se serve, il suo numero. */
function sortKeyOf(row: PMNode, spec: SortSpec): { text: string; number: number | null } {
  const text = keyTextOf(row, spec.column) ?? "";
  return { text, number: spec.type === "number" ? numericValueOf(text) : null };
}

/** L'ordine di due voci: numero mancante in fondo, pareggio stabile, verso per le chiavi diverse. */
function compareEntries(a: SortEntry, b: SortEntry, spec: SortSpec): number {
  if (spec.type === "number") {
    // Un numero manca? Va in fondo, sempre, in tutti e due i versi.
    const aMissing = a.number === null;
    const bMissing = b.number === null;
    if (aMissing && bMissing) return a.index - b.index;
    if (aMissing) return 1;
    if (bMissing) return -1;
  }
  const order =
    spec.type === "number"
      ? (a.number ?? 0) - (b.number ?? 0)
      : COLLATOR.compare(a.text, b.text);
  if (order === 0) return a.index - b.index; // stabile: il pareggio non si inverte
  return spec.direction === "asc" ? order : -order;
}

/**
 * La tabella con le righe di corpo ordinate, o `null` quando non si può: colonna
 * che non esiste, tabella con celle unite in verticale.
 */
export function sortTableRows(table: PMNode, spec: SortSpec): PMNode | null {
  const rows: PMNode[] = [];
  table.forEach((row) => rows.push(row));
  const header = headerRowIndex(table);
  const body = rows.slice(header + 1);
  if (body.length < 2) return table;

  // Una cella che copre più righe tiene insieme righe che l'ordinamento vorrebbe
  // separate: qui non si prova nemmeno.
  for (const row of body) {
    if (hasVerticalMerge(row)) return null;
  }
  if (spec.column < 0 || spec.column >= TableMap.get(table).width) return null;

  const keyed: SortEntry[] = body.map((row, index) => ({ row, index, ...sortKeyOf(row, spec) }));

  keyed.sort((a, b) => compareEntries(a, b, spec));

  const ordered = keyed.map((entry) => entry.row);
  return table.type.create(table.attrs, header >= 0 ? [rows[header], ...ordered] : ordered);
}
