/**
 * The pages of the Preferences that carry values. The Agent page is not here: it is excluded.
 *
 * Le voci seguono l'elenco vero del markup — id, tipo di controllo, etichetta — e la
 * descrizione è quella che l'interfaccia già mostra: un pulsante si preme, un campo si
 * scrive. Così il modello non deve indovinare a cosa serve un nome.
 */
import type { UiCommand } from "./registry";
import { clickCommand } from "./click";
import { setInputValue } from "./value";

export const PREFERENCES_COMMANDS: UiCommand[] = [
  {
    name: "pref-theme",
    area: "preferences",
    what: "Theme — the value of the field",
    run: () => {
      const element = document.getElementById("pref-theme");
      if (!element) throw new Error(`no control with id "pref-theme" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-theme", value),
    state: () => {
      const field = document.getElementById("pref-theme") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-toolbar-display",
    area: "preferences",
    what: "Toolbar buttons — the value of the field",
    run: () => {
      const element = document.getElementById("pref-toolbar-display");
      if (!element) throw new Error(`no control with id "pref-toolbar-display" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-toolbar-display", value),
    state: () => {
      const field = document.getElementById("pref-toolbar-display") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-custom-bg",
    area: "preferences",
    what: "Background (around the sheet): — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-bg");
      if (!element) throw new Error(`no control with id "pref-custom-bg" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-bg", value),
    state: () => {
      const field = document.getElementById("pref-custom-bg") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("pref-custom-bg-image-choose", "preferences", "Background image:"),
  {
    name: "pref-custom-bg-image-fit",
    area: "preferences",
    what: "How the image fills the area — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-bg-image-fit");
      if (!element) throw new Error(`no control with id "pref-custom-bg-image-fit" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-bg-image-fit", value),
    state: () => {
      const field = document.getElementById("pref-custom-bg-image-fit") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-custom-bg-image-size",
    area: "preferences",
    what: "Size: 100 is as wide as the area, 1 is a dot — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-bg-image-size");
      if (!element) throw new Error(`no control with id "pref-custom-bg-image-size" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-bg-image-size", value),
    state: () => {
      const field = document.getElementById("pref-custom-bg-image-size") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-custom-bg-image-opacity",
    area: "preferences",
    what: "Image opacity (percent) — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-bg-image-opacity");
      if (!element) throw new Error(`no control with id "pref-custom-bg-image-opacity" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-bg-image-opacity", value),
    state: () => {
      const field = document.getElementById("pref-custom-bg-image-opacity") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("pref-custom-bg-image-remove", "preferences", "Remove the background image"),
  {
    name: "pref-custom-paper",
    area: "preferences",
    what: "Paper (the sheet): — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-paper");
      if (!element) throw new Error(`no control with id "pref-custom-paper" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-paper", value),
    state: () => {
      const field = document.getElementById("pref-custom-paper") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-custom-panel",
    area: "preferences",
    what: "Panels: — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-panel");
      if (!element) throw new Error(`no control with id "pref-custom-panel" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-panel", value),
    state: () => {
      const field = document.getElementById("pref-custom-panel") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("pref-custom-panel-image-choose", "preferences", "Panels image:"),
  {
    name: "pref-custom-panel-image-fit",
    area: "preferences",
    what: "How the image fills the area — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-panel-image-fit");
      if (!element) throw new Error(`no control with id "pref-custom-panel-image-fit" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-panel-image-fit", value),
    state: () => {
      const field = document.getElementById("pref-custom-panel-image-fit") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-custom-panel-image-size",
    area: "preferences",
    what: "Size: 100 is as wide as the area, 1 is a dot — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-panel-image-size");
      if (!element) throw new Error(`no control with id "pref-custom-panel-image-size" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-panel-image-size", value),
    state: () => {
      const field = document.getElementById("pref-custom-panel-image-size") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-custom-panel-image-opacity",
    area: "preferences",
    what: "Image opacity (percent) — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-panel-image-opacity");
      if (!element) throw new Error(`no control with id "pref-custom-panel-image-opacity" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-panel-image-opacity", value),
    state: () => {
      const field = document.getElementById("pref-custom-panel-image-opacity") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("pref-custom-panel-image-remove", "preferences", "Remove the panels image"),
  {
    name: "pref-custom-toolbar",
    area: "preferences",
    what: "Bars (toolbar and footer): — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-toolbar");
      if (!element) throw new Error(`no control with id "pref-custom-toolbar" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-toolbar", value),
    state: () => {
      const field = document.getElementById("pref-custom-toolbar") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-custom-text-editor",
    area: "preferences",
    what: "Text: — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-text-editor");
      if (!element) throw new Error(`no control with id "pref-custom-text-editor" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-text-editor", value),
    state: () => {
      const field = document.getElementById("pref-custom-text-editor") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-custom-accent",
    area: "preferences",
    what: "Accent: — the value of the field",
    run: () => {
      const element = document.getElementById("pref-custom-accent");
      if (!element) throw new Error(`no control with id "pref-custom-accent" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-custom-accent", value),
    state: () => {
      const field = document.getElementById("pref-custom-accent") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-selection-highlight",
    area: "preferences",
    what: "AI Selection Highlight color — the value of the field",
    run: () => {
      const element = document.getElementById("pref-selection-highlight");
      if (!element) throw new Error(`no control with id "pref-selection-highlight" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-selection-highlight", value),
    state: () => {
      const field = document.getElementById("pref-selection-highlight") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-updates-check-enabled",
    area: "preferences",
    what: "pref-updates-check-enabled — the value of the field",
    run: () => {
      const element = document.getElementById("pref-updates-check-enabled");
      if (!element) throw new Error(`no control with id "pref-updates-check-enabled" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-updates-check-enabled", value),
    state: () => {
      const field = document.getElementById("pref-updates-check-enabled") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-values-language",
    area: "preferences",
    what: "Language of values — the value of the field",
    run: () => {
      const element = document.getElementById("pref-values-language");
      if (!element) throw new Error(`no control with id "pref-values-language" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-values-language", value),
    state: () => {
      const field = document.getElementById("pref-values-language") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-interface-language",
    area: "preferences",
    what: "AI Interface Language — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-interface-language");
      if (!element) throw new Error(`no control with id "pref-ai-interface-language" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-interface-language", value),
    state: () => {
      const field = document.getElementById("pref-ai-interface-language") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-writing-language",
    area: "preferences",
    what: "AI Writing Language — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-writing-language");
      if (!element) throw new Error(`no control with id "pref-ai-writing-language" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-writing-language", value),
    state: () => {
      const field = document.getElementById("pref-ai-writing-language") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-program-language",
    area: "preferences",
    what: "Program interface — the value of the field",
    run: () => {
      const element = document.getElementById("pref-program-language");
      if (!element) throw new Error(`no control with id "pref-program-language" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-program-language", value),
    state: () => {
      const field = document.getElementById("pref-program-language") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-provider",
    area: "preferences",
    what: "AI Provider — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-provider");
      if (!element) throw new Error(`no control with id "pref-ai-provider" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-provider", value),
    state: () => {
      const field = document.getElementById("pref-ai-provider") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-manual-select",
    area: "preferences",
    what: "Select a manual provider — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-manual-select");
      if (!element) throw new Error(`no control with id "pref-ai-manual-select" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-manual-select", value),
    state: () => {
      const field = document.getElementById("pref-ai-manual-select") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("pref-ai-manual-delete", "preferences", "Delete this manual provider and its API key"),
  {
    name: "pref-ai-manual-name",
    area: "preferences",
    what: "Manual provider name — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-manual-name");
      if (!element) throw new Error(`no control with id "pref-ai-manual-name" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-manual-name", value),
    state: () => {
      const field = document.getElementById("pref-ai-manual-name") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-manual-type",
    area: "preferences",
    what: "API Type — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-manual-type");
      if (!element) throw new Error(`no control with id "pref-ai-manual-type" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-manual-type", value),
    state: () => {
      const field = document.getElementById("pref-ai-manual-type") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-ollama-mode",
    area: "preferences",
    what: "Ollama Mode — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-ollama-mode");
      if (!element) throw new Error(`no control with id "pref-ai-ollama-mode" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-ollama-mode", value),
    state: () => {
      const field = document.getElementById("pref-ai-ollama-mode") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-model-select",
    area: "preferences",
    what: "Select model — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-model-select");
      if (!element) throw new Error(`no control with id "pref-ai-model-select" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-model-select", value),
    state: () => {
      const field = document.getElementById("pref-ai-model-select") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("pref-ai-model-refresh", "preferences", "Refresh model list from provider"),
  {
    name: "pref-ai-model",
    area: "preferences",
    what: "Model name — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-model");
      if (!element) throw new Error(`no control with id "pref-ai-model" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-model", value),
    state: () => {
      const field = document.getElementById("pref-ai-model") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("llamacpp-stop-server-ai", "preferences", "llamacpp-stop-server-ai"),
  {
    name: "pref-ai-api-key",
    area: "preferences",
    what: "API Key — the provider's secret: the person types it, the agent never reads it and never replaces a stored one",
    run: () => {
      const element = document.getElementById("pref-ai-api-key");
      if (!element) throw new Error(`no control with id "pref-ai-api-key" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => {
      const field = document.getElementById("pref-ai-api-key") as HTMLInputElement | null;
      if (!field) throw new Error(`no control with id "pref-ai-api-key" is in the page`);
      // A key already in the box is the person's. Replacing it from a command
      // means a secret travelling through the chat, so the write is refused and
      // the reason says who can do it instead. An empty box is a new provider
      // (`clearManualForm`, ai-provider-tab.ts:122) and can be filled.
      if (field.value !== "") {
        throw new Error(
          `"pref-ai-api-key" already holds a key for this provider: only the person replaces it, by clearing the field and typing the new one.`,
        );
      }
      setInputValue("pref-ai-api-key", value);
    },
    state: () => {
      const field = document.getElementById("pref-ai-api-key") as HTMLInputElement | null;
      if (!field) return "not in the page";
      // The value is never read back: a key that can be read can be repeated, and
      // this one belongs to the person. `set` is what tells the agent whether a
      // provider already has a key, which is all it needs to know.
      return field.value === "" ? "empty" : "set";
    },
  },
  {
    name: "pref-ai-base-url",
    area: "preferences",
    what: "Base URL — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-base-url");
      if (!element) throw new Error(`no control with id "pref-ai-base-url" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-base-url", value),
    state: () => {
      const field = document.getElementById("pref-ai-base-url") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-lmstudio-ctx",
    area: "preferences",
    what: "LM Studio context size override — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-lmstudio-ctx");
      if (!element) throw new Error(`no control with id "pref-ai-lmstudio-ctx" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-lmstudio-ctx", value),
    state: () => {
      const field = document.getElementById("pref-ai-lmstudio-ctx") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-manual-ctx",
    area: "preferences",
    what: "Manual provider context size — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-manual-ctx");
      if (!element) throw new Error(`no control with id "pref-ai-manual-ctx" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-manual-ctx", value),
    state: () => {
      const field = document.getElementById("pref-ai-manual-ctx") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-interface-language-mirror",
    area: "preferences",
    what: "Interface Language — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-interface-language-mirror");
      if (!element) throw new Error(`no control with id "pref-ai-interface-language-mirror" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-interface-language-mirror", value),
    state: () => {
      const field = document.getElementById("pref-ai-interface-language-mirror") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-writing-language-mirror",
    area: "preferences",
    what: "Writing Language — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-writing-language-mirror");
      if (!element) throw new Error(`no control with id "pref-ai-writing-language-mirror" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-writing-language-mirror", value),
    state: () => {
      const field = document.getElementById("pref-ai-writing-language-mirror") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-assistant-name",
    area: "preferences",
    what: "Assistant Name — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-assistant-name");
      if (!element) throw new Error(`no control with id "pref-ai-assistant-name" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-assistant-name", value),
    state: () => {
      const field = document.getElementById("pref-ai-assistant-name") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-user-name",
    area: "preferences",
    what: "User Name — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-user-name");
      if (!element) throw new Error(`no control with id "pref-ai-user-name" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-user-name", value),
    state: () => {
      const field = document.getElementById("pref-ai-user-name") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-suggestions-interval",
    area: "preferences",
    what: "Suggestions Interval (seconds) — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-suggestions-interval");
      if (!element) throw new Error(`no control with id "pref-ai-suggestions-interval" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-suggestions-interval", value),
    state: () => {
      const field = document.getElementById("pref-ai-suggestions-interval") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-context-interval",
    area: "preferences",
    what: "Context Update Interval (seconds) — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-context-interval");
      if (!element) throw new Error(`no control with id "pref-ai-context-interval" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-context-interval", value),
    state: () => {
      const field = document.getElementById("pref-ai-context-interval") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-suggestions-prompt",
    area: "preferences",
    what: "Suggestions Prompt — the value of the field",
    run: () => {
      const element = document.getElementById("pref-suggestions-prompt");
      if (!element) throw new Error(`no control with id "pref-suggestions-prompt" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-suggestions-prompt", value),
    state: () => {
      const field = document.getElementById("pref-suggestions-prompt") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-ai-assistant-prompt",
    area: "preferences",
    what: "AI Assistant Prompt — the value of the field",
    run: () => {
      const element = document.getElementById("pref-ai-assistant-prompt");
      if (!element) throw new Error(`no control with id "pref-ai-assistant-prompt" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-ai-assistant-prompt", value),
    state: () => {
      const field = document.getElementById("pref-ai-assistant-prompt") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("embed-llamacpp-download", "preferences", "embed-llamacpp-download"),
  clickCommand("embed-llamacpp-remove", "preferences", "embed-llamacpp-remove"),
  clickCommand("embed-nomic-download", "preferences", "embed-nomic-download"),
  clickCommand("embed-nomic-remove", "preferences", "embed-nomic-remove"),
  clickCommand("embed-remove-all", "preferences", "embed-remove-all"),
  clickCommand("embed-reshow-onboarding", "preferences", "embed-reshow-onboarding"),
  {
    name: "local-models-dir",
    area: "preferences",
    what: "Models directory path — the value of the field",
    run: () => {
      const element = document.getElementById("local-models-dir");
      if (!element) throw new Error(`no control with id "local-models-dir" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("local-models-dir", value),
    state: () => {
      const field = document.getElementById("local-models-dir") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("local-models-dir-browse", "preferences", "local-models-dir-browse"),
  clickCommand("local-models-dir-reset", "preferences", "local-models-dir-reset"),
  clickCommand("local-hardware-refresh", "preferences", "local-hardware-refresh"),
  {
    name: "local-model-url",
    area: "preferences",
    what: "Model download URL — the value of the field",
    run: () => {
      const element = document.getElementById("local-model-url");
      if (!element) throw new Error(`no control with id "local-model-url" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("local-model-url", value),
    state: () => {
      const field = document.getElementById("local-model-url") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "local-model-url-id",
    area: "preferences",
    what: "Model ID for download — the value of the field",
    run: () => {
      const element = document.getElementById("local-model-url-id");
      if (!element) throw new Error(`no control with id "local-model-url-id" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("local-model-url-id", value),
    state: () => {
      const field = document.getElementById("local-model-url-id") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("local-model-url-download", "preferences", "local-model-url-download"),
  {
    name: "local-model-path",
    area: "preferences",
    what: "Path to local GGUF model file — the value of the field",
    run: () => {
      const element = document.getElementById("local-model-path");
      if (!element) throw new Error(`no control with id "local-model-path" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("local-model-path", value),
    state: () => {
      const field = document.getElementById("local-model-path") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "local-model-path-id",
    area: "preferences",
    what: "Model ID for local file — the value of the field",
    run: () => {
      const element = document.getElementById("local-model-path-id");
      if (!element) throw new Error(`no control with id "local-model-path-id" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("local-model-path-id", value),
    state: () => {
      const field = document.getElementById("local-model-path-id") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("local-model-path-register", "preferences", "local-model-path-register"),
  {
    name: "local-llamacpp-variant-select",
    area: "preferences",
    what: "llama.cpp runtime variant — the value of the field",
    run: () => {
      const element = document.getElementById("local-llamacpp-variant-select");
      if (!element) throw new Error(`no control with id "local-llamacpp-variant-select" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("local-llamacpp-variant-select", value),
    state: () => {
      const field = document.getElementById("local-llamacpp-variant-select") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("local-llamacpp-download-variant", "preferences", "local-llamacpp-download-variant"),
  {
    name: "llamacpp-ctx-size",
    area: "preferences",
    what: "Context Size (tokens) — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-ctx-size");
      if (!element) throw new Error(`no control with id "llamacpp-ctx-size" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-ctx-size", value),
    state: () => {
      const field = document.getElementById("llamacpp-ctx-size") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-ngl",
    area: "preferences",
    what: "GPU Layers — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-ngl");
      if (!element) throw new Error(`no control with id "llamacpp-ngl" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-ngl", value),
    state: () => {
      const field = document.getElementById("llamacpp-ngl") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-ngl-custom",
    area: "preferences",
    what: "Custom GPU layers count — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-ngl-custom");
      if (!element) throw new Error(`no control with id "llamacpp-ngl-custom" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-ngl-custom", value),
    state: () => {
      const field = document.getElementById("llamacpp-ngl-custom") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-fit-target",
    area: "preferences",
    what: "GPU VRAM Margin (MiB) — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-fit-target");
      if (!element) throw new Error(`no control with id "llamacpp-fit-target" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-fit-target", value),
    state: () => {
      const field = document.getElementById("llamacpp-fit-target") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-cache-type-k",
    area: "preferences",
    what: "KV Cache K Type — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-cache-type-k");
      if (!element) throw new Error(`no control with id "llamacpp-cache-type-k" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-cache-type-k", value),
    state: () => {
      const field = document.getElementById("llamacpp-cache-type-k") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-cache-type-v",
    area: "preferences",
    what: "KV Cache V Type — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-cache-type-v");
      if (!element) throw new Error(`no control with id "llamacpp-cache-type-v" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-cache-type-v", value),
    state: () => {
      const field = document.getElementById("llamacpp-cache-type-v") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-flash-attn",
    area: "preferences",
    what: "Flash Attention — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-flash-attn");
      if (!element) throw new Error(`no control with id "llamacpp-flash-attn" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-flash-attn", value),
    state: () => {
      const field = document.getElementById("llamacpp-flash-attn") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-threads",
    area: "preferences",
    what: "CPU Threads — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-threads");
      if (!element) throw new Error(`no control with id "llamacpp-threads" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-threads", value),
    state: () => {
      const field = document.getElementById("llamacpp-threads") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-port",
    area: "preferences",
    what: "Server Port — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-port");
      if (!element) throw new Error(`no control with id "llamacpp-port" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-port", value),
    state: () => {
      const field = document.getElementById("llamacpp-port") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-batch-size",
    area: "preferences",
    what: "Batch Size — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-batch-size");
      if (!element) throw new Error(`no control with id "llamacpp-batch-size" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-batch-size", value),
    state: () => {
      const field = document.getElementById("llamacpp-batch-size") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-spec-type",
    area: "preferences",
    what: "Speculative Decoding — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-spec-type");
      if (!element) throw new Error(`no control with id "llamacpp-spec-type" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-spec-type", value),
    state: () => {
      const field = document.getElementById("llamacpp-spec-type") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-mmap",
    area: "preferences",
    what: "Memory-mapped model (mmap) — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-mmap");
      if (!element) throw new Error(`no control with id "llamacpp-mmap" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-mmap", value),
    state: () => {
      const field = document.getElementById("llamacpp-mmap") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "llamacpp-context-shift",
    area: "preferences",
    what: "Context shift (continue past context limit) — the value of the field",
    run: () => {
      const element = document.getElementById("llamacpp-context-shift");
      if (!element) throw new Error(`no control with id "llamacpp-context-shift" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("llamacpp-context-shift", value),
    state: () => {
      const field = document.getElementById("llamacpp-context-shift") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("llamacpp-start-server", "preferences", "llamacpp-start-server"),
  clickCommand("llamacpp-stop-server", "preferences", "llamacpp-stop-server"),
  {
    name: "pref-incremental-enabled",
    area: "preferences",
    what: "pref-incremental-enabled — the value of the field",
    run: () => {
      const element = document.getElementById("pref-incremental-enabled");
      if (!element) throw new Error(`no control with id "pref-incremental-enabled" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-incremental-enabled", value),
    state: () => {
      const field = document.getElementById("pref-incremental-enabled") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-incremental-max",
    area: "preferences",
    what: "Max snapshots — the value of the field",
    run: () => {
      const element = document.getElementById("pref-incremental-max");
      if (!element) throw new Error(`no control with id "pref-incremental-max" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-incremental-max", value),
    state: () => {
      const field = document.getElementById("pref-incremental-max") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-deselect-on-click",
    area: "preferences",
    what: "pref-deselect-on-click — the value of the field",
    run: () => {
      const element = document.getElementById("pref-deselect-on-click");
      if (!element) throw new Error(`no control with id "pref-deselect-on-click" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-deselect-on-click", value),
    state: () => {
      const field = document.getElementById("pref-deselect-on-click") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("pref-reset-all-data", "preferences", "pref-reset-all-data"),
  {
    name: "pref-semantic-search-enabled",
    area: "preferences",
    what: "pref-semantic-search-enabled — the value of the field",
    run: () => {
      const element = document.getElementById("pref-semantic-search-enabled");
      if (!element) throw new Error(`no control with id "pref-semantic-search-enabled" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-semantic-search-enabled", value),
    state: () => {
      const field = document.getElementById("pref-semantic-search-enabled") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-entity-extraction-role",
    area: "preferences",
    what: "Entity Extraction Role — the value of the field",
    run: () => {
      const element = document.getElementById("pref-entity-extraction-role");
      if (!element) throw new Error(`no control with id "pref-entity-extraction-role" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-entity-extraction-role", value),
    state: () => {
      const field = document.getElementById("pref-entity-extraction-role") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-entity-extraction-prompt",
    area: "preferences",
    what: "Extraction Prompt — the value of the field",
    run: () => {
      const element = document.getElementById("pref-entity-extraction-prompt");
      if (!element) throw new Error(`no control with id "pref-entity-extraction-prompt" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-entity-extraction-prompt", value),
    state: () => {
      const field = document.getElementById("pref-entity-extraction-prompt") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-tool-calling-prompt",
    area: "preferences",
    what: "Tool Calling Prompt — the value of the field",
    run: () => {
      const element = document.getElementById("pref-tool-calling-prompt");
      if (!element) throw new Error(`no control with id "pref-tool-calling-prompt" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-tool-calling-prompt", value),
    state: () => {
      const field = document.getElementById("pref-tool-calling-prompt") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-fonts-use-bundled",
    area: "preferences",
    what: "pref-fonts-use-bundled — the value of the field",
    run: () => {
      const element = document.getElementById("pref-fonts-use-bundled");
      if (!element) throw new Error(`no control with id "pref-fonts-use-bundled" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-fonts-use-bundled", value),
    state: () => {
      const field = document.getElementById("pref-fonts-use-bundled") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("pref-fonts-open-dir", "preferences", "pref-fonts-open-dir"),
  clickCommand("pref-fonts-reload", "preferences", "pref-fonts-reload"),
  {
    name: "pref-fonts-editor",
    area: "preferences",
    what: "Editor font (prose) — the value of the field",
    run: () => {
      const element = document.getElementById("pref-fonts-editor");
      if (!element) throw new Error(`no control with id "pref-fonts-editor" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-fonts-editor", value),
    state: () => {
      const field = document.getElementById("pref-fonts-editor") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "pref-fonts-ui",
    area: "preferences",
    what: "UI font (interface) — the value of the field",
    run: () => {
      const element = document.getElementById("pref-fonts-ui");
      if (!element) throw new Error(`no control with id "pref-fonts-ui" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("pref-fonts-ui", value),
    state: () => {
      const field = document.getElementById("pref-fonts-ui") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("pref-maintenance-clean-links", "preferences", "pref-maintenance-clean-links"),
  clickCommand("embeddings-onboarding-download", "preferences", "embeddings-onboarding-download"),
];
