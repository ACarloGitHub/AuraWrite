/**
 * The theme and the zoom: two things a demonstration changes often, and both are
 * a state of the window rather than a change to the document.
 *
 * The theme goes through the buttons in the identity row, which are the only door
 * that writes the choice (`setupThemeChoice` in `main.ts`: it paints, saves and
 * updates the icon). The zoom goes through the two buttons and the slider of the
 * footer, the same three doors a person uses — `applyZoom` stays the only writer
 * of `currentZoom`.
 */
import type { UiCommand } from "./registry";
import { clickById, clickCommand } from "./click";
import { themeState } from "./state";

/** Write a value the way a person writes it: set it, then let the listener hear it. */
export function setInputValue(id: string, value: string | number): void {
  const element = document.getElementById(id) as
    | HTMLInputElement
    | HTMLSelectElement
    | HTMLTextAreaElement
    | null;
  if (!element) throw new Error(`no field with id "${id}" is in the page`);

  const text = String(value);
  const isNumberField = element instanceof HTMLInputElement && (element.type === "range" || element.type === "number");
  if (isNumberField) {
    const asNumber = Number(text);
    if (!Number.isFinite(asNumber)) throw new Error(`"${id}" takes a number, not "${text}"`);
    element.value = String(asNumber);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  if (element instanceof HTMLSelectElement && ![...element.options].some((o) => o.value === text)) {
    throw new Error(`"${id}" has no option "${text}"`);
  }
  element.value = text;
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

const SLIDER_MIN = 50;
const SLIDER_MAX = 200;

const ZOOM_COMMANDS: UiCommand[] = [
  {
    name: "zoom-slider",
    area: "zoom",
    what: `Set the zoom percentage (${SLIDER_MIN}–${SLIDER_MAX})`,
    run: () => {
      const element = document.getElementById("zoom-slider") as HTMLInputElement | null;
      if (!element) throw new Error('no control with id "zoom-slider" is in the page');
      element.click();
    },
    state: zoomState,
    set: (value) => {
      const wanted = Number(value);
      if (!Number.isFinite(wanted) || wanted < SLIDER_MIN || wanted > SLIDER_MAX) {
        throw new Error(
          `"zoom-slider" takes a number from ${SLIDER_MIN} to ${SLIDER_MAX}, not "${value}"`,
        );
      }
      setInputValue("zoom-slider", Math.round(wanted));
    },
  },
];

/** The zoom, as the footer writes it. */
function zoomState(): string {
  const text = document.getElementById("zoom-level")?.textContent?.trim();
  return text && text.length > 0 ? text : "unknown";
}

export const THEME_COMMANDS: UiCommand[] = [
  { ...clickCommand("theme-light", "theme", "Use the light theme"), state: themeState() },
  { ...clickCommand("theme-dark", "theme", "Use the dark theme"), state: themeState() },
  { ...clickCommand("theme-custom", "theme", "Use the custom theme"), state: themeState() },
  { ...clickCommand("btn-zoom-in", "zoom", "Zoom in by one step"), state: zoomState },
  { ...clickCommand("btn-zoom-out", "zoom", "Zoom out by one step"), state: zoomState },
  ...ZOOM_COMMANDS,
  {
    // The View menu's two zoom entries: the same step as the footer's buttons, and
    // easy to point at in a demonstration of the menu.
    name: "btn-view-zoom-in",
    area: "zoom",
    what: "Zoom in from the View menu (the same step)",
    run: () => clickById("btn-view-zoom-in"),
    state: zoomState,
  },
  {
    name: "btn-view-zoom-out",
    area: "zoom",
    what: "Zoom out from the View menu (the same step)",
    run: () => clickById("btn-view-zoom-out"),
    state: zoomState,
  },
];