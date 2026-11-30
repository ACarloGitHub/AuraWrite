// ============================================================================
// Le righe che si aprono sotto la prima barra — un solo proprietario.
//
// Le righe sono: la ricerca, la riga contestuale (i comandi dell'oggetto selezionato), il
// paragrafo, la pagina, le tabulazioni e l'OCR. Non sono la stessa cosa: la riga
// contestuale è un ispettore (segue la selezione), ricerca e OCR sono lavori con un ciclo
// di vita e il loro Stop. Non competono, e possono stare aperte insieme.
//
// Governo (deciso da Carlo il 2026-11-30): si vedono insieme al massimo TRE righe; alla
// quarta esce la più vecchia della sua categoria, o la più vecchia in assoluto se la sua
// categoria è vuota; le righe uscite restano in memoria e rientrano quando si libera un
// posto, con l'età del rientro. La regola sta in `row-stack.ts`, senza DOM.
//
// Questo file è l'unico che scrive nel documento: la tabella dichiara, per ogni riga, il
// suo id, la classe che la mostra, la classe che la nasconde e la categoria. Nessun altro
// modulo tocca quelle classi.
// ============================================================================

import { createRowStack, type RowCategory } from "./row-stack";

export type SecondaryRow = "find" | "context" | "spacing" | "margins" | "tabs" | "ocr";

interface RowSpec {
  /** The element that is the row. */
  id: string;
  /** The class that means "shown" — absent when the row is shown by default. */
  show: string | null;
  /** The class that means "not shown" — absent when the row has no hide class. */
  hide: string | null;
  /** Per l'uscita quando le righe visibili sono troppe (vedi `row-stack.ts`). */
  category: RowCategory;
}

const ROWS: Record<SecondaryRow, RowSpec> = {
  find: { id: "find-bar", show: null, hide: "hidden", category: "ricerca" },
  // Le due righe del paragrafo e della pagina: stanno sotto la barra come la ricerca e
  // l'OCR, con il loro titolo e la loro ×. Non sono scatole volanti.
  context: { id: "image-toolbar", show: "image-toolbar--visible", hide: null, category: "insert" },
  spacing: { id: "spacing-panel", show: "visible", hide: null, category: "format" },
  margins: { id: "margins-panel", show: "visible", hide: null, category: "format" },
  tabs: { id: "tab-controls", show: null, hide: "hidden", category: "format" },
  ocr: { id: "ocr-bar", show: null, hide: "hidden", category: "ricerca" },
};

const stack = createRowStack(
  (Object.keys(ROWS) as SecondaryRow[]).map((row) => ({ id: row, category: ROWS[row].category })),
);

/** L'ultima fotografia scritta nel documento: pila visibile, nell'ordine. */
let applied: string | null = null;

/**
 * L'unico punto che scrive la visibilità delle righe nel documento, e il loro ordine.
 *
 * Quando la pila non è cambiata non tocca niente: spostare i nodi a ogni transazione
 * mentre il puntatore è premuto su una × fa perdere il clic (il nodo si muove fra la
 * pressione e il rilascio), ed è la ragione per cui alcune righe non si chiudevano.
 */
function applyRowVisibility(): void {
  const visible = stack.visible() as SecondaryRow[];
  const snapshot = visible.join("|");
  if (snapshot === applied) return;
  const shown = new Set(visible);
  for (const row of Object.keys(ROWS) as SecondaryRow[]) {
    const spec = ROWS[row];
    const element = document.getElementById(spec.id);
    if (!element) continue;
    const isShown = shown.has(row);
    if (spec.show) element.classList.toggle(spec.show, isShown);
    if (spec.hide) element.classList.toggle(spec.hide, !isShown);
  }
  // L'ordine di vista non è quello del markup: le righe visibili si rimettono in fila
  // nell'ordine della pila, subito prima della zona del foglio.
  const column = document.querySelector<HTMLElement>(".editor-column");
  const anchor = column?.querySelector<HTMLElement>(":scope > .zona-foglio") ?? null;
  if (!column || !anchor) return;
  for (const row of visible) {
    const element = document.getElementById(ROWS[row].id);
    if (element) column.insertBefore(element, anchor);
  }
  applied = snapshot;
}

/** Apre o chiude una riga, e lascia che sia la regola a decidere che cosa si vede.
 * `silent` per le righe che si spengono da sole (l'ispettore senza selezione): chiudendole
 * non deve rientrare nessuno, perché non è un gesto dell'utente. */
export function setSecondaryRowOpen(
  row: SecondaryRow,
  isOpen: boolean,
  options: { silent?: boolean } = {},
): void {
  if (isOpen) stack.open(row);
  else if (options.silent) stack.hide(row);
  else stack.close(row);
  applyRowVisibility();
}

/** Turn a row over; returns the state it now has. */
export function toggleSecondaryRow(row: SecondaryRow): boolean {
  setSecondaryRowOpen(row, !stack.isOpen(row));
  return stack.isOpen(row);
}

/** Whether a row is open, whether or not it is one of the visible ones. */
export function isSecondaryRowOpen(row: SecondaryRow): boolean {
  return stack.isOpen(row);
}

/**
 * Esc closes what the writer opened. ONE rule for every row and every section of the
 * secondary bar: the key acts when the focus is inside the thing (its own controls) or
 * on the button of the first toolbar that turned it on — the same gesture for all of
 * them, whichever one it is.
 *
 * A press anywhere else is ignored: Esc keeps doing what it already did in the editor, in
 * a table, in a formula and in the dropdowns, because this listener never sees those.
 */
export function closeOnEscape(insideId: string, triggerId: string | null, close: () => void): void {
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const active = document.activeElement as HTMLElement | null;
    const inside = document.getElementById(insideId)?.contains(active ?? null) ?? false;
    const onTrigger = !!triggerId && active?.id === triggerId;
    if (!inside && !onTrigger) return;
    close();
  });
}