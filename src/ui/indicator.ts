/**
 * The agent's own indicator.
 *
 * It is not the mouse pointer. The person's pointer stays theirs — two things
 * fighting for one cursor is unpleasant, and the person must always be able to
 * use their own — and this one cannot click: it only says «look here». The
 * action itself goes through a command, so what the pointer shows and what the
 * program does cannot disagree.
 *
 * It marks the control and leaves by itself. No animation: motion would fight
 * with a person reading the screen, and with a recording.
 *
 * The mark is a small arrow drawn here, not an emoji and not a font glyph: the
 * same shape on every machine and in every theme.
 */

const INDICATOR_ID = "aw-agent-indicator";
const MARKED_CLASS = "aw-agent-marked";
const DEFAULT_MS = 1800;
/** The mark is a square of this side, placed corner to corner with the control. */
const MARK = 26;

/**
 * The arrow: the tip sits at the bottom-right of the box, the tail goes up and to
 * the left. Placed corner to corner, the mark points at the control without ever
 * covering it.
 */
const ARROW_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M21 21 3.5 12.6l7.4-1.2L15.5 3 21 21Z" fill="#3b82f6" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>
</svg>`;

export interface IndicateOutcome {
  ok: boolean;
  error?: string;
  name?: string;
  rect?: { x: number; y: number; width: number; height: number };
}

let hideTimer: number | undefined;
let marked: Element | null = null;

/** Ferma il timer dell'indicatore, se ce n'è uno acceso. */
function stopHideTimer(): void {
  if (hideTimer !== undefined) {
    window.clearTimeout(hideTimer);
    hideTimer = undefined;
  }
}

/** Take the indicator away now. Safe to call when there is none. */
export function clearAgentIndicator(): void {
  stopHideTimer();
  marked?.classList.remove(MARKED_CLASS);
  marked = null;
  document.getElementById(INDICATOR_ID)?.remove();
}

/**
 * Point at a control. It does not run it: `indicate` is for explaining, `run` is
 * for doing.
 */
export function indicateUiControl(name: string, ms: number = DEFAULT_MS): IndicateOutcome {
  const element = document.getElementById(name);
  if (!element) {
    return { ok: false, error: `no control with id "${name}" is in the page` };
  }
  return indicateElement(element, name, ms);
}

/** L'esito quando il controllo non ha un box sullo schermo: niente da puntare. */
function notOnScreen(name: string): IndicateOutcome {
  return {
    ok: false,
    name,
    error: `"${name}" is not on screen right now: it is inside a closed menu, a closed panel, or a toolbar tab that is not open, so there is nothing to point at.`,
  };
}

/** Il marcatore: il div con la freccia, il nome puntato e l'angolo fuori dal controllo. */
function createMarker(name: string, box: DOMRect): HTMLElement {
  const marker = document.createElement("div");
  marker.id = INDICATOR_ID;
  marker.setAttribute("aria-hidden", "true");
  // Read by the verification tool: which control is being pointed at.
  marker.dataset.pointing = name;
  marker.innerHTML = ARROW_SVG;
  // The tip lands on the control's upper-left corner, two pixels out: near enough
  // to say «this one», far enough never to cover the control's own sign or word.
  marker.style.left = `${Math.round(box.left - MARK)}px`;
  marker.style.top = `${Math.round(box.top - MARK)}px`;
  return marker;
}

/** Il rettangolo del controllo come lo riporta l'esito: quattro numeri arrotondati. */
function roundedRect(box: DOMRect): { x: number; y: number; width: number; height: number } {
  return {
    x: Math.round(box.left),
    y: Math.round(box.top),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
}

/**
 * The same mark, on an element the caller already has: a control the code created
 * has no id to look up, so the registry hands the element over directly.
 */
export function indicateElement(element: Element, name: string, ms: number = DEFAULT_MS): IndicateOutcome {

  clearAgentIndicator();

  const box = element.getBoundingClientRect();
  // A control inside a closed menu, a closed panel or a tab that is not shown has an empty
  // box: the arrow would land off screen while the answer said «pointing» — a lie (seen on
  // 2026-12-14 with quote, which lived only inside the Decorations menu). Say it instead.
  if (box.width === 0 || box.height === 0) {
    return notOnScreen(name);
  }
  document.body.appendChild(createMarker(name, box));

  element.classList.add(MARKED_CLASS);
  marked = element;

  hideTimer = window.setTimeout(() => clearAgentIndicator(), Math.max(200, ms));

  return {
    ok: true,
    name,
    rect: roundedRect(box),
  };
}