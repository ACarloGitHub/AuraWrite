// ============================================================================
// The rows under the first toolbar — one owner for all of them.
//
// Three rows live between the first toolbar and the editor: the find bar, the
// contextual bar of elements and tables, and the OCR bar. Each one used to open
// and close on its own, with its own idiom (two carried `.hidden`, one a
// `--visible` modifier) and no place in the code knew that all three existed —
// so a fourth mechanism was free to be invented any day, and a feature ended up
// owning a row without anyone deciding it.
//
// They are NOT one bar, and they never compete, because they are not the same
// thing: the contextual row is an inspector (it follows the selection and the
// caret), find and OCR are tasks (a state, a lifecycle, a running job with its
// progress and its Stop). A task must be able to stay open while the inspector
// follows the caret into a table, and the OCR must keep its Stop reachable while
// the document is edited. So the rows stay independent; what they gain here is a
// single owner: the id, the idiom and the order in the document are declared
// once, in this table.
//
// The order below is the order of `index.html`: find, contextual, OCR. A feature
// that inspects something becomes a SECTION of the contextual row; a feature
// that is a task declares its row here. Nothing else opens a row of its own.
// ============================================================================

export type SecondaryRow = "find" | "context" | "spacing" | "margins" | "ocr";

interface RowSpec {
  /** The element that is the row. */
  id: string;
  /** The class that means "shown" — absent when the row is shown by default. */
  show: string | null;
  /** The class that means "not shown" — absent when the row has no hide class. */
  hide: string | null;
}

const ROWS: Record<SecondaryRow, RowSpec> = {
  find: { id: "find-bar", show: null, hide: "hidden" },
  context: { id: "image-toolbar", show: "image-toolbar--visible", hide: null },
  // Le due righe del paragrafo e della pagina: stanno sotto la barra come la ricerca e
  // l'OCR, con il loro titolo e la loro ×. Non sono scatole volanti: la loro forma è quella
  // di una riga (`concepts/gui-shell-state.md`, difetti 4 e 6).
  spacing: { id: "spacing-panel", show: "visible", hide: null },
  margins: { id: "margins-panel", show: "visible", hide: null },
  ocr: { id: "ocr-bar", show: null, hide: "hidden" },
};

/**
 * What the markup says at startup: all three rows are closed (find and OCR carry
 * `hidden`, the contextual one has no `--visible`). The state is kept here so the
 * toggles do not have to read the DOM back.
 */
const open: Record<SecondaryRow, boolean> = {
  find: false,
  context: false,
  spacing: false,
  margins: false,
  ocr: false,
};

/** Show or hide one row. The only writer of a row's class in the whole code. */
export function setSecondaryRowOpen(row: SecondaryRow, isOpen: boolean): void {
  open[row] = isOpen;
  const spec = ROWS[row];
  const element = document.getElementById(spec.id);
  if (!element) return;
  if (spec.show) element.classList.toggle(spec.show, isOpen);
  if (spec.hide) element.classList.toggle(spec.hide, !isOpen);
}

/** Turn a row over; returns the state it now has. */
export function toggleSecondaryRow(row: SecondaryRow): boolean {
  setSecondaryRowOpen(row, !open[row]);
  return open[row];
}

/**
 * Esc closes what the writer opened. ONE rule for every row and every section of
 * the secondary bar: the key acts when the focus is inside the thing (its own
 * controls) or on the button of the first toolbar that turned it on — the same
 * gesture for all of them, whichever one it is.
 *
 * A press anywhere else is ignored: Esc keeps doing what it already did in the
 * editor, in a table, in a formula and in the dropdowns, because this listener
 * never sees those.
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