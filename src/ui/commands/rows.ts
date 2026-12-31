/**
 * The rows that open under the bar: find and replace, the object's own row,
 * paragraph, tab stops, margins, OCR.
 *
 * The names, the areas and the descriptions live in `index.html` (`data-cmd-*`).
 * Here there are only the commands that add a value or a state to that click.
 */
import type { UiCommandBehavior } from "./registry";
import { fieldCommands, pressedCommand } from "./click";

const FIELDS: readonly string[] = [
  "elem-opacity",
  "elem-rotation",
  "find-input",
  "inp-border-color",
  "inp-border-padding",
  "inp-border-width",
  "inp-drop-cap-gap",
  "inp-indent-first",
  "inp-indent-left",
  "inp-indent-right",
  "inp-margin-bottom",
  "inp-margin-left",
  "inp-margin-right",
  "inp-margin-top",
  "inp-space-after",
  "inp-space-before",
  "inp-tab-pos",
  "inp-watermark-angle",
  "inp-watermark-color",
  "inp-watermark-text",
  "inp-watermark-transparency",
  "replace-input",
  "sel-tab-align",
  "sel-tab-leader",
];

const PRESSED: readonly string[] = [
  "btn-margins",
  "btn-spacing",
  "btn-tabs",
  "find-case",
  "find-regex",
  "find-word",
];

/** The pressed buttons of the rows: each reads back its `aria-pressed`. */
function pressedBehaviors(names: readonly string[]): UiCommandBehavior[] {
  return names.map(pressedCommand);
}

/** The rows' behaviors: the fields that take a value, then the pressed buttons. */
function rowsCommands(
  fields: readonly string[],
  pressed: readonly string[],
): UiCommandBehavior[] {
  return [...fieldCommands(fields), ...pressedBehaviors(pressed)];
}

export const ROWS_COMMANDS: UiCommandBehavior[] = rowsCommands(FIELDS, PRESSED);
