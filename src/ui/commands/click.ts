/**
 * The two ways a command does its work.
 *
 * `clickById` is the gesture a person gives: the control's own listener runs, and
 * nothing about it changes. That is the door for every control whose only logic
 * is its listener, and it is what `src/editor/app-shortcuts.ts` already does for
 * the keyboard.
 *
 * Where the control has a function of its own (`togglePanel`, `setPressed`,
 * `applyEditorZoom`), the command calls that function instead: same behaviour,
 * and the state cannot be left behind.
 */
import type { UiCommand } from "./registry";

export function clickById(id: string): void {
  const element = document.getElementById(id);
  if (!element) throw new Error(`no control with id "${id}" is in the page`);
  (element as HTMLElement).click();
}

export function clickCommand(name: string, area: string, what: string): UiCommand {
  return { name, area, what, run: () => clickById(name) };
}

export function clickCommands(
  area: string,
  ids: readonly string[],
  what: (id: string) => string,
): UiCommand[] {
  return ids.map((id) => clickCommand(id, area, what(id)));
}