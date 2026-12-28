/**
 * Running the commands: the side of `registry.ts` that has a window.
 *
 * A command runs the same thing the control runs. Where the control's only door
 * is its own listener, the command gives the click the person would give
 * (`element.click()` — what `src/editor/app-shortcuts.ts` already does for the
 * keyboard). No listener is rewritten, nothing gains a second path.
 *
 * The names are registered an area at a time (wiki: todo/_priorita-1, T1.20);
 * this module only holds the door and the answer shape.
 */
import {
  getUiCommand,
  isKeyedCommand,
  splitKeyedCommand,
  listUiCommands,
  listUiExclusions,
  exclusionOf,
  registerUiCommand,
  registerUiCommandBehaviors,
  registerUiExclusions,
  type UiCommand,
  type UiCommandValue,
} from "./registry";
import { PANEL_COMMANDS } from "./panels";
import { THEME_COMMANDS } from "./theme";
import { MENU_COMMANDS } from "./menus";
import { TOOLBAR_COMMANDS } from "./toolbar";
import { OBJECT_BAR_COMMANDS } from "./object-bar";
import { ROWS_COMMANDS } from "./rows";
import { TAB_COMMANDS } from "./tabs";
import { PREFERENCES_COMMANDS } from "./preferences";
import { UI_EXCLUSIONS } from "./exclusions";
import { indicateElement, indicateUiControl, type IndicateOutcome } from "../indicator";
import { isWritableField, writeIntoElement } from "./value";

registerUiExclusions(UI_EXCLUSIONS);

export type UiCommandAction = "click" | "set";

export interface UiCommandOutcome {
  ok: boolean;
  name: string;
  action: string;
  error?: string;
  /** What the control says now, read after running: `open`, `hidden`, `dark`, `130%`. */
  state?: string;
}

export interface UiCommandDescription {
  name: string;
  area: string;
  what: string;
  takesValue: boolean;
}

/** Read a command's state without letting a broken reader take the answer down. */
function stateOf(name: string): string | undefined {
  const command = getUiCommand(name);
  if (!command?.state) return undefined;
  try {
    return command.state();
  } catch {
    return undefined;
  }
}

function describeCommand(command: UiCommand): UiCommandDescription {
  return {
    name: command.name,
    area: command.area,
    what: command.what,
    takesValue: typeof command.set === "function",
  };
}

export function describeUiCommands(): UiCommandDescription[] {
  return listUiCommands().map((command) => describeCommand(command));
}

/** The registered names, one line per area: what the tool prompt needs so the model does not
 * have to ask for the list before every command. */
export function uiCommandNamesByArea(): { area: string; names: string[] }[] {
  const byArea = new Map<string, string[]>();
  for (const command of listUiCommands()) {
    const names = byArea.get(command.area) ?? [];
    names.push(command.name);
    byArea.set(command.area, names);
  }
  return [...byArea.entries()]
    .map(([area, names]) => ({ area, names }))
    .sort((a, b) => a.area.localeCompare(b.area));
}

/**
 * The commands of one area, or whose name/what contains a text.
 *
 * The prompt used to carry every name; that was 25.000 characters on every
 * request (wiki: concepts/tools-consolidation.md — a bloated context was the
 * first defect). So the catalogue stays here and the model asks for the slice it
 * needs: an area, or a word.
 */
/** La corrispondenza di un comando alla ricerca per area e testo. */
function matchesCommandQuery(command: UiCommandDescription, area: string, search: string): boolean {
  if (area && command.area.toLowerCase() !== area) return false;
  if (search && !`${command.name} ${command.what}`.toLowerCase().includes(search)) return false;
  return true;
}

export function findUiCommands(query: { area?: string; search?: string }): UiCommandDescription[] {
  const area = (query.area ?? "").trim().toLowerCase();
  const search = (query.search ?? "").trim().toLowerCase();
  return describeUiCommands().filter((command) => matchesCommandQuery(command, area, search));
}

/** Just the names, grouped by area: what `list` answers when nobody filters. */
export function uiCommandCountsByArea(): { area: string; count: number }[] {
  return uiCommandNamesByArea().map((group) => ({ area: group.area, count: group.names.length }));
}

export function describeUiExclusions(): { name: string; why: string }[] {
  return listUiExclusions().map(({ name, why }) => ({ name, why }));
}

/** The shape a control has when the markup is read: dataset and a click. */
export interface MarkupCommandElement {
  dataset: { [key: string]: string | undefined; cmdName?: string; cmdArea?: string; cmdWhat?: string };
  click(): void;
}

/** The only thing the registration needs from the page: its named controls. */
export interface MarkupRoot {
  querySelectorAll(selector: string): Iterable<MarkupCommandElement>;
}

/** Il comando letto da un controllo del markup, con le tre validazioni esatte. */
function commandFromMarkupElement(element: MarkupCommandElement): UiCommand {
  const name = element.dataset.cmdName?.trim();
  if (!name) throw new Error("a markup control has data-cmd-name but no name");
  const area = element.dataset.cmdArea?.trim();
  const what = element.dataset.cmdWhat?.trim();
  if (!area) throw new Error(`ui command "${name}" without an area`);
  if (!what) throw new Error(`ui command "${name}" without a description`);
  return { name, area, what, run: () => element.click() };
}

/**
 * Register every command the markup names, one per control.
 *
 * The description is written once, on the control (`data-cmd-name`,
 * `data-cmd-area`, `data-cmd-what`). This is the only list of what exists; the
 * tables in this folder only add value, state or a non-click behavior by name.
 */
export function registerMarkupCommands(elements: Iterable<MarkupCommandElement>): void {
  for (const element of elements) {
    registerUiCommand(commandFromMarkupElement(element));
  }
}

/** Add the behaviors of the command tables to the controls the markup named. */
export function registerUiCommandBehaviorsTables(): void {
  registerUiCommandBehaviors(PANEL_COMMANDS);
  registerUiCommandBehaviors(THEME_COMMANDS);
  registerUiCommandBehaviors(MENU_COMMANDS);
  registerUiCommandBehaviors(TOOLBAR_COMMANDS);
  registerUiCommandBehaviors(OBJECT_BAR_COMMANDS);
  registerUiCommandBehaviors(ROWS_COMMANDS);
  registerUiCommandBehaviors(TAB_COMMANDS);
  registerUiCommandBehaviors(PREFERENCES_COMMANDS);
}

/** Register the markup commands and their behaviors; the document is the source. */
export function registerUiAreas(root?: MarkupRoot): void {
  const scope = root ?? (typeof document !== "undefined" ? (document as unknown as MarkupRoot) : undefined);
  if (!scope) return;
  registerMarkupCommands(scope.querySelectorAll("[data-cmd-name]"));
  registerUiCommandBehaviorsTables();
}

if (typeof document !== "undefined") registerUiAreas();

export { getUiCommand };

function unknownCommand(name: string): string {
  const exclusion = exclusionOf(name);
  if (exclusion) return `"${name}" is deliberately not a command: ${exclusion.why}.`;
  return `"${name}" is not a command. Ask for the list to see the names that exist.`;
}

/**
 * Run a command, or write a value into it. An unknown or excluded name answers
 * with a reason instead of doing nothing quietly.
 */
/** What a control created by the code says now: a field's value, a checkbox's state. */
function stateOfElement(element: HTMLElement): string | undefined {
  if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) {
    return element.checked ? "checked" : "unchecked";
  }
  if (isWritableField(element)) return element.value === "" ? "empty" : element.value;
  return undefined;
}

/** The control the code created, found by role and key. */
function keyedElement(name: string): { element: HTMLElement; role: string; key: string } | null {
  const split = splitKeyedCommand(name);
  if (!split) return null;
  const candidates = document.querySelectorAll<HTMLElement>(
    `[data-cmd="${CSS.escape(split.role)}"]`,
  );
  for (const element of candidates) {
    if ((element.dataset.cmdKey ?? "") === split.key) {
      return { element, role: split.role, key: split.key };
    }
  }
  return null;
}

/** L'esito di un comando su un controllo creato dal codice (ruolo@chiave). */
function keyedCommandOutcome(
  found: { element: HTMLElement; role: string; key: string },
  name: string,
  action: UiCommandAction,
  value?: UiCommandValue,
): UiCommandOutcome {
  try {
    // Un controllo creato dal codice può essere anche un CAMPO: una finestra
    // costruita in JS ha i suoi input senza id, e senza la scrittura qui non si
    // potrebbe riempire (solo premere). Stessa scrittura dei campi del markup.
    if (action === "set") {
      if (!isWritableField(found.element)) {
        return { ok: false, name, action, error: `"${name}" is not a field: use click.` };
      }
      writeIntoElement(found.element, value as string | number);
      return { ok: true, name, action, state: stateOfElement(found.element) };
    }
    found.element.click();
    return { ok: true, name, action, state: stateOfElement(found.element) };
  } catch (e) {
    return { ok: false, name, action, error: `"${name}" failed: ${e}` };
  }
}

/** L'esito di un comando registrato nel catalogo. */
function knownCommandOutcome(
  command: UiCommand,
  name: string,
  action: UiCommandAction,
  value?: UiCommandValue,
): UiCommandOutcome {
  try {
    if (action === "set") {
      if (!command.set) {
        return { ok: false, name, action, error: `"${name}" takes no value: use click.` };
      }
      command.set(value as UiCommandValue);
      return { ok: true, name, action, state: stateOf(name) };
    }
    command.run();
    return { ok: true, name, action, state: stateOf(name) };
  } catch (e) {
    return { ok: false, name, action, error: `"${name}" failed: ${e}` };
  }
}

export function runUiCommand(
  name: string,
  action: UiCommandAction = "click",
  value?: UiCommandValue,
): UiCommandOutcome {
  // Il nome può essere l'id di un controllo del markup oppure `ruolo@chiave` per
  // un controllo che il codice crea (uno per riga, uno per colore).
  if (isKeyedCommand(name) && !getUiCommand(name)) {
    const found = keyedElement(name);
    if (!found) {
      return { ok: false, name, action, error: `"${name}" is not on screen: no ${name.split("@")[0]} with key "${name.split("@").slice(1).join("@")}".` };
    }
    return keyedCommandOutcome(found, name, action, value);
  }
  const command = getUiCommand(name);
  if (!command) return { ok: false, name, action, error: unknownCommand(name) };
  return knownCommandOutcome(command, name, action, value);
}

export function indicateControl(name: string, ms?: number): IndicateOutcome {
  const exclusion = exclusionOf(name);
  if (exclusion) return { ok: false, error: `"${name}" is deliberately not a command: ${exclusion.why}.` };
  if (isKeyedCommand(name) && !getUiCommand(name)) {
    const found = keyedElement(name);
    if (!found) return { ok: false, error: `"${name}" is not on screen.` };
    return indicateElement(found.element, name, ms);
  }
  return indicateUiControl(name, ms);
}