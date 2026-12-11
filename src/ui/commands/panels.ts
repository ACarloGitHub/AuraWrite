/**
 * The panels, the windows and the tabs of the Preferences.
 *
 * These are the controls that change what is on screen without touching the
 * document: the five rail panels, the Layers window, the Preferences window with
 * its fourteen tabs, the keyboard help, the two wizards, the onboarding notice
 * and the project export window.
 *
 * A rail panel goes through `togglePanel`/`setPanelOpen` — the same function the
 * button calls, which also writes the button's `aria-pressed`. Everything else
 * gives the click a person gives. No listener is rewritten.
 */
import type { UiCommand } from "./registry";
import { clickCommand, clickCommands } from "./click";
import { setPanelOpen, togglePanel, type RailPanel } from "../panels";

const RAIL: { id: string; panel: RailPanel; what: string }[] = [
  { id: "btn-projects", panel: "projects", what: "Open or close the Projects panel" },
  { id: "btn-suggestions", panel: "suggestions", what: "Open or close the Suggestions panel" },
  { id: "btn-ebooks", panel: "ebooks", what: "Open or close the Ebooks panel" },
  { id: "btn-ai", panel: "ai", what: "Open or close the AI panel" },
  { id: "btn-mcp", panel: "mcp", what: "Open or close the MCP panel" },
];

const PANEL_COMMANDS: UiCommand[] = [
  ...RAIL.map(({ id, panel, what }) => ({
    name: id,
    area: "panels",
    what,
    run: () => {
      togglePanel(panel);
    },
    set: (value: string | number) => {
      // "open" / "closed" — so a demonstration can leave a known state behind.
      const wanted = String(value).toLowerCase();
      if (wanted !== "open" && wanted !== "closed") {
        throw new Error(`"${id}" takes "open" or "closed", not "${value}"`);
      }
      setPanelOpen(panel, wanted === "open");
    },
  })),
  {
    name: "ai-close",
    area: "panels",
    what: "Close the AI panel",
    run: () => {
      setPanelOpen("ai", false);
    },
  },
  {
    name: "mcp-close",
    area: "panels",
    what: "Close the MCP panel",
    run: () => {
      setPanelOpen("mcp", false);
    },
  },

  // ---- Windows ----
  clickCommand("btn-layers", "windows", "Open or close the Layers window"),
  clickCommand("layers-close", "windows", "Close the Layers window"),
  clickCommand("btn-preferences", "windows", "Open the Preferences window"),
  clickCommand("preferences-close", "windows", "Close the Preferences window"),
  clickCommand("btn-keyboard-help", "windows", "Open the keyboard shortcuts window"),
  clickCommand("keyboard-help-close", "windows", "Close the keyboard shortcuts window"),
  clickCommand("export-project-close", "windows", "Close the project export window"),
  clickCommand("export-project-cancel", "windows", "Cancel the project export"),

  // ---- The Preferences tabs: one command each, so a demonstration can land on
  // the right page before touching anything. The Agent tab is excluded.
  ...clickCommands(
    "preferences",
    [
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
    ],
    (id) => `Show the «${id.slice("pref-tab-".length)}» page of the Preferences`,
  ),

  // ---- Wizards and notices ----
  ...clickCommands("wizards", [
    "ai-wizard-close",
    "ai-wizard-back",
    "ai-wizard-skip",
    "ai-wizard-next",
    "ocr-ai-wizard-close",
    "ocr-ai-wizard-back",
    "ocr-ai-wizard-skip",
    "ocr-ai-wizard-next",
    "embeddings-onboarding-close",
    "embeddings-onboarding-skip",
  ], (id) => `Press «${id}»`),
];

export { PANEL_COMMANDS };