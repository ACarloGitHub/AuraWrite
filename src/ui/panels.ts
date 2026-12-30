/**
 * Who says whether a side panel is open.
 *
 * The five rail panels are one fact each — "this one is open" — and before this
 * module that fact was written by hand in thirteen places across five files:
 * the five toggles, and eight other doors that open or close a panel from the
 * outside (the `aurawrite:wiki-changed` and `aurawrite:web-activity` events, a
 * programmatic AI message, File > import for ebooks, the × of each panel).
 * Eight of those were not toggles, so they could leave the button behind.
 *
 * The open class is the truth; the button's `aria-pressed` is derived from it
 * here and nowhere else. Callers keep their own work — reloading the plan list,
 * the ebook notice, starting suggestions mode, the AI selection highlight — and
 * read the return value of `togglePanel`/`setPanelOpen` to know whether
 * anything changed.
 */
import { setPressed } from "./pressed";

export type RailPanel = "ai" | "projects" | "suggestions" | "mcp" | "ebooks";

interface PanelRefs {
  panelId: string;
  buttonId: string;
}

const PANELS: Record<RailPanel, PanelRefs> = {
  ai: { panelId: "ai-panel", buttonId: "btn-ai" },
  projects: { panelId: "project-panel", buttonId: "btn-projects" },
  suggestions: { panelId: "suggestions-panel", buttonId: "btn-suggestions" },
  mcp: { panelId: "mcp-panel", buttonId: "btn-mcp" },
  ebooks: { panelId: "ebook-panel", buttonId: "btn-ebooks" },
};

/** Il pannello di una chiave, se e' nel documento. */
function panelElement(key: RailPanel): HTMLElement | null {
  return document.getElementById(PANELS[key].panelId);
}

/** Allinea il pulsante della chiave allo stato del pannello. */
function setPanelPressed(key: RailPanel, open: boolean): void {
  setPressed(document.getElementById(PANELS[key].buttonId), open);
}

/** Applica lo stato al pannello e dice se e' cambiato. */
function changePanelVisibility(panel: HTMLElement, open: boolean): boolean {
  const changed = panel.classList.contains("hidden") === open;
  if (changed) panel.classList.toggle("hidden", !open);
  return changed;
}

/**
 * A panel that is not in the document yet (mount order, a page without the
 * shell) is not open: callers can ask before the markup exists.
 */
export function isPanelOpen(key: RailPanel): boolean {
  const panel = panelElement(key);
  return panel ? !panel.classList.contains("hidden") : false;
}

/**
 * Put the panel in the wanted state and make the button say it. Idempotent: a
 * door that opens an already open panel changes nothing, and the return value
 * tells the caller whether the state actually moved — which is what decides if
 * the opening work (a list reload, a first-time notice) has to run.
 */
export function setPanelOpen(key: RailPanel, open: boolean): boolean {
  const panel = panelElement(key);
  if (!panel) return false;
  const changed = changePanelVisibility(panel, open);
  setPanelPressed(key, open);
  return changed;
}

/** Flip the panel and answer with its new state. */
export function togglePanel(key: RailPanel): boolean {
  const open = !isPanelOpen(key);
  setPanelOpen(key, open);
  return open;
}