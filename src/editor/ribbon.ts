// ============================================================================
// Il nastro diviso per categoria — il cuore del guscio scelto.
//
// La barra di oggi è una fila unica di dodici gruppi: 59 controlli in fila, senza un filo
// che dica dove finisce un discorso e ne comincia un altro. Il disegno scelto da Carlo la
// divide in categorie (Home, Insert, Layout, View) e mette in ciascuna SOLO i comandi di
// quella categoria, divisi in gruppi dal filo verticale.
//
// Da dove viene la divisione: non da un'idea, dal **contratto dei comandi**
// (`wiki/raw/progetto-gui/comandi/comandi.json`), che per ogni controllo dichiara la
// categoria, il gruppo logico e l'ordine. Questo modulo non inventa niente: traduce quella
// tabella in contenitori veri.
//
// Come si costruisce: i nodi NON si ricreano, si spostano. Un pulsante si porta dietro i
// suoi ascoltatori, il suo id e il suo stato, quindi tutto il cablaggio esistente continua
// a funzionare senza sapere che è cambiato contenitore. Un blocco può essere un **gruppo
// intero** (quando il gruppo è una tendina con il suo pannello: margini, spaziatura,
// allineamento, elenchi, campi, decorazioni, tabulazioni) oppure un **elenco di controlli**
// presi da gruppi diversi.
//
// Fuori dalle categorie restano le azioni di finestra (`#misc-group`: scorciatoie,
// impostazioni, tema) e il ricovero (`#overflow-dropdown`): sono il margine della barra,
// non il corpo, e il modello le vuole all'estrema destra dopo il filo.
// ============================================================================

interface Block {
  /** Un gruppo che si sposta intero (con il suo pannello a tendina). */
  group?: string;
  /** Controlli presi da gruppi diversi, che formeranno un gruppo nuovo. */
  ids?: string[];
  /** Un menu a tendina che si apre in fila: i suoi comandi diventano pulsanti visibili. */
  flat?: string;
}

/**
 * Vero per i menu che il nastro ha appiattito in una fila di comandi (elenchi, allineamento).
 * Non sono più tendine: chi li apriva è stato tolto dal markup, quindi nasconderli vorrebbe
 * dire non poterli più riaprire — è il difetto per cui i quattro allineamenti sparivano al
 * primo clic nella barra.
 */
export function isCommandRow(node: Element | null): boolean {
  return node instanceof HTMLElement && node.dataset.fila === "1";
}

export const RIBBON: Record<string, Block[]> = {
  // L'ordine è quello del disegno (`prototipi/guscio-esterno.html`, COMANDI.home):
  // annulla/ripeti · carattere e corpo · colore e evidenziatore · B I U S · Style ·
  // allineamento · spaziatura · elenchi · tabulazioni. Aprire e salvare non stanno in
  // barra: sono nel menu File e nelle scorciatoie (Carlo, 26-11).
  home: [
    // Apri e salva: c'erano, li avevo tolti io, e non era una decisione di Carlo.
    { ids: ["btn-open-file", "btn-save-file"] },
    { ids: ["btn-undo", "btn-redo"] },
    { ids: ["sel-font-family", "sel-font-size"] },
    { ids: ["btn-text-color", "btn-highlight-toggle", "btn-highlight"] },
    {
      ids: [
        "btn-bold",
        "btn-italic",
        "btn-underline",
        "btn-strikethrough",
      ],
    },
    { ids: ["style-field"] },
    // Elenchi e allineamento non sono tendine: sono comandi in fila, separati dal filo
    // (Carlo, 27-11: «nell'originale non aveva un menu a tendina»).
    { flat: "align-menu" },
    { group: "spacing-group" },
    { flat: "list-menu" },
    // Quote e Code visibili accanto agli elenchi (Carlo, 14-12): il menu Decorations li aveva
    // solo lui, dietro un'icona senza parola. Le voci del menu restano.
    { ids: ["btn-blockquote", "btn-code-block"] },
    { group: "tabs-group" },
  ],
  // Insert: gli oggetti e i campi. L'ordine è quello di Word (Illustrations · Links · Text):
  // prima ciò che si vede sulla pagina — immagine, forma, fumetto, casella, nota — poi il
  // campo, poi il collegamento, che è un'altra cosa. L'interruzione di pagina non sta qui:
  // è la pagina, e vive in Page accanto alla vista a pagina e alle interruzioni automatiche.
  // L'importazione (OCR) non è un inserimento: sta nel menu Tools e apre la sua barra.
  insert: [
    { ids: ["btn-table", "btn-image", "btn-shapes", "btn-bubble", "btn-textbox"] },
    { group: "field-group" },
    { group: "decor-dropdown" },
    { ids: ["btn-link"] },
  ],
  // Page: la pagina — margini, vista a pagina A4, interruzioni automatiche e interruzione
  // manuale, cornice e filigrana. Formato pagina, orientamento e colonne arriveranno col
  // capitolo P. La stampa non è in barra: è voce del menu File.
  layout: [
    { group: "width-group" },
    { ids: ["btn-paged-mode", "btn-continuous-mode", "btn-cassie-pagination", "btn-page-break"] },
    { ids: ["btn-formatting-marks"] },
    { ids: ["btn-print", "btn-print-preview"] },
  ],
  // View: i segni della formattazione, poi i pannelli, poi lo zoom — l'ordine del disegno.
  // I pannelli restano nei rail: qui ci sono i loro gemelli, che premono il pulsante vero.
  view: [
    {
      ids: [
        "btn-view-projects",
        "btn-view-suggestions",
        "btn-view-ebooks",
        "btn-view-ai",
        "btn-view-mcp",
        "btn-view-layers",
        "btn-ocr",
      ],
    },
    { ids: ["btn-view-zoom-out", "btn-view-zoom-in"] },
  ],
};

function el(id: string): HTMLElement | null {
  return document.getElementById(id);
}

/** A vertical divider between two blocks of a category. */
function ribbonSeparator(): HTMLDivElement {
  const separator = document.createElement("div");
  separator.className = "ribbon__sep";
  return separator;
}

/** Turn a dropdown menu into a visible row of commands inside the ribbon. */
function flattenMenuInto(container: HTMLElement, menuId: string): void {
  const menu = el(menuId);
  // il pulsante che apriva la tendina sparita con lei: non deve restare in barra
  const gruppoOriginale = menu?.closest(".toolbar-group");
  const grilletto = gruppoOriginale?.querySelector(":scope > button");
  grilletto?.remove();
  if (!menu) return;
  menu.classList.remove("hidden");
  menu.classList.add("ribbon-flat");
  // Da qui in poi è una fila di comandi, non una tendina: nessuno la nasconde.
  menu.dataset.fila = "1";
  const group = document.createElement("div");
  group.className = "toolbar-group";
  // Id stabile anche per la fila appiattita: il ricovero la trova come
  // ogni altro gruppo.
  group.id = `grp-${menuId}`;
  group.appendChild(menu);
  container.appendChild(group);
}

/** New toolbar group holding the listed controls, moved in order. */
function controlsGroup(ids: readonly string[]): HTMLDivElement {
  const group = document.createElement("div");
  group.className = "toolbar-group";
  // Il ricovero cerca i gruppi per id: anche i gruppi nati qui (i blocchi per
  // controlli) ne hanno uno, derivato dal primo controllo — così, quando la
  // barra stringe, può scendere qualsiasi gruppo, non solo quelli vecchi.
  if (ids.length) group.id = `grp-${ids[0]}`;
  for (const id of ids) {
    const control = el(id);
    if (control) group.appendChild(control);
  }
  return group;
}

/** Build one category container and move its blocks inside. */
function categoryContainer(category: string, blocks: Block[]): HTMLElement {
  const container = document.createElement("div");
  container.className = "ribbon-cat hidden";
  container.dataset.cat = category;

  blocks.forEach((block, index) => {
    if (index > 0) container.appendChild(ribbonSeparator());

    if (block.flat) {
      flattenMenuInto(container, block.flat);
      return;
    }

    if (block.group) {
      const group = el(block.group);
      if (group) container.appendChild(group);
      return;
    }

    const group = controlsGroup(block.ids ?? []);
    if (group.children.length) container.appendChild(group);
  });

  return container;
}

/** Show one category container, mark its tab and let the bar re-measure. */
function showCategory(
  bar: HTMLElement,
  tabs: HTMLButtonElement[],
  category: string,
  onCategoryShown?: () => void,
): void {
  for (const container of Array.from(bar.querySelectorAll<HTMLElement>(".ribbon-cat"))) {
    container.classList.toggle("hidden", container.dataset.cat !== category);
  }
  for (const tab of tabs) {
    tab.setAttribute("aria-selected", String(tab.dataset.cat === category));
  }
  // Il ricovero misura i gruppi visibili: cambiare categoria è cambiare la misura.
  window.dispatchEvent(new Event("resize"));
  onCategoryShown?.();
}

/** Wire the tab buttons to the category containers and show the home category. */
function bindCategoryTabs(bar: HTMLElement, onCategoryShown?: () => void): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".tabs-row .tab"));
  for (const tab of tabs) {
    tab.addEventListener("click", () => showCategory(bar, tabs, tab.dataset.cat ?? "home", onCategoryShown));
  }
  showCategory(bar, tabs, "home", onCategoryShown);
}

/** Remove the toolbar groups left without any control after the moves. */
function removeEmptyGroups(bar: HTMLElement): void {
  // I gruppi che restano nella barra dopo lo spostamento sono gusci: o non hanno più figli,
  // o hanno solo il pulsante che apriva una tendina ormai appiattita nella fila. Non devono
  // restare — erano la DUPLICAZIONE che si vedeva in barra (List, Align e i loro pulsanti).
  for (const leftover of Array.from(bar.children)) {
    if (!(leftover instanceof HTMLElement)) continue;
    if (leftover.id === "misc-group" || leftover.id === "overflow-dropdown") continue;
    if (!leftover.classList.contains("toolbar-group")) continue;
    if (!leftover.querySelector("button, select, input")) leftover.remove();
  }
}

/**
 * Costruisce un contenitore per ogni categoria e ci sposta dentro i nodi veri.
 * Si chiama una volta, dopo che il markup è nel documento e prima del primo sync.
 */
export function setupRibbon(onCategoryShown?: () => void): void {
  const bar = document.querySelector<HTMLElement>(".toolbar");
  if (!bar) return;
  const overflow = el("overflow-dropdown");

  for (const [category, blocks] of Object.entries(RIBBON)) {
    const container = categoryContainer(category, blocks);

    // prima delle azioni di finestra e del ricovero: il corpo, poi il margine (misc,
    // poi i puntini, che sono l'ultima voce della barra — Carlo, 28-11)
    bar.insertBefore(container, el("misc-group") ?? overflow ?? null);
  }

  removeEmptyGroups(bar);

  bindCategoryTabs(bar, onCategoryShown);
}