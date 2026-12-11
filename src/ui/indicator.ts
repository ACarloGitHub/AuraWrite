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
 */

const INDICATOR_ID = "aw-agent-indicator";
const MARKED_CLASS = "aw-agent-marked";
const DEFAULT_MS = 1800;

export interface IndicateOutcome {
  ok: boolean;
  error?: string;
  name?: string;
  rect?: { x: number; y: number; width: number; height: number };
}

let hideTimer: number | undefined;
let marked: Element | null = null;

/** Take the indicator away now. Safe to call when there is none. */
export function clearAgentIndicator(): void {
  if (hideTimer !== undefined) {
    window.clearTimeout(hideTimer);
    hideTimer = undefined;
  }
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

  clearAgentIndicator();

  const box = element.getBoundingClientRect();
  const marker = document.createElement("div");
  marker.id = INDICATOR_ID;
  marker.setAttribute("aria-hidden", "true");
  // Read by the verification tool: which control is being pointed at.
  marker.dataset.pointing = name;
  marker.style.left = `${Math.round(box.left + box.width / 2)}px`;
  marker.style.top = `${Math.round(box.top + box.height)}px`;
  document.body.appendChild(marker);

  element.classList.add(MARKED_CLASS);
  marked = element;

  hideTimer = window.setTimeout(() => clearAgentIndicator(), Math.max(200, ms));

  return {
    ok: true,
    name,
    rect: {
      x: Math.round(box.left),
      y: Math.round(box.top),
      width: Math.round(box.width),
      height: Math.round(box.height),
    },
  };
}