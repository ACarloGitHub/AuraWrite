// ============================================================================
// Il suggerimento dei comandi — uno solo per tutta la shell.
//
// I `title` nativi restano nell'accessibilità (il lettore di schermo e la
// tastiera continuano a vederli), ma il loro fumetto non: il ritardo è quello
// del sistema operativo e cambia da macchina a macchina. Qui il tempo è fisso,
// un secondo dal puntatore fermo sopra il comando, lo stesso per tutti.
//
// Come si sopprime il nativo senza toglierlo: finché il puntatore è sopra
// l'elemento il `title` viene tolto (il fumetto nativo parte solo se
// l'attributo c'è al momento del suo timer) e rimesso quando il puntatore
// esce. Chi naviga con la tastiera non passa di qui e il `title` non si
// accorge di niente.
// ============================================================================

/** Il tempo fisso, in millisecondi (Carlo, 28-11: un quinto meno di un secondo). */
const DELAY_MS = 800;

const tooltip = document.createElement("div");
tooltip.className = "aw-tooltip";
tooltip.setAttribute("role", "tooltip");
tooltip.hidden = true;

let timer = 0;
/** Il titolo tolto all'elemento puntato, da rimettere all'uscita. */
let held: { el: HTMLElement; title: string } | null = null;

/** Rimette il title tolto all'elemento puntato, se c'è. */
function restoreHeldTitle(): void {
  if (held) {
    held.el.setAttribute("title", held.title);
    held = null;
  }
}

function cancel(): void {
  if (timer) {
    window.clearTimeout(timer);
    timer = 0;
  }
  tooltip.hidden = true;
  restoreHeldTitle();
}

/** La coordinata verticale del fumetto: sotto, o sopra se sotto non c'è posto. */
function tooltipTop(rect: DOMRect): number {
  // Sotto il comando; sopra i comandi in fondo alla finestra (il footer), dove
  // sotto non c'è posto.
  const below = rect.bottom + 6;
  const above = rect.top - tooltip.offsetHeight - 6;
  return below + tooltip.offsetHeight > window.innerHeight ? Math.max(4, above) : below;
}

/** La coordinata orizzontale del fumetto, dentro i bordi della finestra. */
function tooltipLeft(rect: DOMRect): number {
  return Math.min(
    Math.max(4, Math.round(rect.left + rect.width / 2 - tooltip.offsetWidth / 2)),
    window.innerWidth - tooltip.offsetWidth - 4,
  );
}

/** Mette il fumetto sotto (o sopra) l'elemento, dentro la finestra. */
function placeTooltip(el: HTMLElement): void {
  const rect = el.getBoundingClientRect();
  tooltip.style.top = `${tooltipTop(rect)}px`;
  tooltip.style.left = `${tooltipLeft(rect)}px`;
}

function show(el: HTMLElement, text: string): void {
  tooltip.textContent = text;
  tooltip.hidden = false;
  placeTooltip(el);
}

/** Tiene il titolo e accende il timer della comparsa. */
function holdTitle(el: HTMLElement, title: string): void {
  held = { el, title };
  el.removeAttribute("title");
  timer = window.setTimeout(() => {
    timer = 0;
    show(el, title);
  }, DELAY_MS);
}

/**
 * Aggancia il suggerimento a tutta l'app: un solo ascoltatore delegato, nessun
 * elemento da registrare. Chiamata una volta, all'avvio.
 */
export function setupCommandTooltips(): void {
  document.body.appendChild(tooltip);

  document.addEventListener("pointerover", (event) => {
    const el = (event.target as HTMLElement | null)?.closest<HTMLElement>("[title]");
    if (!el || el === tooltip) {
      cancel();
      return;
    }
    const title = el.getAttribute("title") ?? "";
    if (!title.trim()) {
      cancel();
      return;
    }
    if (held?.el === el) return;
    cancel();
    holdTitle(el, title);
  });

  document.addEventListener("pointerout", (event) => {
    if (!held) return;
    // Un passaggio su un figlio non è un'uscita: il fumetto resta dov'è.
    if (event.relatedTarget && held.el.contains(event.relatedTarget as Node)) return;
    cancel();
  });

  document.addEventListener("pointerdown", cancel, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancel();
  });
  window.addEventListener("blur", cancel);
}
