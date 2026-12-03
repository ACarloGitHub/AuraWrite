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
// suoi ascoltatori e il suo stato acceso/spento.
//
// Le sezioni della barra dell'oggetto sono contenitori `display: contents`: non
// occupano spazio, quindi si scende nei loro figli per trovare i comandi veri.
// ============================================================================

import { fitBar, MAX_BAR_ROWS } from "./bar-fit";
import { positionDropdown } from "./dropdown-position";

/** I separatori non entrano nella lista e non si lasciano mai in coda alla barra. */
const SEPARATOR_CLASSES = ["image-toolbar__separator", "toolbar__separator"];

export interface BarOverflowOptions {
  /** La barra da sistemare. */
  bar: HTMLElement;
  /** Il contenitore dei puntini: il pulsante e la sua lista. */
  dots: HTMLElement;
  /** La lista dentro i puntini. */
  menu: HTMLElement;
}

export interface BarOverflow {
  /** Rimisura subito, senza aspettare il prossimo giro. */
  measure(): void;
}

function isSeparator(node: HTMLElement): boolean {
  return SEPARATOR_CLASSES.some((name) => node.classList.contains(name));
}

export function setupBarOverflow({ bar, dots, menu }: BarOverflowOptions): BarOverflow {
  const button = dots.querySelector<HTMLElement>("button") ?? dots;
  /** Un segnaposto al posto di ogni comando: si torna sempre lì, anche da dentro il menu. */
  const homes = new Map<HTMLElement, HTMLElement>();
  let busy = false;
  let pending = false;
  let lastWidth = -1;
  let lastCount = -1;

  const visible = (): boolean => bar.clientWidth > 0;

  const flexItems = (): HTMLElement[] => {
    const found: HTMLElement[] = [];
    const walk = (root: HTMLElement): void => {
      for (const child of Array.from(root.children) as HTMLElement[]) {
        if (child === dots || child.hidden) continue;
        if (getComputedStyle(child).display === "contents") {
          walk(child);
          continue;
        }
        found.push(child);
      }
    };
    walk(bar);
    return found;
  };

  const remember = (): void => {
    for (const node of flexItems()) {
      if (homes.has(node)) continue;
      const home = document.createElement("span");
      home.hidden = true;
      home.dataset.barHome = "";
      node.before(home);
      homes.set(node, home);
    }
  };

  /** Rimette ogni comando al suo posto e svuota la lista. */
  const restoreAll = (): void => {
    for (const [node, home] of homes) {
      if (home.isConnected) home.before(node);
    }
    menu.replaceChildren();
  };

  const rows = (nodes: readonly HTMLElement[]): number => {
    const tops = new Set<number>();
    for (const node of nodes) tops.add(Math.round(node.getBoundingClientRect().top));
    return tops.size;
  };

  const close = (): void => {
    menu.classList.add("hidden");
    button.setAttribute("aria-expanded", "false");
  };

  const measure = (): void => {
    if (busy) {
      pending = true;
      return;
    }
    if (!visible()) {
      dots.hidden = true;
      close();
      lastWidth = 0;
      return;
    }

    busy = true;
    try {
      restoreAll();
      remember();

      const style = getComputedStyle(bar);
      const gap = parseFloat(style.columnGap) || 0;
      const items = flexItems();
      // I comandi inchiodati (la × della riga, che deve restare raggiungibile)
      // non si spostano mai: il loro spazio si toglie prima di decidere.
      const pinned = items.filter((node) => node.dataset.barPin !== undefined);
      const movable = items.filter((node) => node.dataset.barPin === undefined);
      const widths = movable.map((node, index) => ({
        id: String(index),
        width: Math.ceil(node.getBoundingClientRect().width),
      }));
      const pinnedWidth = pinned.reduce(
        (sum, node) => sum + Math.ceil(node.getBoundingClientRect().width) + gap,
        0,
      );
      const available =
        bar.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight) -
        pinnedWidth;

      // La larghezza dei puntini: si mostra per misurarla, senza dipingerla.
      dots.hidden = false;
      dots.style.visibility = "hidden";
      const dotsWidth = Math.ceil(dots.getBoundingClientRect().width);
      dots.style.visibility = "";

      const fit = fitBar(widths, { available, gap, dotsWidth });
      const retreating = new Set<number>(fit.retreat.map((id) => Number(id)));
      const keptMovable = (): HTMLElement[] =>
        movable.filter((_, index) => !retreating.has(index));
      const keptAll = (): HTMLElement[] => [...keptMovable(), ...pinned];

      /** Sposta nei puntini quello che è stato ritirato, in ordine visivo. */
      const park = (): void => {
        menu.replaceChildren();
        for (const index of [...retreating].sort((a, b) => a - b)) {
          const node = movable[index];
          if (!node || isSeparator(node)) continue;
          const row = document.createElement("div");
          row.className = "bar-dots__row";
          row.appendChild(node);
          menu.appendChild(row);
        }
      };

      /** Un separatore non resta mai in coda: se è l'ultimo, esce anche lui. */
      const trimSeparators = (): void => {
        for (;;) {
          const last = keptMovable().at(-1);
          if (!last || !isSeparator(last)) return;
          retreating.add(movable.indexOf(last));
        }
      };

      // La regola stima; il documento conferma. Se dopo lo spostamento restano tre
      // righe (un campo più stretto, un margine), scende ancora un comando.
      for (let guard = 0; guard <= movable.length; guard += 1) {
        trimSeparators();
        park();
        if (rows(keptAll()) <= MAX_BAR_ROWS) break;
        const last = keptMovable().at(-1);
        if (!last) break;
        retreating.add(movable.indexOf(last));
      }
      trimSeparators();
      park();

      const count = menu.childElementCount;
      dots.hidden = retreating.size === 0;
      if (dots.hidden) close();
      if (count > 0) button.dataset.count = String(count);
      else button.removeAttribute("data-count");
      lastWidth = bar.clientWidth;
      lastCount = count;
    } finally {
      busy = false;
    }

    if (pending) {
      pending = false;
      requestAnimationFrame(measure);
    }
  };

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (menu.classList.contains("hidden")) {
      positionDropdown(button, menu);
      menu.classList.remove("hidden");
      button.setAttribute("aria-expanded", "true");
    } else {
      close();
    }
  });

  document.addEventListener("click", (event) => {
    if (dots.contains(event.target as Node)) return;
    close();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });

  let frame = 0;
  const schedule = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      // Il cambio di altezza è quasi sempre il nostro: senza questa guardia ogni
      // sistemazione ne provocherebbe un'altra all'infinito.
      if (bar.clientWidth === lastWidth && lastCount >= 0) return;
      measure();
    });
  };

  new ResizeObserver(schedule).observe(bar);
  window.addEventListener("resize", schedule);

  // Una sezione che si spegne o si accende non cambia la larghezza: lo dice solo
  // il markup. Si salta quello che scriviamo noi (i segnaposto e i puntini).
  const mutations = new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target as HTMLElement;
      if (dots.contains(target)) continue;
      if (target.dataset.barHome !== undefined) continue;
      measure();
      return;
    }
  });
  mutations.observe(bar, { attributes: true, attributeFilter: ["hidden", "class"], subtree: true });

  requestAnimationFrame(measure);

  return { measure };
}