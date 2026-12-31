/**
 * The first bar: the behaviors of the controls the markup already names.
 *
 * The names, the areas and the descriptions live in `index.html` (`data-cmd-*`).
 * Here there are only the commands that add a value or a state to that click.
 */
import type { UiCommandBehavior } from "./registry";
import { fieldCommands, pressedCommand } from "./click";

const FIELDS: readonly string[] = [
  "ai-input",
  "btn-highlight",
  "btn-text-color",
  "doc-language",
  "export-project-include-ai-index",
  "export-project-vault-name",
  "field-auto",
  "layers-group-name",
  "layers-group-select",
  "mcp-new-plan-name",
  "mcp-plan-select",
  "mcp-wiki-new-name",
  "ocr-ai-quant",
  "ocr-engine",
  "ocr-language",
  "ocr-output-insert",
  "ocr-output-save",
  "ocr-page-range",
  "ocr-quality",
  "sel-drop-cap",
  "sel-font-family",
  "sel-font-size",
  "sel-heading",
  "sel-line-height",
];

const PRESSED: readonly string[] = [
  "btn-blockquote",
  "btn-blockquote-decor",
  "btn-bold",
  "btn-bullet-list",
  "btn-code-block",
  "btn-code-block-decor",
  "btn-highlight-toggle",
  "btn-italic",
  "btn-ocr",
  "btn-ordered-list",
  "btn-strikethrough",
  "btn-strikethrough-decor",
  "btn-underline",
];

/** The pressed buttons of the first bar: each reads back its `aria-pressed`. */
function pressedBehaviors(names: readonly string[]): UiCommandBehavior[] {
  return names.map(pressedCommand);
}

/** The first bar's behaviors: the fields that take a value, then the pressed buttons. */
function toolbarCommands(
  fields: readonly string[],
  pressed: readonly string[],
): UiCommandBehavior[] {
  return [...fieldCommands(fields), ...pressedBehaviors(pressed)];
}

export const TOOLBAR_COMMANDS: UiCommandBehavior[] = toolbarCommands(FIELDS, PRESSED);
