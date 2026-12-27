// ============================================================================
// I puntini di una barra: quello che non ci sta in due righe va lì dentro.
//
// Regola di Carlo: ogni barra usa al massimo DUE righe; quello che avanza scende
// nei puntini, con il numero, e ogni voce della lista fa lo stesso lavoro del
// comando che ha preso il posto. Nessuna barra scorre di lato.
//
// La decisione di che cosa scende è della regola pura (`bar-fit.ts`). Qui c'è il
// documento: si misura, si spostano i comandi dentro il menu e si rimettono al
// loro posto quando tornano. Si sposta il comando vero, non una copia: la voce
// della lista è il pulsante stesso, quindi fa quello che faceva in barra, con i
// suoi ascoltatori e il suo stato acceso/spento. Anche i separatori si spostano
// (si nascondono): uno resta in piedi solo fra due comandi che ci sono.
//
// Due trappole già pagate (02-12):
//   - un ricalcolo non si salta mai per via della larghezza: se la finestra si
//     riallarga, i comandi devono rientrare;
//   - mentre si scrive, gli osservatori tacciono, altrimenti il ricalcolo si
//     richiama da solo all'infinito.
//
// Le sezioni della barra dell'oggetto sono contenitori `display: contents`: non
// occupano spazio, quindi si scende nei loro figli per trovare i comandi veri.
// ============================================================================

import { countRows, fitBar, MAX_BAR_ROWS } from "./bar-fit";
import { positionDropdown } from "./dropdown-position";
import { isCommandRow } from "./ribbon";

/** I separatori non entrano nella lista e non si lasciano mai in piedi da soli. */
const SEPARATOR_CLASSES = ["image-toolbar__separator", "toolbar__separator", "ribbon__sep", "dropdown-divider"];

export interface BarOverflowOptions {
  /** La barra da sistemare. */
  bar: HTMLElement;
  /** Il contenitore dei puntini: il pulsante e la sua lista. */
  dots: HTMLElement;
  /** La lista dentro i puntini. */
  menu: HTMLElement;
  /**
   * La prima barra tiene i comandi dentro i gruppi. Per ritirare i singoli
   * comandi, e non i gruppi, si scende dentro `.toolbar-group`.
   */
  flatGroups?: boolean;
}

export interface BarOverflow {
  /** Rimisura subito, senza aspettare il prossimo giro. */
  measure(): void;
  /** Ferma il ricovero: la barra mostra un altro contenuto e i comandi sono fuori. */
  pause(): void;
  /** Riprende il ricovero dopo che i comandi sono tornati al loro posto. */
  resume(): void;
}

function isSeparator(node: HTMLElement): boolean {
  return SEPARATOR_CLASSES.some((name) => node.classList.contains(name));
}

/**
 * I comandi della barra, nell'ordine visivo: salta puntini, nascosti, tendine
 * chiuse e pannelli dei margini; scende nei contenitori `display: contents`,
 * nelle file appiattite del nastro e, con `flatGroups`, nei `.toolbar-group`.
 */
function collectFlexItems(bar: HTMLElement, dots: HTMLElement, flatGroups: boolean): HTMLElement[] {
  const found: HTMLElement[] = [];
  const walk = (root: HTMLElement): void => {
    for (const child of Array.from(root.children) as HTMLElement[]) {
      if (child === dots || dots.contains(child) || child.hidden) continue;
      if (child.classList.contains("dropdown-menu") && !isCommandRow(child)) continue;
      if (child.classList.contains("margins-dropdown__panel")) continue;
      const display = getComputedStyle(child).display;
      if (display === "none") continue;
      if (
        display === "contents" ||
        isCommandRow(child) ||
        (flatGroups && child.classList.contains("toolbar-group"))
      ) {
        walk(child);
        continue;
      }
      found.push(child);
    }
  };
  walk(bar);
  return found;
}

/** Quante righe occupano questi comandi nel documento, nell'ordine dato. */
function measureRows(nodes: readonly HTMLElement[]): number {
  return countRows(
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    }),
  );
}

/**
 * Le larghezze naturali, senza il restringimento che il browser applica quando
 * la riga è piena. Misurando la larghezza già stretta la barra non manderebbe
 * mai niente nei puntini: si limiterebbe a schiacciare i campi.
 *
 * Si prende il rettangolo, senza i margini: la × della riga ha un margine
 * automatico che spinge a destra, e il browser lo riporta come *tutto lo spazio
 * libero* — contarlo faceva sembrare la barra piena e mandava ogni comando nei
 * puntini. I margini dei separatori restano fuori dal conto: se la stima è un
 * po' larga, la verifica sulle righe rimanda giù quello che avanza.
 */
function naturalWidths(nodes: readonly HTMLElement[]): number[] {
  const previous = nodes.map((node) => node.style.flexShrink);
  for (const node of nodes) node.style.flexShrink = "0";
  const widths = nodes.map((node) => Math.ceil(node.getBoundingClientRect().width));
  nodes.forEach((node, index) => {
    node.style.flexShrink = previous[index];
  });
  return widths;
}

/** Mette un segnaposto nascosto prima del comando e lo ritorna. */
function createHomeBefore(node: HTMLElement): HTMLElement {
  const home = document.createElement("span");
  home.hidden = true;
  home.dataset.barHome = "";
  node.before(home);
  return home;
}

/** Nasconde l'elenco dei puntini e dice al pulsante che è chiuso. */
function closeDotsMenu(menu: HTMLElement, button: HTMLElement): void {
  menu.classList.add("hidden");
  button.setAttribute("aria-expanded", "false");
}

/** Apre l'elenco (posizionandolo prima di mostrarlo) o lo chiude. */
function toggleDotsMenu(button: HTMLElement, menu: HTMLElement): void {
  if (menu.classList.contains("hidden")) {
    positionDropdown(button, menu);
    menu.classList.remove("hidden");
    button.setAttribute("aria-expanded", "true");
  } else {
    closeDotsMenu(menu, button);
  }
}

/** Sposta nei puntini quello che è stato ritirato; i separatori si spengono. */
function parkRetreated(
  menu: HTMLElement,
  movable: readonly HTMLElement[],
  retreating: ReadonlySet<number>,
  hideSeparatorNode: (node: HTMLElement) => void,
): void {
  menu.replaceChildren();
  for (const index of [...retreating].sort((a, b) => a - b)) {
    const node = movable[index];
    if (!node) continue;
    if (isSeparator(node)) {
      hideSeparatorNode(node);
      continue;
    }
    const row = document.createElement("div");
    row.className = "bar-dots__row";
    row.appendChild(node);
    menu.appendChild(row);
  }
}

/** Un separatore non resta in coda: se è l'ultimo rimasto, esce anche lui. */
function trimTrailingSeparators(movable: readonly HTMLElement[], retreating: Set<number>): void {
  for (;;) {
    const last = movable.filter((_, index) => !retreating.has(index)).at(-1);
    if (!last || !isSeparator(last)) return;
    retreating.add(movable.indexOf(last));
  }
}

/** La larghezza dei puntini: si mostra per misurarla, senza dipingerla. */
function dotsWidthOf(dots: HTMLElement): number {
  dots.hidden = false;
  dots.style.visibility = "hidden";
  const width = Math.ceil(dots.getBoundingClientRect().width);
  dots.style.visibility = "";
  return width;
}

/** La larghezza utile della barra: il contenuto, senza i margini interni né i pinned. */
function availableBarWidth(bar: HTMLElement, style: CSSStyleDeclaration, pinnedWidth: number): number {
  return (
    bar.clientWidth -
    parseFloat(style.paddingLeft) -
    parseFloat(style.paddingRight) -
    pinnedWidth
  );
}

export function setupBarOverflow({ bar, dots, menu, flatGroups = false }: BarOverflowOptions): BarOverflow {
  const button = dots.querySelector<HTMLElement>("button") ?? dots;
  /** Un segnaposto al posto di ogni comando: si torna sempre lì, anche da dentro il menu. */
  const homes = new Map<HTMLElement, HTMLElement>();
  /** I separatori nascosti da noi: quelli nascosti dall'app restano nascosti. */
  const hiddenSeparators = new Set<HTMLElement>();
  /** Ciò che scriviamo noi, per non far ripartire il ricalcolo da soli. */
  const written = new Set<HTMLElement>();
  let observer: ResizeObserver | null = null;
  let busy = false;
  let pending = false;
  let paused = false;
  let retries = 0;
  /** La misura dell'ultima sistemazione: l'osservatore parla solo se cambia. */
  let settledWidth = -1;
  let settledHeight = -1;
  let scheduled: ReturnType<typeof setTimeout> | null = null;

  const visible = (): boolean => bar.clientWidth > 0;

  const remember = (): void => {
    for (const node of collectFlexItems(bar, dots, flatGroups)) {
      if (homes.has(node)) continue;
      homes.set(node, createHomeBefore(node));
    }
  };

  const showSeparator = (node: HTMLElement): void => {
    if (!hiddenSeparators.delete(node)) return;
    node.hidden = false;
    written.add(node);
  };

  const hideSeparator = (node: HTMLElement): void => {
    if (node.hidden) return;
    node.hidden = true;
    hiddenSeparators.add(node);
    written.add(node);
  };

  /** Rimette ogni comando al suo posto, scopre i separatori, svuota la lista. */
  const restoreAll = (): void => {
    for (const [node, home] of homes) {
      if (!home.isConnected) continue;
      home.before(node);
      if (isSeparator(node)) showSeparator(node);
    }
    menu.replaceChildren();
  };

  const close = (): void => closeDotsMenu(menu, button);

  /**
   * Il ricalcolo passa da un timer, non dalla richiesta di disegno: quella può
   * non arrivare (finestra nascosta, ridimensionamento in corso) o arrivare a
   * raffica, e in entrambi i casi la barra restava ferma com'era.
   */
  const schedule = (): void => {
    if (scheduled !== null) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      measure();
    }, 16);
  };

  const measure = (): void => {
    if (paused) {
      dots.hidden = true;
      close();
      return;
    }
    if (busy) {
      pending = true;
      return;
    }

    // Barra chiusa: tutto torna al suo posto. Riaprendola non si eredita la
    // larghezza che aveva quando è stata chiusa.
    if (!visible()) {
      restoreAll();
      dots.hidden = true;
      close();
      settledWidth = 0;
      settledHeight = 0;
      return;
    }

    busy = true;
    written.clear();
    try {
      restoreAll();
      remember();

      const style = getComputedStyle(bar);
      const gap = parseFloat(style.columnGap) || 0;
      const items = collectFlexItems(bar, dots, flatGroups);
      // I comandi inchiodati (la × della riga) non si spostano mai: il loro
      // spazio si toglie prima di decidere.
      const pinned = items.filter((node) => node.dataset.barPin !== undefined);
      const movable = items.filter((node) => node.dataset.barPin === undefined);
      const widths = naturalWidths(movable).map((width, index) => ({
        id: String(index),
        width,
      }));
      const pinnedWidth = naturalWidths(pinned).reduce(
        (sum, width) => sum + width + gap,
        0,
      );
      const available = availableBarWidth(bar, style, pinnedWidth);

      // Una barra appena accesa può non avere ancora la sua larghezza: se si
      // decidesse adesso, scenderebbe tutto nei puntini per finta.
      if (available < 80 && retries < 5) {
        retries += 1;
        pending = true;
        return;
      }
      retries = 0;

      const dotsWidth = dotsWidthOf(dots);

      const fit = fitBar(widths, { available, gap, dotsWidth });
      const retreating = new Set<number>(fit.retreat.map((id) => Number(id)));
      const keptMovable = (): HTMLElement[] =>
        movable.filter((_, index) => !retreating.has(index));
      const keptAll = (): HTMLElement[] => [...keptMovable(), ...pinned];

      const park = (): void => {
        parkRetreated(menu, movable, retreating, hideSeparator);
      };

      const trimSeparators = (): void => {
        trimTrailingSeparators(movable, retreating);
      };

      // La regola stima; il documento conferma. Se dopo lo spostamento restano tre
      // righe (un campo più stretto, un margine), scende ancora un comando.
      for (let guard = 0; guard <= movable.length; guard += 1) {
        park();
        if (measureRows(keptAll()) <= MAX_BAR_ROWS) break;
        trimSeparators();
        park();
        const last = keptMovable().at(-1);
        if (!last) break;
        retreating.add(movable.indexOf(last));
      }
      // Un separatore resta in piedi solo fra due comandi che ci sono: se l'ultimo
      // comando è sceso, scende anche quello che lo separava.
      if (retreating.size > 0) {
        trimSeparators();
        park();
      }

      const count = menu.childElementCount;
      dots.hidden = retreating.size === 0;
      if (dots.hidden) close();
      if (count > 0) button.dataset.count = String(count);
      else button.removeAttribute("data-count");
    } finally {
      busy = false;
      settledWidth = bar.clientWidth;
      settledHeight = bar.clientHeight;
      if (pending) {
        pending = false;
        schedule();
      }
    }
  };

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleDotsMenu(button, menu);
  });

  document.addEventListener("click", (event) => {
    if (dots.contains(event.target as Node)) return;
    close();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });

  observer = new ResizeObserver(() => {
    if (paused) return;
    // Le sistemazioni cambiano l'altezza della barra: senza questo confronto
    // ogni sistemazione ne provocherebbe un'altra, per sempre.
    if (bar.clientWidth === settledWidth && bar.clientHeight === settledHeight) return;
    schedule();
  });
  observer.observe(bar);

  window.addEventListener("resize", schedule);

  // Una sezione che si spegne o si accende non cambia la larghezza: lo dice solo
  // il markup. Si salta quello che scriviamo noi (segnaposto, separatori, puntini).
  const mutations = new MutationObserver((records) => {
    if (paused) return;
    for (const record of records) {
      const target = record.target as HTMLElement;
      if (written.has(target)) continue;
      if (dots.contains(target)) continue;
      if (target.dataset.barHome !== undefined) continue;
      measure();
      return;
    }
  });
  mutations.observe(bar, { attributes: true, attributeFilter: ["hidden", "class"], subtree: true });

  schedule();

  return {
    measure,
    pause(): void {
      paused = true;
      dots.hidden = true;
      close();
      if (scheduled !== null) {
        clearTimeout(scheduled);
        scheduled = null;
      }
    },
    resume(): void {
      paused = false;
      settledWidth = -1;
      settledHeight = -1;
      schedule();
    },
  };
}