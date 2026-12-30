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

type ShortcutAction = "new" | "save" | "print" | "find" | "zoomIn" | "zoomOut";

/** L'azione che la scorciatoia chiede, o null se il tasto non è una scorciatoia. */
function shortcutAction(e: KeyboardEvent): ShortcutAction | null {
  if (!hasModifier(e)) return null;
  if (e.key === "n") return "new";
  if (e.key === "s") return "save";
  if (e.key === "p") return "print";
  if (e.key === "f" || e.key === "h") return "find";
  if (e.key === "+" || e.key === "=") return "zoomIn";
  if (e.key === "-") return "zoomOut";
  return null;
}

export function setupAppShortcuts(deps: AppShortcutsDeps): void {
  const handleKeyDown = (e: KeyboardEvent) => {
    const action = shortcutAction(e);
    if (!action) return;
    e.preventDefault();
    // Ctrl+S always triggers File > Save (the current file), never the
    // project save (which has its own "Save Project" button).
    // Ctrl+P = direct print (system dialog printing the paginated
    // document), same as every word processor. Preview has its own entry.
    if (action === "new" || action === "save" || action === "print") {
      clickMenuAction(action);
    } else if (action === "find") {
      deps.openFindBar();
    } else if (action === "zoomIn") {
      deps.zoomIn();
    } else {
      deps.zoomOut();
    }
  };
  document.addEventListener("keydown", handleKeyDown);
}
