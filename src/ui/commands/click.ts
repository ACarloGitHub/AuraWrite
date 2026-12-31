/**
 * The shared behaviors for commands whose description lives in the markup.
 *
 * The name, the area and the description travel with the control in `index.html`
 * (`data-cmd-name`, `data-cmd-area`, `data-cmd-what`); `index.ts` registers every
 * such control as a click. Here are the behaviors a command adds when it is more
 * than a click: a field that takes a value, a control that declares its state, a
 * command that calls a function instead of pressing the button.
 */
import type { UiCommandBehavior } from "./registry";
import { pressedState } from "./state";
import { setInputValue, type WritableField } from "./value";

/** Focus a field by id; throws when the control is not in the page. */
function focusField(name: string): void {
  const element = document.getElementById(name);
  if (!element) throw new Error(`no control with id "${name}" is in the page`);
  element.focus();
}

/** What a field says now: checked/unchecked, empty, or its value. */
function fieldStateOf(name: string): string {
  const field = document.getElementById(name) as WritableField | null;
  if (!field) return "not in the page";
  if (field instanceof HTMLInputElement && field.type === "checkbox") {
    return field.checked ? "checked" : "unchecked";
  }
  return fieldValueOf(field);
}

/** The word for a field's value: empty, or the value itself. */
function fieldValueOf(field: WritableField): string {
  return field.value === "" ? "empty" : field.value;
}

/** The generic behavior of a field: focus, write the value, read it back. */
export function fieldCommand(name: string): UiCommandBehavior {
  return {
    name,
    run: () => focusField(name),
    set: (value) => setInputValue(name, value),
    state: () => fieldStateOf(name),
  };
}

export function fieldCommands(names: readonly string[]): UiCommandBehavior[] {
  return names.map(fieldCommand);
}

/** A control whose `aria-pressed` says whether it is on: `on` / `off`. */
export function pressedCommand(name: string): UiCommandBehavior {
  return { name, state: pressedState(name) };
}

/** A command that only adds a state reader to the click the markup gives it. */
export function stateCommand(name: string, state: () => string): UiCommandBehavior {
  return { name, state };
}
