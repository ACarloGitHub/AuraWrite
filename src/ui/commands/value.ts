/**
 * Writing a value into a control, the way a person writes it.
 *
 * One place, because thirty commands need it: set the value, then let the
 * control's own listener hear it (`input` and `change`, the two events a field can
 * carry). A checkbox carries `checked`, not `value`: a model asked for "true"
 * and a control that only reads `.value` would look set and stay off.
 */
/** The three fields a command can write into. */
export type WritableField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function isWritableField(element: HTMLElement | null): element is WritableField {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  );
}

function dispatchFieldEvents(element: WritableField): void {
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function fieldNameOf(element: WritableField): string {
  return element.id || element.dataset.cmdKey || element.dataset.cmd || "this field";
}

function writeCheckboxField(element: HTMLInputElement, value: string | number, name: string): void {
  const wanted = String(value).trim().toLowerCase();
  if (!["true", "false", "on", "off", "checked", "unchecked", "1", "0"].includes(wanted)) {
    throw new Error(`"${name}" is a checkbox: it takes true or false, not "${value}"`);
  }
  element.checked = ["true", "on", "checked", "1"].includes(wanted);
  dispatchFieldEvents(element);
}

function writeNumberField(element: HTMLInputElement, text: string, name: string): void {
  const asNumber = Number(text);
  if (!Number.isFinite(asNumber)) throw new Error(`"${name}" takes a number, not "${text}"`);
  element.value = String(asNumber);
  dispatchFieldEvents(element);
}

/**
 * Write into a field the way a person writes it: set it, then let the control's
 * own listener hear it.
 *
 * Split from `setInputValue` because a control the code creates has no id: the
 * `role@key` door finds it by role and key, and then needs the writing half
 * (`index.ts`). One writer, two ways to find the field.
 */
export function writeIntoElement(element: WritableField, value: string | number): void {
  const text = String(value);
  // Un controllo creato dal codice non ha id: il nome per la ragione dell'errore
  // è la chiave con cui l'agente lo ha chiamato.
  const name = fieldNameOf(element);

  if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) {
    writeCheckboxField(element, value, name);
    return;
  }

  const isNumberField = element instanceof HTMLInputElement && (element.type === "range" || element.type === "number");
  if (isNumberField) {
    writeNumberField(element, text, name);
    return;
  }

  if (element instanceof HTMLSelectElement && ![...element.options].some((o) => o.value === text)) {
    throw new Error(`"${name}" has no option "${text}"`);
  }
  element.value = text;
  dispatchFieldEvents(element);
}

/** Write a value the way a person writes it, by id. */
export function setInputValue(id: string, value: string | number): void {
  const element = document.getElementById(id) as WritableField | null;
  if (!element) throw new Error(`no field with id "${id}" is in the page`);
  writeIntoElement(element, value);
}
