/**
 * The rows that open under the bar: find and replace, the object's own row, paragraph, tab stops, margins, OCR.
 *
 * Le voci seguono l'elenco vero del markup — id, tipo di controllo, etichetta — e la
 * descrizione è quella che l'interfaccia già mostra: un pulsante si preme, un campo si
 * scrive. Così il modello non deve indovinare a cosa serve un nome.
 */
import type { UiCommand } from "./registry";
import { clickCommand, pressedCommand } from "./click";
import { setInputValue } from "./value";

export const ROWS_COMMANDS: UiCommand[] = [
  clickCommand("btn-find", "rows", "Find &amp; Replace (Ctrl+F / Ctrl+H)"),
  pressedCommand("btn-spacing", "rows", "Paragraph: spacing, indents and drop cap"),
  pressedCommand("btn-tabs", "rows", "Tab stops of this paragraph (opens the bar below)"),
  pressedCommand("btn-margins", "rows", "Page margins"),
  clickCommand("btn-overflow-menu", "rows", "More Tools"),
  {
    name: "find-input",
    area: "rows",
    what: "Find text — the value of the field",
    run: () => {
      const element = document.getElementById("find-input");
      if (!element) throw new Error(`no control with id "find-input" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("find-input", value),
    state: () => {
      const field = document.getElementById("find-input") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  pressedCommand("find-case", "rows", "Match case"),
  pressedCommand("find-word", "rows", "Whole word only"),
  pressedCommand("find-regex", "rows", "Regular expression (replacement: $1, $&)"),
  clickCommand("find-prev", "rows", "Previous (Shift+Enter)"),
  clickCommand("find-next", "rows", "Next (Enter)"),
  {
    name: "replace-input",
    area: "rows",
    what: "Replace text — the value of the field",
    run: () => {
      const element = document.getElementById("replace-input");
      if (!element) throw new Error(`no control with id "replace-input" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("replace-input", value),
    state: () => {
      const field = document.getElementById("replace-input") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("replace-one", "rows", "Replace"),
  clickCommand("replace-all", "rows", "Replace All"),
  clickCommand("find-close", "rows", "Close (Escape)"),
  clickCommand("elem-free", "rows", "Take this element out of the text flow"),
  clickCommand("elem-align-left", "rows", "Align Left"),
  clickCommand("elem-align-center", "rows", "Align Center"),
  clickCommand("elem-align-right", "rows", "Align Right"),
  clickCommand("elem-condition", "rows", "Text around this element"),
  clickCommand("elem-overlap", "rows", "Let the text pass over or under this element"),
  clickCommand("elem-depth-front", "rows", "In front of the text"),
  clickCommand("elem-depth-behind", "rows", "Behind the text"),
  {
    name: "elem-rotation",
    area: "rows",
    what: "elem-rotation — the value of the field",
    run: () => {
      const element = document.getElementById("elem-rotation");
      if (!element) throw new Error(`no control with id "elem-rotation" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("elem-rotation", value),
    state: () => {
      const field = document.getElementById("elem-rotation") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("elem-rotate-left", "rows", "Rotate Left 90°"),
  clickCommand("elem-rotate-right", "rows", "Rotate Right 90°"),
  clickCommand("elem-flip-h", "rows", "Flip Horizontal"),
  clickCommand("elem-flip-v", "rows", "Flip Vertical"),
  {
    name: "elem-opacity",
    area: "rows",
    what: "elem-opacity — the value of the field",
    run: () => {
      const element = document.getElementById("elem-opacity");
      if (!element) throw new Error(`no control with id "elem-opacity" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("elem-opacity", value),
    state: () => {
      const field = document.getElementById("elem-opacity") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("elem-delete", "rows", "Delete"),
  clickCommand("btn-bar-dots-context", "rows", "More commands"),
  clickCommand("context-close", "rows", "Close (Escape)"),
  {
    name: "inp-space-before",
    area: "rows",
    what: "Spacing before — the value of the field",
    run: () => {
      const element = document.getElementById("inp-space-before");
      if (!element) throw new Error(`no control with id "inp-space-before" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-space-before", value),
    state: () => {
      const field = document.getElementById("inp-space-before") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-space-after",
    area: "rows",
    what: "Spacing after — the value of the field",
    run: () => {
      const element = document.getElementById("inp-space-after");
      if (!element) throw new Error(`no control with id "inp-space-after" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-space-after", value),
    state: () => {
      const field = document.getElementById("inp-space-after") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-indent-left",
    area: "rows",
    what: "Indent left — the value of the field",
    run: () => {
      const element = document.getElementById("inp-indent-left");
      if (!element) throw new Error(`no control with id "inp-indent-left" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-indent-left", value),
    state: () => {
      const field = document.getElementById("inp-indent-left") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-indent-right",
    area: "rows",
    what: "Indent right — the value of the field",
    run: () => {
      const element = document.getElementById("inp-indent-right");
      if (!element) throw new Error(`no control with id "inp-indent-right" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-indent-right", value),
    state: () => {
      const field = document.getElementById("inp-indent-right") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-indent-first",
    area: "rows",
    what: "Indent first line — the value of the field",
    run: () => {
      const element = document.getElementById("inp-indent-first");
      if (!element) throw new Error(`no control with id "inp-indent-first" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-indent-first", value),
    state: () => {
      const field = document.getElementById("inp-indent-first") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-drop-cap-gap",
    area: "rows",
    what: "Drop cap distance — the value of the field",
    run: () => {
      const element = document.getElementById("inp-drop-cap-gap");
      if (!element) throw new Error(`no control with id "inp-drop-cap-gap" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-drop-cap-gap", value),
    state: () => {
      const field = document.getElementById("inp-drop-cap-gap") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("paragraph-close", "rows", "Close Paragraph (Escape)"),
  clickCommand("margins-close", "rows", "Close page (Escape)"),
  {
    name: "inp-margin-top",
    area: "rows",
    what: "Top — the value of the field",
    run: () => {
      const element = document.getElementById("inp-margin-top");
      if (!element) throw new Error(`no control with id "inp-margin-top" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-margin-top", value),
    state: () => {
      const field = document.getElementById("inp-margin-top") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-margin-bottom",
    area: "rows",
    what: "Bottom — the value of the field",
    run: () => {
      const element = document.getElementById("inp-margin-bottom");
      if (!element) throw new Error(`no control with id "inp-margin-bottom" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-margin-bottom", value),
    state: () => {
      const field = document.getElementById("inp-margin-bottom") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-margin-left",
    area: "rows",
    what: "Left — the value of the field",
    run: () => {
      const element = document.getElementById("inp-margin-left");
      if (!element) throw new Error(`no control with id "inp-margin-left" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-margin-left", value),
    state: () => {
      const field = document.getElementById("inp-margin-left") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-margin-right",
    area: "rows",
    what: "Right — the value of the field",
    run: () => {
      const element = document.getElementById("inp-margin-right");
      if (!element) throw new Error(`no control with id "inp-margin-right" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-margin-right", value),
    state: () => {
      const field = document.getElementById("inp-margin-right") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-border-width",
    area: "rows",
    what: "Thickness (pt) — the value of the field",
    run: () => {
      const element = document.getElementById("inp-border-width");
      if (!element) throw new Error(`no control with id "inp-border-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-border-width", value),
    state: () => {
      const field = document.getElementById("inp-border-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-border-color",
    area: "rows",
    what: "Border colour — the value of the field",
    run: () => {
      const element = document.getElementById("inp-border-color");
      if (!element) throw new Error(`no control with id "inp-border-color" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-border-color", value),
    state: () => {
      const field = document.getElementById("inp-border-color") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-border-padding",
    area: "rows",
    what: "Distance from the text (cm) — the value of the field",
    run: () => {
      const element = document.getElementById("inp-border-padding");
      if (!element) throw new Error(`no control with id "inp-border-padding" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-border-padding", value),
    state: () => {
      const field = document.getElementById("inp-border-padding") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-watermark-text",
    area: "rows",
    what: "Watermark text — the value of the field",
    run: () => {
      const element = document.getElementById("inp-watermark-text");
      if (!element) throw new Error(`no control with id "inp-watermark-text" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-watermark-text", value),
    state: () => {
      const field = document.getElementById("inp-watermark-text") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-watermark-color",
    area: "rows",
    what: "Watermark colour — the value of the field",
    run: () => {
      const element = document.getElementById("inp-watermark-color");
      if (!element) throw new Error(`no control with id "inp-watermark-color" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-watermark-color", value),
    state: () => {
      const field = document.getElementById("inp-watermark-color") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-watermark-angle",
    area: "rows",
    what: "Angle (degrees) — the value of the field",
    run: () => {
      const element = document.getElementById("inp-watermark-angle");
      if (!element) throw new Error(`no control with id "inp-watermark-angle" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-watermark-angle", value),
    state: () => {
      const field = document.getElementById("inp-watermark-angle") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "inp-watermark-transparency",
    area: "rows",
    what: "Transparency (%) — the value of the field",
    run: () => {
      const element = document.getElementById("inp-watermark-transparency");
      if (!element) throw new Error(`no control with id "inp-watermark-transparency" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-watermark-transparency", value),
    state: () => {
      const field = document.getElementById("inp-watermark-transparency") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("btn-tab-add", "rows", "Add a tab stop at the position"),
  clickCommand("btn-tab-remove", "rows", "Remove the chosen tab stop"),
  clickCommand("btn-tab-clear", "rows", "Remove every tab stop of this paragraph"),
  {
    name: "inp-tab-pos",
    area: "rows",
    what: "Tab stop position — the value of the field",
    run: () => {
      const element = document.getElementById("inp-tab-pos");
      if (!element) throw new Error(`no control with id "inp-tab-pos" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("inp-tab-pos", value),
    state: () => {
      const field = document.getElementById("inp-tab-pos") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "sel-tab-align",
    area: "rows",
    what: "How the text lines up on the stop — the value of the field",
    run: () => {
      const element = document.getElementById("sel-tab-align");
      if (!element) throw new Error(`no control with id "sel-tab-align" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sel-tab-align", value),
    state: () => {
      const field = document.getElementById("sel-tab-align") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "sel-tab-leader",
    area: "rows",
    what: "What fills the gap up to the stop — the value of the field",
    run: () => {
      const element = document.getElementById("sel-tab-leader");
      if (!element) throw new Error(`no control with id "sel-tab-leader" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sel-tab-leader", value),
    state: () => {
      const field = document.getElementById("sel-tab-leader") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("btn-tab-close", "rows", "Close (Escape)"),
];
