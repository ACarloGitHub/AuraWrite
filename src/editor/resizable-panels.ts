/**
 * Resizable side panels (AI chat, projects, suggestions, MCP, ebooks).
 * Extracted verbatim from main.ts (2026-08-21, refactoring plan step 1.6).
 *
 * CRITICAL: widths are persisted as sub-fields of the "aurawrite-preferences"
 * localStorage key (same key as the preferences store) — never change the
 * key or the sub-field names, or saved panel widths are orphaned.
 */
const STORAGE_KEY = "aurawrite-preferences";
const DEFAULTS = { ai: 360, projects: 320, suggestions: 320, mcp: 320, ebooks: 320 } as const;
const MIN = { ai: 200, projects: 180, suggestions: 200, mcp: 200, ebooks: 200 } as const;
const MAX_RATIO = { ai: 0.8, projects: 0.6, suggestions: 0.6, mcp: 0.6, ebooks: 0.6 } as const;
const STORAGE_KEYS = {
  ai: "aiChatPanelWidth",
  projects: "projectPanelWidth",
  suggestions: "suggestionsPanelWidth",
  mcp: "mcpPanelWidth",
  ebooks: "ebooksPanelWidth",
} as const;
const CSS_VARS = {
  ai: "--ai-panel-width",
  projects: "--project-panel-width",
  suggestions: "--suggestions-panel-width",
  mcp: "--mcp-panel-width",
  ebooks: "--ebooks-panel-width",
} as const;

type PanelKey = "ai" | "projects" | "suggestions" | "mcp" | "ebooks";
type Widths = Record<PanelKey, number>;
const LEFT_EDGED: ReadonlyArray<PanelKey> = ["ai", "mcp"];

/** A width limited to the panel's minimum and to the share of the window it may take. */
function clampedWidth(key: PanelKey, width: number, maxWidth: number): number {
  return Math.max(MIN[key], Math.min(width, maxWidth));
}

/** How far the pointer moved in the direction that widens the panel. */
function dragDelta(target: PanelKey, startX: number, clientX: number): number {
  return LEFT_EDGED.includes(target) ? startX - clientX : clientX - startX;
}

/** The saved widths, on top of the defaults; unknown or non-numeric fields are ignored. */
function loadWidths(): Widths {
  const out: Widths = { ...DEFAULTS };
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      for (const k of Object.keys(STORAGE_KEYS) as PanelKey[]) {
        const v = parsed[STORAGE_KEYS[k]];
        if (typeof v === "number") out[k] = v;
      }
    }
  } catch { /* fall through */ }
  return out;
}

/** Writes the five widths back into the preferences object, keeping its other fields. */
function saveWidths(w: Widths): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    for (const k of Object.keys(STORAGE_KEYS) as PanelKey[]) {
      parsed[STORAGE_KEYS[k]] = w[k];
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
  } catch (e) {
    console.warn("[resize] failed to save panel widths:", e);
  }
}

/** Applies the saved widths (clamped) to the five CSS variables of the document. */
function applyWidths(): void {
  const w = loadWidths();
  const root = document.documentElement;
  for (const k of Object.keys(STORAGE_KEYS) as PanelKey[]) {
    root.style.setProperty(CSS_VARS[k], clampedWidth(k, w[k], window.innerWidth * MAX_RATIO[k]) + "px");
  }
}

/** The panel a resize handle names; `null` when the name is unknown. */
function panelKeyOf(target: string | undefined): PanelKey | null {
  if (!target || !(target in STORAGE_KEYS)) return null;
  return target as PanelKey;
}

/** The widths with one panel's width replaced. */
function widthsWith(widths: Widths, key: PanelKey, value: number): Widths {
  return { ...widths, [key]: value };
}

export function setupResizablePanels(): void {
  applyWidths();
  window.addEventListener("resize", applyWidths);

  let widths = loadWidths();

  document.querySelectorAll<HTMLElement>(".panel-resize-handle").forEach((handle) => {
    const target = panelKeyOf(handle.dataset.resize);
    if (!target) return;

    handle.addEventListener("dblclick", (e) => {
      e.preventDefault();
      widths = widthsWith(widths, target, DEFAULTS[target]);
      saveWidths(widths);
      applyWidths();
    });

    handle.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = widths[target];
      const maxWidth = window.innerWidth * MAX_RATIO[target];
      handle.classList.add("panel-resize-handle--active");

      const onMove = (ev: MouseEvent) => {
        const next = clampedWidth(target, startWidth + dragDelta(target, startX, ev.clientX), maxWidth);
        widths = widthsWith(widths, target, next);
        document.documentElement.style.setProperty(CSS_VARS[target], next + "px");
      };

      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        handle.classList.remove("panel-resize-handle--active");
        saveWidths(widths);
      };

      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
  });
}
