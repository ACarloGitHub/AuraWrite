/**
 * The panels, the windows and the tabs of the Preferences.
 *
 * These are the controls that change what is on screen without touching the
 * document: the five rail panels, the Layers window, the Preferences window with
 * its tabs, the keyboard help, the wizards, the onboarding notice and the
 * project export window.
 *
 * The names, the areas and the descriptions live in `index.html` (`data-cmd-*`).
 * Here there are only the commands that add a value, a state or a non-click
 * action to that click.
 */
import type { UiCommandBehavior } from "./registry";
import { stateCommand } from "./click";
import { visibilityState } from "./state";
import { isPanelOpen, setPanelOpen, togglePanel, type RailPanel } from "../panels";

/** The panel each rail button owns: the button and the panel share the command's name. */
const RAIL: { id: string; panel: RailPanel }[] = [
  { id: "btn-projects", panel: "projects" },
  { id: "btn-suggestions", panel: "suggestions" },
  { id: "btn-ebooks", panel: "ebooks" },
  { id: "btn-ai", panel: "ai" },
  { id: "btn-mcp", panel: "mcp" },
];

const WINDOW_STATES: readonly (readonly [string, string])[] = [
  ["btn-layers", "layers-panel"],
  ["layers-close", "layers-panel"],
  ["btn-preferences", "preferences-modal"],
  ["preferences-close", "preferences-modal"],
  ["btn-keyboard-help", "keyboard-help-modal"],
  ["keyboard-help-close", "keyboard-help-modal"],
];

const PREFERENCE_TABS: readonly string[] = [
  "pref-tab-general",
  "pref-tab-language",
  "pref-tab-ai-provider",
  "pref-tab-ai-behavior",
  "pref-tab-embeddings",
  "pref-tab-local-models",
  "pref-tab-llamacpp-params",
  "pref-tab-editor-data",
  "pref-tab-indexing-tools",
  "pref-tab-fonts",
  "pref-tab-security",
  "pref-tab-ocr",
  "pref-tab-maintenance",
];

/** Chiude il pannello indicato, senza toggle. */
function panelCloseCommand(name: string, panel: RailPanel): UiCommandBehavior {
  return {
    name,
    run: () => {
      setPanelOpen(panel, false);
    },
    state: () => railStateOf(panel),
  };
}

/** Il valore open/closed di un pannello, o l'errore se non è uno dei due. */
function panelOpenValueOf(id: string, value: string | number): boolean {
  // "open" / "closed" — so a demonstration can leave a known state behind.
  // A boolean is the mistake a model makes; say the words it must use.
  const wanted = String(value).toLowerCase();
  if (wanted !== "open" && wanted !== "closed") {
    throw new Error(`"${id}" takes "open" or "closed", not "${value}"`);
  }
  return wanted === "open";
}

/** Lo stato di un pannello laterale: open o closed. */
function railStateOf(panel: RailPanel): string {
  return isPanelOpen(panel) ? "open" : "closed";
}

/** Il comportamento di un pannello laterale: toggle, open/closed e stato. */
function railCommandOf(id: string, panel: RailPanel): UiCommandBehavior {
  return {
    name: id,
    run: () => {
      togglePanel(panel);
    },
    set: (value: string | number) => {
      setPanelOpen(panel, panelOpenValueOf(id, value));
    },
    state: () => railStateOf(panel),
  };
}

/** Lo stato di una scheda: shown se ha la classe active. */
function preferenceTabState(name: string): string {
  return document.getElementById(name)?.classList.contains("active") ? "shown" : "not shown";
}

const PANEL_COMMANDS: UiCommandBehavior[] = [
  ...RAIL.map(({ id, panel }) => railCommandOf(id, panel)),
  panelCloseCommand("ai-close", "ai"),
  panelCloseCommand("mcp-close", "mcp"),
  ...WINDOW_STATES.map(([name, windowId]) =>
    stateCommand(name, visibilityState(windowId, "open", "closed")),
  ),
  // The Preferences tabs: one command each, so a demonstration can land on the
  // right page before touching anything. The Agent tab is excluded.
  ...PREFERENCE_TABS.map((name) => ({
    name,
    state: () => preferenceTabState(name),
  })),
];

export { PANEL_COMMANDS };
