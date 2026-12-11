/**
 * The six menus and their entries.
 *
 * The menu buttons live in the markup with an id each (`btn-file-menu` …), and the
 * dropdown they own (`file-menu` …) is the state to read back: open or closed.
 *
 * Only the File menu's fifteen entries carry their own `data-action`. The other
 * five menus are made of **proxies**: an entry that presses another control by id
 * (`data-proxy="#btn-undo"`), so it is already commandable through that control and
 * gains nothing from a name of its own — the command that will exist at step 5 is
 * the same one the entry presses.
 */
import type { UiCommand } from "./registry";
import { clickCommand } from "./click";
import { visibilityState } from "./state";

const MENU_BUTTONS = [
  { id: "btn-file-menu", menuId: "file-menu", what: "Open or close the File menu" },
  { id: "btn-edit-menu", menuId: "edit-menu", what: "Open or close the Edit menu" },
  { id: "btn-view-menu", menuId: "view-menu", what: "Open or close the View menu" },
  { id: "btn-insert-menu", menuId: "insert-menu", what: "Open or close the Insert menu" },
  { id: "btn-format-menu", menuId: "format-menu", what: "Open or close the Format menu" },
  { id: "btn-tools-menu", menuId: "tools-menu", what: "Open or close the Tools menu" },
];

const FILE_ENTRIES: { id: string; what: string }[] = [
  { id: "menu-new", what: "File > New" },
  { id: "menu-save", what: "File > Save" },
  { id: "menu-save-as", what: "File > Save As" },
  { id: "menu-open", what: "File > Open (asks for a file)" },
  { id: "menu-import-epub", what: "File > Import EPUB (asks for a file)" },
  { id: "menu-export-epub", what: "File > Export EPUB" },
  { id: "menu-export-ebook", what: "File > Export Project as Ebook" },
  { id: "menu-export-audiobook", what: "File > Export to Audiobook Generator" },
  { id: "menu-export", what: "File > Export" },
  { id: "menu-print-preview", what: "File > Print Preview" },
  { id: "menu-print", what: "File > Print" },
  { id: "menu-save-project", what: "File > Save Project" },
  { id: "menu-export-project", what: "File > Export Project" },
  { id: "menu-index", what: "File > Index Document" },
  { id: "menu-index-create", what: "File > Index and Create Entities" },
];

export const MENU_COMMANDS: UiCommand[] = [
  ...MENU_BUTTONS.map(({ id, menuId, what }) => ({
    ...clickCommand(id, "menus", what),
    state: visibilityState(menuId, "open", "closed"),
  })),
  ...FILE_ENTRIES.map(({ id, what }) => clickCommand(id, "menus", what)),
];