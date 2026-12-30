/**
 * The pages of the Preferences that carry values. The Agent page is not here: it is excluded.
 *
 * The names, the areas and the descriptions live in `index.html` (`data-cmd-*`).
 * Here there are only the commands that add a value or a state to that click.
 */
import type { UiCommandBehavior } from "./registry";
import { fieldCommands } from "./click";
import { setInputValue } from "./value";

const FIELDS: readonly string[] = [
  "llamacpp-batch-size",
  "llamacpp-cache-type-k",
  "llamacpp-cache-type-v",
  "llamacpp-context-shift",
  "llamacpp-ctx-size",
  "llamacpp-fit-target",
  "llamacpp-flash-attn",
  "llamacpp-mmap",
  "llamacpp-ngl",
  "llamacpp-ngl-custom",
  "llamacpp-port",
  "llamacpp-spec-type",
  "llamacpp-threads",
  "local-llamacpp-variant-select",
  "local-model-path",
  "local-model-path-id",
  "local-model-url",
  "local-model-url-id",
  "local-models-dir",
  "pref-ai-assistant-name",
  "pref-ai-assistant-prompt",
  "pref-ai-base-url",
  "pref-ai-context-interval",
  "pref-ai-interface-language",
  "pref-ai-interface-language-mirror",
  "pref-ai-lmstudio-ctx",
  "pref-ai-manual-ctx",
  "pref-ai-manual-name",
  "pref-ai-manual-select",
  "pref-ai-manual-type",
  "pref-ai-model",
  "pref-ai-model-select",
  "pref-ai-ollama-mode",
  "pref-ai-provider",
  "pref-ai-suggestions-interval",
  "pref-ai-user-name",
  "pref-ai-writing-language",
  "pref-ai-writing-language-mirror",
  "pref-custom-accent",
  "pref-custom-bg",
  "pref-custom-bg-image-fit",
  "pref-custom-bg-image-opacity",
  "pref-custom-bg-image-size",
  "pref-custom-panel",
  "pref-custom-panel-image-fit",
  "pref-custom-panel-image-opacity",
  "pref-custom-panel-image-size",
  "pref-custom-paper",
  "pref-custom-text-editor",
  "pref-custom-toolbar",
  "pref-deselect-on-click",
  "pref-entity-extraction-prompt",
  "pref-entity-extraction-role",
  "pref-fonts-editor",
  "pref-fonts-ui",
  "pref-fonts-use-bundled",
  "pref-incremental-enabled",
  "pref-incremental-max",
  "pref-program-language",
  "pref-selection-highlight",
  "pref-semantic-search-enabled",
  "pref-suggestions-prompt",
  "pref-theme",
  "pref-tool-calling-prompt",
  "pref-toolbar-display",
  "pref-updates-check-enabled",
  "pref-values-language",
];

const API_KEY_ID = "pref-ai-api-key";

/** Il campo della chiave API, o `null` se la pagina non ce l'ha. */
function apiKeyField(): HTMLInputElement | null {
  return document.getElementById(API_KEY_ID) as HTMLInputElement | null;
}

/** Il campo della chiave API, o l'errore se la pagina non ce l'ha. */
function requireApiKeyField(): HTMLInputElement {
  const field = apiKeyField();
  if (!field) throw new Error(`no control with id "${API_KEY_ID}" is in the page`);
  return field;
}

/** Una chiave già scritta non si sostituisce: la persona la cancella prima. */
function rejectStoredKey(field: HTMLInputElement): void {
  if (field.value !== "") {
    throw new Error(
      `"${API_KEY_ID}" already holds a key for this provider: only the person replaces it, by clearing the field and typing the new one.`,
    );
  }
}

/** Lo stato della chiave: `empty` o `set` (o `not in the page` se il campo manca). */
function apiKeyState(): string {
  const field = apiKeyField();
  if (!field) return "not in the page";
  return field.value === "" ? "empty" : "set";
}

/**
 * The API key belongs to the person: the agent never reads its value and never
 * replaces a stored one. The field can be filled only while it is empty.
 */
const apiKey: UiCommandBehavior = {
  name: API_KEY_ID,
  run: () => {
    requireApiKeyField().focus();
  },
  set: (value) => {
    const field = requireApiKeyField();
    rejectStoredKey(field);
    setInputValue(API_KEY_ID, value);
  },
  state: apiKeyState,
};

export const PREFERENCES_COMMANDS: UiCommandBehavior[] = [
  ...fieldCommands(FIELDS),
  apiKey,
];
