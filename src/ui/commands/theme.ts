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
import type { UiCommandBehavior } from "./registry";
import { stateCommand } from "./click";
import { themeState, zoomState } from "./state";
import { setInputValue } from "./value";

const SLIDER_MIN = 50;
const SLIDER_MAX = 200;
const ZOOM_SLIDER = "zoom-slider";
const readZoom = zoomState();

function zoomSliderValue(value: string | number): number {
  const wanted = Number(value);
  if (!Number.isFinite(wanted) || wanted < SLIDER_MIN || wanted > SLIDER_MAX) {
    throw new Error(
      `"${ZOOM_SLIDER}" takes a number from ${SLIDER_MIN} to ${SLIDER_MAX}, not "${value}"`,
    );
  }
  return Math.round(wanted);
}

function zoomSliderCommand(): UiCommandBehavior {
  return {
    name: ZOOM_SLIDER,
    run: () => {
      const element = document.getElementById(ZOOM_SLIDER) as HTMLInputElement | null;
      if (!element) throw new Error(`no control with id "${ZOOM_SLIDER}" is in the page`);
      element.click();
    },
    state: readZoom,
    set: (value) => {
      setInputValue(ZOOM_SLIDER, zoomSliderValue(value));
    },
  };
}

export const THEME_COMMANDS: UiCommandBehavior[] = [
  ...["theme-light", "theme-dark", "theme-custom"].map((name) =>
    stateCommand(name, themeState()),
  ),
  ...["btn-zoom-in", "btn-zoom-out"].map((name) => stateCommand(name, readZoom)),
  zoomSliderCommand(),
  // The View menu's two zoom entries: the same step as the footer's buttons, and
  // easy to point at in a demonstration of the menu.
  stateCommand("btn-view-zoom-in", readZoom),
  stateCommand("btn-view-zoom-out", readZoom),
];
