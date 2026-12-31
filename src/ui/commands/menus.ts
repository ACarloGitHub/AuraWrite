/**
 * The six menus and their entries.
 *
 * The menu buttons live in the markup with an id each (`btn-file-menu` …), and the
 * dropdown they own (`file-menu` …) is the state to read back: open or closed.
 * The File menu's entries are click-only commands, so they live in the markup with
 * their description and need nothing here. The other five menus are made of
 * proxies (`data-proxy="#btn-undo"`): they already press another control.
 */
import type { UiCommandBehavior } from "./registry";
import { visibilityState } from "./state";

const MENU_BUTTONS = [
  { id: "btn-file-menu", menuId: "file-menu" },
  { id: "btn-edit-menu", menuId: "edit-menu" },
  { id: "btn-view-menu", menuId: "view-menu" },
  { id: "btn-insert-menu", menuId: "insert-menu" },
  { id: "btn-format-menu", menuId: "format-menu" },
  { id: "btn-tools-menu", menuId: "tools-menu" },
];

/** The command of one menu: its button's name and the state of its dropdown. */
function menuCommand(id: string, menuId: string): UiCommandBehavior {
  return { name: id, state: visibilityState(menuId, "open", "closed") };
}

export const MENU_COMMANDS: UiCommandBehavior[] = MENU_BUTTONS.map(({ id, menuId }) =>
  menuCommand(id, menuId),
);
