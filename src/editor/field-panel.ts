/**
 * E5 — the field panel: date, time, name ([[concepts/editor-enrichment-fields]]).
 *
 * A temporary home. The next chapter of the campaign is B (the toolbar), which
 * will re-place this button: what matters here is that the tool exists, adopts
 * the cursor's marks and writes ONE atom — no structure of the bar is built
 * here that B would have to undo.
 *
 * The list shows every format with the value it would insert, drawn from the
 * same catalog and the same renderer the document uses, so what is read in the
 * panel is what lands in the text.
 */
import type { EditorView } from "prosemirror-view";
import { invoke } from "@tauri-apps/api/core";
import {
  DATE_FORMATS,
  TIME_FORMATS,
  renderFormat,
  type DtFormat,
  type FieldKind,
} from "./field-value";
import { insertField, newFieldAttrs, updateAllFields } from "./field-node";
import { effectiveDocumentLanguage } from "./document-language";
import { positionDropdown } from "./dropdown-position";

let kind: FieldKind = "date";
let auto = true;
/** The system user name, asked once: opening a panel is not a moment for IPC. */
let userName: string | null = null;
let sampleTimer: number | null = null;

interface FieldPanelElements {
  button: HTMLButtonElement;
  menu: HTMLElement;
  list: HTMLElement;
  autoBox: HTMLInputElement | null;
  kindsBox: HTMLElement;
}

function fieldElements(): FieldPanelElements | null {
  const button = document.getElementById("btn-field") as HTMLButtonElement | null;
  const menu = document.getElementById("field-menu") as HTMLElement | null;
  const list = document.getElementById("field-format-list") as HTMLElement | null;
  const autoBox = document.getElementById("field-auto") as HTMLInputElement | null;
  const kindsBox = document.getElementById("field-kinds") as HTMLElement | null;
  if (!button || !menu || !list || !kindsBox) return null;
  return { button, menu, list, autoBox, kindsBox };
}

function formatsFor(kind: FieldKind): DtFormat[] {
  return kind === "time" ? TIME_FORMATS : DATE_FORMATS;
}

function optionButton(cmd: string, key: string, label: string): HTMLButtonElement {
  const item = document.createElement("button");
  item.type = "button";
  item.dataset.cmd = cmd;
  item.dataset.cmdKey = key;
  item.className = "dropdown-menu__item field-panel__option";
  const span = document.createElement("span");
  span.className = "dropdown-menu__label";
  span.textContent = label;
  item.appendChild(span);
  return item;
}

function nameOption(userName: string | null): HTMLButtonElement {
  const item = optionButton(
    "field-kind",
    "1",
    userName ? `Author: ${userName}` : "Insert the user name",
  );
  item.dataset.fieldName = "1";
  return item;
}

function paintKinds(kindsBox: HTMLElement, kind: FieldKind): void {
  kindsBox.querySelectorAll<HTMLButtonElement>("[data-field-kind]").forEach((el) => {
    el.classList.toggle("is-active", el.dataset.fieldKind === kind);
  });
}

function renderList(list: HTMLElement, kindsBox: HTMLElement): void {
  paintKinds(kindsBox, kind);
  const now = new Date();
  const locale = effectiveDocumentLanguage();
  list.textContent = "";
  if (kind === "name") {
    list.appendChild(nameOption(userName));
    return;
  }
  for (const fmt of formatsFor(kind)) {
    const item = optionButton("field-format", fmt.key, renderFormat(fmt, now, locale));
    item.dataset.fieldFormat = fmt.key;
    list.appendChild(item);
  }
}

function isMenuOpen(menu: HTMLElement): boolean {
  return !menu.classList.contains("hidden");
}

function closeFieldMenu(menu: HTMLElement): void {
  menu.classList.add("hidden");
  if (sampleTimer !== null) {
    window.clearInterval(sampleTimer);
    sampleTimer = null;
  }
}

async function loadUserName(): Promise<void> {
  try {
    userName = await invoke<string>("system_user_name");
  } catch {
    userName = "";
  }
}

async function openFieldMenu(
  button: HTMLElement,
  menu: HTMLElement,
  list: HTMLElement,
  kindsBox: HTMLElement,
): Promise<void> {
  menu.classList.remove("hidden");
  positionDropdown(button, menu);
  if (userName === null) await loadUserName();
  renderList(list, kindsBox);
  // The samples follow the clock while the panel is open, like Word's list.
  sampleTimer = window.setInterval(() => {
    if (isMenuOpen(menu) && kind !== "name") renderList(list, kindsBox);
  }, 1000);
}

function insertFieldFromPanel(view: EditorView, format: string, menu: HTMLElement): void {
  const attrs = newFieldAttrs(kind, format, new Date(), effectiveDocumentLanguage(), userName ?? "");
  attrs.auto = kind !== "name" && auto;
  insertField(view, attrs);
  closeFieldMenu(menu);
}

function selectKind(
  target: HTMLElement,
  kindsBox: HTMLElement,
  list: HTMLElement,
  autoBox: HTMLInputElement | null,
): void {
  kind = (target.dataset.fieldKind as FieldKind) ?? "date";
  if (autoBox) autoBox.checked = kind !== "name" && auto;
  renderList(list, kindsBox);
}

function clickedFormat(event: MouseEvent): string | null {
  const target = (event.target as HTMLElement).closest<HTMLElement>("[data-field-format]");
  if (target?.dataset.fieldFormat) return target.dataset.fieldFormat;
  if ((event.target as HTMLElement).closest("[data-field-name]")) return "";
  return null;
}

export function setupFieldPanel(view: EditorView): void {
  const els = fieldElements();
  if (!els) return;
  const { button, menu, list, autoBox, kindsBox } = els;

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (isMenuOpen(menu)) closeFieldMenu(menu);
    else void openFieldMenu(button, menu, list, kindsBox);
  });

  kindsBox.addEventListener("click", (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-field-kind]");
    if (!target) return;
    selectKind(target, kindsBox, list, autoBox);
  });

  list.addEventListener("click", (event) => {
    const format = clickedFormat(event);
    if (format !== null) insertFieldFromPanel(view, format, menu);
  });

  autoBox?.addEventListener("change", () => {
    auto = autoBox.checked;
  });

  document.getElementById("field-update-all")?.addEventListener("click", () => {
    updateAllFields(view, new Date(), effectiveDocumentLanguage());
    closeFieldMenu(menu);
  });

  document.addEventListener("click", (event) => {
    if (!isMenuOpen(menu)) return;
    const node = event.target as Node;
    if (!menu.contains(node) && !button.contains(node)) closeFieldMenu(menu);
  });
}