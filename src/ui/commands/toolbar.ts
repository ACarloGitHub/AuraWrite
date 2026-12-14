/**
 * The first bar: the controls a writer presses while writing.
 *
 * Le voci seguono l'elenco vero del markup — id, tipo di controllo, etichetta — e la
 * descrizione è quella che l'interfaccia già mostra: un pulsante si preme, un campo si
 * scrive. Così il modello non deve indovinare a cosa serve un nome.
 */
import type { UiCommand } from "./registry";
import { clickCommand, pressedCommand } from "./click";
import { setInputValue } from "./value";

export const TOOLBAR_COMMANDS: UiCommand[] = [
  clickCommand("btn-back-projects", "toolbar", "Back to project list"),
  clickCommand("btn-read-project", "toolbar", "Send entire project to AI chat for reading"),
  clickCommand("btn-new-project", "toolbar", "New Project"),
  clickCommand("btn-ai-settings", "toolbar", "AI Settings (prompts, style, reset)"),
  clickCommand("btn-save-db", "toolbar", "Save to Database"),
  clickCommand("suggestions-toggle", "toolbar", "suggestions-toggle"),
  clickCommand("ebook-tab-editor", "toolbar", "ebook-tab-editor"),
  clickCommand("ebook-tab-reader", "toolbar", "ebook-tab-reader"),
  clickCommand("btn-ebook-back", "toolbar", "Back"),
  clickCommand("btn-ebook-export", "toolbar", "Export EPUB"),
  clickCommand("btn-ebook-audiobook", "toolbar", "Export to Audiobook Generator"),
  clickCommand("btn-ebook-import", "toolbar", "Import EPUB"),
  clickCommand("btn-reader-import", "toolbar", "Add ebook to Reader"),
  clickCommand("btn-undo", "toolbar", "Undo (Ctrl+Z)"),
  clickCommand("btn-redo", "toolbar", "Redo (Ctrl+Y)"),
  {
    name: "sel-font-family",
    area: "toolbar",
    what: "Font Family — the value of the field",
    run: () => {
      const element = document.getElementById("sel-font-family");
      if (!element) throw new Error(`no control with id "sel-font-family" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sel-font-family", value),
    state: () => {
      const field = document.getElementById("sel-font-family") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "sel-font-size",
    area: "toolbar",
    what: "Font Size — the value of the field",
    run: () => {
      const element = document.getElementById("sel-font-size");
      if (!element) throw new Error(`no control with id "sel-font-size" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sel-font-size", value),
    state: () => {
      const field = document.getElementById("sel-font-size") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "btn-text-color",
    area: "toolbar",
    what: "Text Color — the value of the field",
    run: () => {
      const element = document.getElementById("btn-text-color");
      if (!element) throw new Error(`no control with id "btn-text-color" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("btn-text-color", value),
    state: () => {
      const field = document.getElementById("btn-text-color") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  pressedCommand("btn-highlight-toggle", "toolbar", "Toggle Highlight"),
  {
    name: "btn-highlight",
    area: "toolbar",
    what: "Highlight Color — the value of the field",
    run: () => {
      const element = document.getElementById("btn-highlight");
      if (!element) throw new Error(`no control with id "btn-highlight" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("btn-highlight", value),
    state: () => {
      const field = document.getElementById("btn-highlight") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  pressedCommand("btn-bold", "toolbar", "Bold (Ctrl+B)"),
  pressedCommand("btn-italic", "toolbar", "Italic (Ctrl+I)"),
  pressedCommand("btn-underline", "toolbar", "Underline (Ctrl+U)"),
  pressedCommand("btn-strikethrough", "toolbar", "Strikethrough (Ctrl+Shift+X)"),
  clickCommand("btn-link", "toolbar", "Insert Link (Ctrl+K)"),
  clickCommand("btn-table", "toolbar", "Insert Table"),
  clickCommand("btn-textbox", "toolbar", "Insert Text Box"),
  clickCommand("btn-shapes", "toolbar", "Insert a shape"),
  clickCommand("btn-bubble", "toolbar", "Insert a speech balloon"),
  clickCommand("btn-image", "toolbar", "Insert Image"),
  clickCommand("btn-field", "toolbar", "Insert a field: date, time or name"),
  {
    name: "field-auto",
    area: "toolbar",
    what: "field-auto — the value of the field",
    run: () => {
      const element = document.getElementById("field-auto");
      if (!element) throw new Error(`no control with id "field-auto" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("field-auto", value),
    state: () => {
      const field = document.getElementById("field-auto") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("field-update-all", "toolbar", "field-update-all"),
  {
    name: "sel-heading",
    area: "toolbar",
    what: "Style — the value of the field",
    run: () => {
      const element = document.getElementById("sel-heading");
      if (!element) throw new Error(`no control with id "sel-heading" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sel-heading", value),
    state: () => {
      const field = document.getElementById("sel-heading") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("btn-list-menu", "toolbar", "Lists"),
  pressedCommand("btn-bullet-list", "toolbar", "Bulleted list: one item per paragraph; press again to go back to plain paragraphs"),
  pressedCommand("btn-ordered-list", "toolbar", "Numbered list: one item per paragraph; press again to go back to plain paragraphs"),
  pressedCommand("btn-blockquote", "toolbar", "Block quote, in the Home toolbar next to the lists"),
  pressedCommand("btn-code-block", "toolbar", "Code block, in the Home toolbar next to the lists"),
  clickCommand("btn-decor-menu", "toolbar", "Decorative elements: opens the menu with strikethrough, quote and code (Insert toolbar)"),
  pressedCommand("btn-strikethrough-decor", "toolbar", "Strikethrough, from the Decorations menu (Insert toolbar) — the same as the S button"),
  pressedCommand("btn-blockquote-decor", "toolbar", "Quote, from the Decorations menu (Insert toolbar) — the same as the Quote button in Home"),
  pressedCommand("btn-code-block-decor", "toolbar", "Code block, from the Decorations menu (Insert toolbar) — the same as the Code button in Home"),
  clickCommand("btn-align-menu", "toolbar", "Text Alignment"),
  clickCommand("btn-page-break", "toolbar", "Page Break"),
  clickCommand("btn-cassie-pagination", "toolbar", "Toggle Auto Page Breaks (continuous mode with automatic page-break markers)"),
  clickCommand("btn-paged-mode", "toolbar", "Paged view: A4 pages with margins"),
  clickCommand("btn-continuous-mode", "toolbar", "Continuous view: the document as one roll"),
  clickCommand("btn-formatting-marks", "toolbar", "Formatting marks: spaces, tabs, paragraph marks (Ctrl+Shift+8)"),
  {
    name: "sel-line-height",
    area: "toolbar",
    what: "Line height — the value of the field",
    run: () => {
      const element = document.getElementById("sel-line-height");
      if (!element) throw new Error(`no control with id "sel-line-height" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sel-line-height", value),
    state: () => {
      const field = document.getElementById("sel-line-height") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "sel-drop-cap",
    area: "toolbar",
    what: "Drop cap — the value of the field",
    run: () => {
      const element = document.getElementById("sel-drop-cap");
      if (!element) throw new Error(`no control with id "sel-drop-cap" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sel-drop-cap", value),
    state: () => {
      const field = document.getElementById("sel-drop-cap") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("btn-border-remove", "toolbar", "Remove the border"),
  clickCommand("btn-watermark-remove", "toolbar", "Remove the watermark"),
  clickCommand("ocr-load", "toolbar", "Load file for OCR"),
  {
    name: "ocr-engine",
    area: "toolbar",
    what: "ocr-engine — the value of the field",
    run: () => {
      const element = document.getElementById("ocr-engine");
      if (!element) throw new Error(`no control with id "ocr-engine" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("ocr-engine", value),
    state: () => {
      const field = document.getElementById("ocr-engine") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "ocr-ai-quant",
    area: "toolbar",
    what: "ocr-ai-quant — the value of the field",
    run: () => {
      const element = document.getElementById("ocr-ai-quant");
      if (!element) throw new Error(`no control with id "ocr-ai-quant" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("ocr-ai-quant", value),
    state: () => {
      const field = document.getElementById("ocr-ai-quant") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "ocr-language",
    area: "toolbar",
    what: "ocr-language — the value of the field",
    run: () => {
      const element = document.getElementById("ocr-language");
      if (!element) throw new Error(`no control with id "ocr-language" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("ocr-language", value),
    state: () => {
      const field = document.getElementById("ocr-language") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "ocr-quality",
    area: "toolbar",
    what: "ocr-quality — the value of the field",
    run: () => {
      const element = document.getElementById("ocr-quality");
      if (!element) throw new Error(`no control with id "ocr-quality" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("ocr-quality", value),
    state: () => {
      const field = document.getElementById("ocr-quality") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "ocr-page-range",
    area: "toolbar",
    what: "Page range for PDFs (e.g. 1-3 or 1,3,5). Leave empty for all pages. — the value of the field",
    run: () => {
      const element = document.getElementById("ocr-page-range");
      if (!element) throw new Error(`no control with id "ocr-page-range" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("ocr-page-range", value),
    state: () => {
      const field = document.getElementById("ocr-page-range") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "ocr-output-insert",
    area: "toolbar",
    what: "ocr-output-insert — the value of the field",
    run: () => {
      const element = document.getElementById("ocr-output-insert");
      if (!element) throw new Error(`no control with id "ocr-output-insert" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("ocr-output-insert", value),
    state: () => {
      const field = document.getElementById("ocr-output-insert") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "ocr-output-save",
    area: "toolbar",
    what: "ocr-output-save — the value of the field",
    run: () => {
      const element = document.getElementById("ocr-output-save");
      if (!element) throw new Error(`no control with id "ocr-output-save" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("ocr-output-save", value),
    state: () => {
      const field = document.getElementById("ocr-output-save") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("ocr-start", "toolbar", "Start OCR"),
  clickCommand("ocr-stop", "toolbar", "Stop OCR"),
  clickCommand("ocr-close", "toolbar", "Close (Escape)"),
  {
    name: "layers-group-select",
    area: "toolbar",
    what: "Group: the free elements of one page — the value of the field",
    run: () => {
      const element = document.getElementById("layers-group-select");
      if (!element) throw new Error(`no control with id "layers-group-select" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("layers-group-select", value),
    state: () => {
      const field = document.getElementById("layers-group-select") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "layers-group-name",
    area: "toolbar",
    what: "layers-group-name — the value of the field",
    run: () => {
      const element = document.getElementById("layers-group-name");
      if (!element) throw new Error(`no control with id "layers-group-name" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("layers-group-name", value),
    state: () => {
      const field = document.getElementById("layers-group-name") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "mcp-plan-select",
    area: "toolbar",
    what: "Select plan — the value of the field",
    run: () => {
      const element = document.getElementById("mcp-plan-select");
      if (!element) throw new Error(`no control with id "mcp-plan-select" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("mcp-plan-select", value),
    state: () => {
      const field = document.getElementById("mcp-plan-select") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("mcp-plan-new", "toolbar", "New plan"),
  clickCommand("mcp-plan-delete", "toolbar", "Delete plan"),
  clickCommand("mcp-plan-open-editor", "toolbar", "Open in editor"),
  {
    name: "mcp-new-plan-name",
    area: "toolbar",
    what: "New plan name — the value of the field",
    run: () => {
      const element = document.getElementById("mcp-new-plan-name");
      if (!element) throw new Error(`no control with id "mcp-new-plan-name" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("mcp-new-plan-name", value),
    state: () => {
      const field = document.getElementById("mcp-new-plan-name") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("mcp-new-plan-confirm", "toolbar", "mcp-new-plan-confirm"),
  clickCommand("mcp-wiki-refresh", "toolbar", "Refresh wiki pages"),
  clickCommand("mcp-wiki-new", "toolbar", "New wiki page"),
  {
    name: "mcp-wiki-new-name",
    area: "toolbar",
    what: "New wiki page name — the value of the field",
    run: () => {
      const element = document.getElementById("mcp-wiki-new-name");
      if (!element) throw new Error(`no control with id "mcp-wiki-new-name" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("mcp-wiki-new-name", value),
    state: () => {
      const field = document.getElementById("mcp-wiki-new-name") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("mcp-wiki-new-confirm", "toolbar", "mcp-wiki-new-confirm"),
  clickCommand("mcp-data-chat-delete", "toolbar", "Delete all chat history"),
  clickCommand("mcp-data-rag-delete", "toolbar", "Delete all RAG data"),
  clickCommand("mcp-data-wiki-delete", "toolbar", "Delete all wiki pages"),
  clickCommand("mcp-data-plans-delete", "toolbar", "Delete all plans"),
  clickCommand("mcp-data-delete-all", "toolbar", "Delete ALL AI data"),
  clickCommand("ai-ingest", "toolbar", "Ingest the document in the editor into this chat"),
  clickCommand("ai-new-chat", "toolbar", "New chat — close the current session and start a fresh one"),
  clickCommand("ai-permission-deny", "toolbar", "ai-permission-deny"),
  clickCommand("ai-permission-session", "toolbar", "ai-permission-session"),
  clickCommand("ai-permission-always", "toolbar", "ai-permission-always"),
  {
    name: "ai-input",
    area: "toolbar",
    what: "AI chat input — the value of the field",
    run: () => {
      const element = document.getElementById("ai-input");
      if (!element) throw new Error(`no control with id "ai-input" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("ai-input", value),
    state: () => {
      const field = document.getElementById("ai-input") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("ai-attach", "toolbar", "Attach image or document"),
  clickCommand("ai-stop", "toolbar", "Stop"),
  clickCommand("ai-send", "toolbar", "Send"),
  clickCommand("ai-synonyms", "toolbar", "Synonyms — Select a word first"),
  clickCommand("btn-ocr-footer", "toolbar", "OCR (import text from an image or a PDF)"),
  {
    name: "doc-language",
    area: "toolbar",
    what: "Language of this document — the value of the field",
    run: () => {
      const element = document.getElementById("doc-language");
      if (!element) throw new Error(`no control with id "doc-language" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("doc-language", value),
    state: () => {
      const field = document.getElementById("doc-language") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("btn-follow-cursor", "toolbar", "The sheet follows the cursor when it scrolls sideways"),
  clickCommand("btn-open-file", "toolbar", "Open a file (Ctrl+O)"),
  clickCommand("btn-save-file", "toolbar", "Save (Ctrl+S)"),
  clickCommand("btn-print-preview", "toolbar", "Print preview"),
  clickCommand("btn-print", "toolbar", "Print"),
  clickCommand("btn-view-projects", "toolbar", "Projects panel"),
  clickCommand("btn-view-suggestions", "toolbar", "Suggestions panel"),
  clickCommand("btn-view-ebooks", "toolbar", "Ebooks panel"),
  clickCommand("btn-view-ai", "toolbar", "AI assistant"),
  clickCommand("btn-view-mcp", "toolbar", "MCP panel"),
  clickCommand("btn-view-layers", "toolbar", "Layers of the page"),
  pressedCommand("btn-ocr", "toolbar", "OCR (Optical Character Recognition)"),
  clickCommand("ocr-ai-runtime-download", "toolbar", "ocr-ai-runtime-download"),
  {
    name: "export-project-vault-name",
    area: "toolbar",
    what: "Vault name — the value of the field",
    run: () => {
      const element = document.getElementById("export-project-vault-name");
      if (!element) throw new Error(`no control with id "export-project-vault-name" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("export-project-vault-name", value),
    state: () => {
      const field = document.getElementById("export-project-vault-name") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("export-project-browse", "toolbar", "export-project-browse"),
  {
    name: "export-project-include-ai-index",
    area: "toolbar",
    what: "export-project-include-ai-index — the value of the field",
    run: () => {
      const element = document.getElementById("export-project-include-ai-index");
      if (!element) throw new Error(`no control with id "export-project-include-ai-index" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("export-project-include-ai-index", value),
    state: () => {
      const field = document.getElementById("export-project-include-ai-index") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("export-project-start", "toolbar", "export-project-start"),
];
