/**
 * Writing a value into a control, the way a person writes it.
 *
 * One place, because thirty commands need it: set the value, then let the
 * control's own listener hear it (`input` and `change`, the two events a field can
 * carry). A checkbox carries `checked`, not `value`: a model asked for "true"
 * and a control that only reads `.value` would look set and stay off.
 */
/** Write a value the way a person writes it: set it, then let the listener hear it. */
export function setInputValue(id: string, value: string | number): void {
  const element = document.getElementById(id) as
    | HTMLInputElement
    | HTMLSelectElement
    | HTMLTextAreaElement
    | null;
  if (!element) throw new Error(`no field with id "${id}" is in the page`);

  const text = String(value);

  if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) {
    const wanted = text.trim().toLowerCase();
    if (!["true", "false", "on", "off", "checked", "unchecked", "1", "0"].includes(wanted)) {
      throw new Error(`"${id}" is a checkbox: it takes true or false, not "${value}"`);
    }
    element.checked = ["true", "on", "checked", "1"].includes(wanted);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  const isNumberField = element instanceof HTMLInputElement && (element.type === "range" || element.type === "number");
  if (isNumberField) {
    const asNumber = Number(text);
    if (!Number.isFinite(asNumber)) throw new Error(`"${id}" takes a number, not "${text}"`);
    element.value = String(asNumber);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  if (element instanceof HTMLSelectElement && ![...element.options].some((o) => o.value === text)) {
    throw new Error(`"${id}" has no option "${text}"`);
  }
  element.value = text;
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

