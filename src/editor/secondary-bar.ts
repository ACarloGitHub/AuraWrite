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
import { setPressed } from "../ui/pressed";

export type SecondaryRow =
  | "find"
  | "context"
  | "paragraph"
  | "margins"
  | "tabs"
  | "ocr";

interface RowSpec {
  /** The element that is the row. */
  id: string;
  /** The class that means "shown" — absent when the row is shown by default. */
  show: string | null;
  /** The class that means "not shown" — absent when the row has no hide class. */
  hide: string | null;
  /** Per l'uscita quando le righe visibili sono troppe (vedi `row-stack.ts`). */
  category: RowCategory;
  /**
   * Il comando che apre e chiude la riga. La riga è il fatto (non una modalità che le
   * sopravvive) e questo è l'unico punto che la scrive, quindi è qui che il pulsante lo dice.
   * Le righe che invece sono una modalità — Paragraph e Tabs — hanno il loro proprietario.
   */
  buttonId?: string;
  /**
   * Una riga che non sta nel flusso della colonna: la sua posizione la scrive il
   * suo modulo (il righello delle tabulazioni), e qui si governa solo se si vede.
   */
  floating?: boolean;
}

const ROWS: Record<SecondaryRow, RowSpec> = {
  find: { id: "find-bar", show: null, hide: "hidden", category: "ricerca" },
  // La barra dell'oggetto selezionato: immagini, tabelle, riquadri, forme, fumetti.
  context: { id: "image-toolbar", show: "image-toolbar--visible", hide: null, category: "insert" },
  // Il paragrafo e le tabulazioni sono toolbar distinte, nella stessa categoria:
  // quando le righe visibili sono troppe, esce la più vecchia del gruppo.
  paragraph: { id: "paragraph-toolbar", show: null, hide: "hidden", category: "format" },
  margins: { id: "margins-panel", show: "visible", hide: null, category: "format", buttonId: "btn-margins" },
  // Il righello è l'elemento flottante della toolbar Tabs, non una toolbar a sé:
  // resta fuori dal flusso, ma entra nel conteggio e nelle categorie come le altre.
  tabs: { id: "tab-ruler", show: null, hide: null, category: "format", floating: true },
  ocr: { id: "ocr-bar", show: null, hide: "hidden", category: "ricerca", buttonId: "btn-ocr" },
};

/** The six row keys, in the order the table declares them. */
function rowKeys(): SecondaryRow[] {
  return Object.keys(ROWS) as SecondaryRow[];
}

const stack = createRowStack(
  rowKeys().map((row) => ({ id: row, category: ROWS[row].category })),
);

/** L'ultima fotografia scritta nel documento: pila visibile, nell'ordine. */
let applied: string | null = null;

/** The visible rows, in stack order (top to bottom). */
function visibleRows(): SecondaryRow[] {
  return stack.visible() as SecondaryRow[];
}

/** Paint one row: its button, its show/hide classes and, when floating, the hidden attribute. */
function paintRow(row: SecondaryRow, isShown: boolean): void {
  const spec = ROWS[row];
  const element = document.getElementById(spec.id);
  if (!element) return;
  if (spec.buttonId) setPressed(document.getElementById(spec.buttonId), isShown);
  if (spec.show) element.classList.toggle(spec.show, isShown);
  if (spec.hide) element.classList.toggle(spec.hide, !isShown);
  // Una riga flottante non sta nel flusso: la sua visibilità è l'attributo, non
  // un trasloco nel documento (il righello ha già la sua posizione).
  if (spec.floating) element.hidden = !isShown;
}

/** Put the visible rows of the column back in stack order, just before the sheet. */
function placeVisibleRows(visible: SecondaryRow[]): boolean {
  // L'ordine di vista non è quello del markup: le righe visibili si rimettono in fila
  // nell'ordine della pila, subito prima della zona del foglio. Le righe flottanti
  // restano dove sono: non sono figlie della colonna.
  const column = document.querySelector<HTMLElement>(".editor-column");
  const anchor = column?.querySelector<HTMLElement>(":scope > .zona-foglio") ?? null;
  if (!column || !anchor) return false;
  for (const row of visible) {
    if (ROWS[row].floating) continue;
    const element = document.getElementById(ROWS[row].id);
    if (element) column.insertBefore(element, anchor);
  }
  return true;
}

/**
 * L'unico punto che scrive la visibilità delle righe nel documento, e il loro ordine.
 *
 * Quando la pila non è cambiata non tocca niente: spostare i nodi a ogni transazione
 * mentre il puntatore è premuto su una × fa perdere il clic (il nodo si muove fra la
 * pressione e il rilascio), ed è la ragione per cui alcune righe non si chiudevano.
 */
function applyRowVisibility(): void {
  const visible = visibleRows();
  const snapshot = visible.join("|");
  if (snapshot === applied) return;
  const shown = new Set(visible);
  for (const row of rowKeys()) {
    paintRow(row, shown.has(row));
  }
  if (!placeVisibleRows(visible)) return;
  applied = snapshot;
}

/** Apply the change to the stack: a silent closure does not bring an evicted row back. */
function changeRow(row: SecondaryRow, isOpen: boolean, silent: boolean): void {
  if (isOpen) stack.open(row);
  else if (silent) stack.hide(row);
  else stack.close(row);
}

/** Apre o chiude una riga, e lascia che sia la regola a decidere che cosa si vede.
 * `silent` per le righe che si spengono da sole (l'ispettore senza selezione): chiudendole
 * non deve rientrare nessuno, perché non è un gesto dell'utente. */
export function setSecondaryRowOpen(
  row: SecondaryRow,
  isOpen: boolean,
  options: { silent?: boolean } = {},
): void {
  changeRow(row, isOpen, !!options.silent);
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

/** Whether a row is one of the visible ones right now. */
export function isSecondaryRowVisible(row: SecondaryRow): boolean {
  return visibleRows().includes(row);
}

/** Whether the focused element is inside the thing or on the button that opened it. */
function escapeBelongsTo(insideId: string, triggerId: string | null, active: HTMLElement | null): boolean {
  const inside = document.getElementById(insideId)?.contains(active ?? null) ?? false;
  const onTrigger = !!triggerId && active?.id === triggerId;
  return inside || onTrigger;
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
    if (!escapeBelongsTo(insideId, triggerId, active)) return;
    close();
  });
}