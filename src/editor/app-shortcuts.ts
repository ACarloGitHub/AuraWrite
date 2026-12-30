/**
 * Global application keyboard shortcuts.
 * Extracted from main.ts (2026-08-21, refactoring plan step 1.6).
 *
 * Shortcuts: Ctrl+N (new), Ctrl+S (save current file), Ctrl+F / Ctrl+H
 * (find & replace), Ctrl++ / Ctrl+- (zoom). Zoom-in accepts both the "+"
 * key and "=" (for layouts where "=" is a dedicated key, e.g. numpad).
 */
export interface AppShortcutsDeps {
  openFindBar: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

/** Vero con Ctrl o Meta premuto. */
function hasModifier(e: KeyboardEvent): boolean {
  return e.ctrlKey || e.metaKey;
}

/** Clicca la voce di menu con quel data-action, se c'è. */
function clickMenuAction(action: "new" | "save" | "print"): void {
  const btn = document.querySelector(
    `.dropdown-item[data-action="${action}"]`
  ) as HTMLButtonElement | null;
  btn?.click();
}

export function setupAppShortcuts(deps: AppShortcutsDeps): void {
  const handleKeyDown = (e: KeyboardEvent) => {
    if (hasModifier(e) && e.key === "n") {
      e.preventDefault();
      clickMenuAction("new");
      return;
    }
    if (hasModifier(e) && e.key === "s") {
      e.preventDefault();
      // Ctrl+S always triggers File > Save (the current file), never the
      // project save (which has its own "Save Project" button).
      clickMenuAction("save");
    }
    if (hasModifier(e) && e.key === "p") {
      e.preventDefault();
      // Ctrl+P = direct print (system dialog printing the paginated
      // document), same as every word processor. Preview has its own entry.
      clickMenuAction("print");
    }
    if (hasModifier(e) && e.key === "f") {
      e.preventDefault();
      deps.openFindBar();
    }
    if (hasModifier(e) && e.key === "h") {
      e.preventDefault();
      deps.openFindBar();
    }
    if (hasModifier(e) && (e.key === "+" || e.key === "=")) {
      e.preventDefault();
      deps.zoomIn();
    }
    if (hasModifier(e) && e.key === "-") {
      e.preventDefault();
      deps.zoomOut();
    }
  };
  document.addEventListener("keydown", handleKeyDown);
}
