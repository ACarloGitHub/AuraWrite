// ============================================================================
// Il segno di chiudere — uno solo, per tutto il programma.
//
// `circle-x` di Lucide (ISC), dal catalogo scelto: «una sola forma per il gesto di
// chiudere» — barre, pannelli, finestre, avvisi (Carlo, 2026-11-27; `icone/scelte.md`
// gruppo 13, `icone/APPLICAZIONE.md` regola 2). Prima ogni punto del programma aveva la
// sua: ✕, ×, &times;, «Close». La griglia è quella del catalogo: 24 × 24, tratto 1,5,
// estremità arrotondate, `currentColor`, 16 px dentro i comandi.
//
// Non è il segno di «togliere un valore» (il colore, il bordo, la filigrana): quelli
// restano la loro ×, perché non chiudono niente.
// ============================================================================

export const CLOSE_ICON =
  '<svg class="segno-chiudi" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<circle cx="12" cy="12" r="10" />' +
  '<path d="m15 9-6 6" />' +
  '<path d="m9 9 6 6" />' +
  "</svg>";

const CLOSE_BUTTON_SELECTOR =
  ".modal-close, .aw-layers__close, .color-picker-close, .export-ebook-close, " +
  ".export-ebook-help-close, .synonym-popup__close, .download-progress-close, " +
  ".suggestions-panel__toggle, .error-toast-close";

function closeButtons(root: Document | HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(CLOSE_BUTTON_SELECTOR));
}

function paintCloseIcon(pulsante: HTMLElement): void {
  if (pulsante.querySelector(".segno-chiudi")) return;
  pulsante.innerHTML = CLOSE_ICON;
}

/**
 * Mette il segno dentro i pulsanti di chiusura che non passano dal markup — gli avvisi e
 * le finestre costruite dal codice. Si chiama una volta, dopo che il markup è nel
 * documento: chi crea un pulsante dopo deve usare `CLOSE_ICON` da sé.
 */
export function applyCloseIcon(root: Document | HTMLElement): void {
  for (const pulsante of closeButtons(root)) {
    paintCloseIcon(pulsante);
  }
}