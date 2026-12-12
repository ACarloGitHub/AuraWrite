/**
 * The commands the agent gives the interface.
 *
 * A command is a name and a function. The name is the id the control already has
 * in `index.html` — parity of ids, the rule the interface work already follows
 * (wiki: concepts/gui-shell-handover). The markup is therefore the list of what
 * exists: an interactive id without a command is a defect, not a choice, and
 * `Refactoring/tests/ui-commands.test.ts` keeps the count of the missing going
 * down to zero.
 *
 * Nothing here touches the DOM. This file is a table, so the guardrail test can
 * read it without a window; `index.ts` is the side that executes.
 */

export type UiCommandValue = string | number;

export interface UiCommand {
  /** The control's id in `index.html`. */
  name: string;
  /** The region, as the `list` action reports it. */
  area: string;
  /** One line saying what it does, in the interface's own words. */
  what: string;
  /** Runs it: the same function the control calls, or the click a person gives. */
  run: () => void;
  /** Writes a value the way a person writes it. Absent: the control takes no value. */
  set?: (value: UiCommandValue) => void;
  /**
   * Reads back what the command changed — `open`, `dark`, `130%`.
   *
   * The answer to the agent states the fact, not the promise: every other tool
   * says what it did (`Inserted at the cursor (new block at position 42).`), and
   * an answer that only says «pressed» leaves the model with nothing to check,
   * so it invents. Absent: the command has no state worth reading.
   */
  state?: () => string;
}

/**
 * A control the code creates, named by ROLE and KEY.
 *
 * `data-cmd="color-swatch"` + `data-cmd-key="#ff8800"` -> the command
 * `color-swatch@#ff8800`. A fixed id is meaningless for a control that exists once
 * per row, per colour or per zone; the role says what it is, the key says which
 * one.
 */
export const KEYED_SEPARATOR = "@";

export function isKeyedCommand(name: string): boolean {
  return name.includes(KEYED_SEPARATOR);
}

export function splitKeyedCommand(name: string): { role: string; key: string } | null {
  const at = name.indexOf(KEYED_SEPARATOR);
  if (at <= 0) return null;
  const role = name.slice(0, at).trim();
  const key = name.slice(at + KEYED_SEPARATOR.length).trim();
  if (!role || !key) return null;
  return { role, key };
}

export interface UiExclusion {
  /** The id that is deliberately not a command. */
  name: string;
  /** Why. An exclusion without a reason is not an exclusion. */
  why: string;
}

export interface UiCoverage {
  /** Interactive ids in the markup that have a command. */
  commands: number;
  /** Interactive ids in the markup that are excluded on purpose. */
  excluded: number;
  /** Interactive ids in the markup with neither: the work left for the next step. */
  missing: string[];
}

const commands = new Map<string, UiCommand>();
const exclusions = new Map<string, UiExclusion>();

export function registerUiCommand(command: UiCommand): void {
  const name = command.name?.trim();
  if (!name) throw new Error("a ui command without a name");
  if (!command.area) throw new Error(`ui command "${name}" without an area`);
  if (!command.what) throw new Error(`ui command "${name}" without a description`);
  if (commands.has(name)) throw new Error(`ui command "${name}" is registered twice`);
  commands.set(name, { ...command, name });
}

export function registerUiCommands(list: readonly UiCommand[]): void {
  for (const command of list) registerUiCommand(command);
}

export function registerUiExclusions(list: readonly UiExclusion[]): void {
  for (const exclusion of list) {
    if (!exclusion.name?.trim() || !exclusion.why?.trim()) {
      throw new Error("an exclusion needs a name and a reason");
    }
    exclusions.set(exclusion.name, exclusion);
  }
}

export function getUiCommand(name: string): UiCommand | undefined {
  return commands.get(name);
}

export function listUiCommands(): UiCommand[] {
  return [...commands.values()].sort(
    (a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name),
  );
}

export function listUiExclusions(): UiExclusion[] {
  return [...exclusions.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function exclusionOf(name: string): UiExclusion | undefined {
  return exclusions.get(name);
}

/** What the next step has to cover: interactive markup ids with neither a command nor a reason. */
export function uiCommandCoverage(interactiveIds: readonly string[]): UiCoverage {
  const missing: string[] = [];
  let covered = 0;
  let excluded = 0;
  for (const id of interactiveIds) {
    if (commands.has(id)) covered += 1;
    else if (exclusions.has(id)) excluded += 1;
    else missing.push(id);
  }
  return { commands: covered, excluded, missing: missing.sort() };
}

/** Test-only: back to an empty table, so a suite can register its own. */
export function resetUiCommands(): void {
  commands.clear();
  exclusions.clear();
}