/**
 * Preferences modal: open/close, drag, tab switching, prompt reset,
 * save-from-modal, fonts tab and maintenance tab wiring.
 * Extracted from main.ts (2026-08-21, refactoring plan step 1.7).
 *
 * `savePreferencesFromModal` is the synchronous re-read + save used by the
 * AI Provider tab (passed there as a dependency from main.ts).
 */
import { invoke } from "@tauri-apps/api/core";
import { openPath as openLocalPath } from "@tauri-apps/plugin-opener";
import { showErrorToast } from "../error-boundary";
import { ensureFontOption, fillUserFontOptions, reloadUserFonts } from "../editor/fonts-ui";
import { getEffectiveProviderName, getCachedApiKey, preloadApiKey } from "../ai-panel/ai-manager";
import { PROVIDER_BASE_URLS } from "../ai-panel/providers";
import {
  MANUAL_PROVIDER,
  foldDraftIntoProfiles,
  getManualProfiles,
  getActiveManualName,
  manualSecretName,
} from "../ai-panel/manual-providers";
import {
  type Preferences,
  type ThemeMode,
  defaultSuggestionsPrompt,
  defaultAIAssistantPrompt,
  defaultEntityExtractionPrompt,
  defaultToolCallingPrompt,
  getPreferences,
  persistPreferences,
} from "./store";
import { updateApiKeyGroupVisibility, refreshModelList, renderManualProfiles, loadManualProfileIntoForm } from "./ai-provider-tab";
import { contrastWarning, themeInputOf } from "./custom-theme";
import { renderCustomThemeForm, setupCustomThemeControls } from "./custom-theme-ui";
import { loadPermissionsList } from "./agent-tab";
import { languageOptions, SYSTEM_LANGUAGE } from "../i18n/languages";
import { resolveLanguage, setValuesLanguage } from "../i18n/regional";
import { showConfirmDialog } from "../ui/dialogs";

/** DOM application of preferences (theme, highlight, fonts) stays in main.ts. */
export interface PreferencesModalDeps {
  applyPreferences: (prefs: Preferences) => void;
  updateThemeIcon: (theme: ThemeMode) => void;
}

async function savePreferences(prefs: Preferences, deps: PreferencesModalDeps): Promise<void> {
  await persistPreferences(prefs);
  deps.applyPreferences(prefs);
}

/** Writes the stored state into every field of the Preferences form. */
function fillPreferencesForm(prefs: Preferences): void {
  fillAppearanceFields(prefs);
  fillAiProviderFields(prefs);
  fillLanguageFields(prefs);
  fillAiBehaviorFields(prefs);
  fillEditorFields(prefs);
  fillAgentFields(prefs);
}

/** Theme, custom colours and the theme's own form. */
function fillAppearanceFields(prefs: Preferences): void {
  (document.getElementById("pref-theme") as HTMLSelectElement).value =
    prefs.theme;
  (document.getElementById("pref-toolbar-display") as HTMLSelectElement).value =
    prefs.toolbarDisplayMode;
  (document.getElementById("pref-custom-bg") as HTMLInputElement).value =
    prefs.customBg;
  (document.getElementById("pref-custom-toolbar") as HTMLInputElement).value =
    prefs.customToolbar;
  (document.getElementById("pref-custom-paper") as HTMLInputElement).value =
    prefs.customPaper;
  (document.getElementById("pref-custom-panel") as HTMLInputElement).value =
    prefs.customPanel;
  (
    document.getElementById("pref-custom-text-editor") as HTMLInputElement
  ).value = prefs.customTextEditor;
  (document.getElementById("pref-custom-accent") as HTMLInputElement).value = prefs.customAccent;
  // The theme's images and its per-zone looks are built here, from the stored
  // preferences: they are not fields this form saves field by field.
  renderCustomThemeForm(prefs);
}

/** Provider, model, key, base URL and the manual profiles. */
function fillAiProviderFields(prefs: Preferences): void {
  (document.getElementById("pref-ai-provider") as HTMLSelectElement).value =
    prefs.aiProvider;
  (document.getElementById("pref-ai-ollama-mode") as HTMLSelectElement).value =
    prefs.aiOllamaMode;
  (document.getElementById("pref-ai-model") as HTMLInputElement).value =
    prefs.aiModel;
  const effectiveProviderForKey = getEffectiveProviderName(prefs.aiProvider, prefs.aiOllamaMode);
  (document.getElementById("pref-ai-api-key") as HTMLInputElement).value =
    getCachedApiKey(effectiveProviderForKey) ?? "";
  const effectiveProviderForUrl = (prefs.aiProvider === "ollama" && prefs.aiOllamaMode === "cloud")
    ? "ollama-cloud" : prefs.aiProvider;
  const baseUrlInput = document.getElementById("pref-ai-base-url") as HTMLInputElement | null;
  if (baseUrlInput) {
    const savedUrl = prefs.aiBaseUrl.trim().replace(/\/+$/, "");
    const defaultUrl = PROVIDER_BASE_URLS[effectiveProviderForUrl] || "";
    if (savedUrl) {
      baseUrlInput.value = savedUrl;
    } else {
      baseUrlInput.value = defaultUrl;
    }
  }
  const lmstudioCtxInput = document.getElementById("pref-ai-lmstudio-ctx") as HTMLInputElement | null;
  if (lmstudioCtxInput) {
    lmstudioCtxInput.value = localStorage.getItem("aurawrite-lmstudio-ctx-size") || "";
  }
  // Manual provider profiles: the dropdown of names, the profile in use and
  // its own fields.
  const manualActiveName = prefs.aiProvider === MANUAL_PROVIDER
    ? (prefs.aiManualActive || getActiveManualName())
    : "";
  const manualProfile = getManualProfiles().find(
    (p) => p.name.toLowerCase() === manualActiveName.toLowerCase(),
  ) || null;
  // The dropdown shows the profile in use only if it is really registered;
  // an unregistered name (a profile being typed) leaves the dropdown on the
  // placeholder while the name field keeps the text.
  renderManualProfiles(manualProfile ? manualProfile.name : "");
  if (manualProfile) {
    // The profile is the authority for its own fields (address, model, key,
    // dialect, context): show exactly what is stored, never a stale mirror.
    loadManualProfileIntoForm(manualProfile);
  } else {
    const manualNameInput = document.getElementById("pref-ai-manual-name") as HTMLInputElement | null;
    if (manualNameInput) manualNameInput.value = manualActiveName;
  }
}

/** AI interface/writing languages, their mirrors and the language of values. */
function fillLanguageFields(prefs: Preferences): void {
  (
    document.getElementById("pref-ai-interface-language") as HTMLSelectElement
  ).value = prefs.aiInterfaceLanguage;
  (
    document.getElementById("pref-ai-writing-language") as HTMLSelectElement
  ).value = prefs.aiWritingLanguage;
  // The two selects are shown twice - here in Language settings and in AI
  // Behavior - and both views show the same stored choice.
  const interfaceMirror = document.getElementById(
    "pref-ai-interface-language-mirror",
  ) as HTMLSelectElement | null;
  if (interfaceMirror) interfaceMirror.value = prefs.aiInterfaceLanguage;
  const writingMirror = document.getElementById(
    "pref-ai-writing-language-mirror",
  ) as HTMLSelectElement | null;
  if (writingMirror) writingMirror.value = prefs.aiWritingLanguage;
  // The language of the values: the picker is built once, the first time the
  // window opens, and shows the stored intention (the word "system" included),
  // never the language the system resolved to.
  const valuesLanguage = document.getElementById("pref-values-language") as HTMLSelectElement | null;
  if (valuesLanguage) {
    fillValuesLanguages(valuesLanguage);
    valuesLanguage.value = prefs.valuesLanguage || SYSTEM_LANGUAGE;
    if (!valuesLanguage.value) valuesLanguage.value = SYSTEM_LANGUAGE;
  }
}

/** Assistant and user names, intervals and the prompts. */
function fillAiBehaviorFields(prefs: Preferences): void {
  (
    document.getElementById("pref-ai-assistant-name") as HTMLInputElement
  ).value = prefs.aiAssistantName;
  (document.getElementById("pref-ai-user-name") as HTMLInputElement).value =
    prefs.aiUserName;
  (
    document.getElementById("pref-ai-suggestions-interval") as HTMLInputElement
  ).value = prefs.aiSuggestionsInterval.toString();
  (
    document.getElementById("pref-ai-context-interval") as HTMLInputElement
  ).value = prefs.aiContextInterval.toString();
  (
    document.getElementById("pref-suggestions-prompt") as HTMLTextAreaElement
  ).value = prefs.suggestionsPrompt;
  (
    document.getElementById("pref-ai-assistant-prompt") as HTMLTextAreaElement
  ).value = prefs.aiAssistantPrompt;
  (
    document.getElementById("pref-entity-extraction-role") as HTMLInputElement
  ).value = prefs.entityExtractionRole;
  (
    document.getElementById("pref-entity-extraction-prompt") as HTMLTextAreaElement
  ).value = prefs.entityExtractionPrompt;
  (
    document.getElementById("pref-tool-calling-prompt") as HTMLTextAreaElement
  ).value = prefs.toolCallingPrompt;
}

/** Editor flags, highlight colour, updates and fonts. */
function fillEditorFields(prefs: Preferences): void {
  (
    document.getElementById("pref-incremental-enabled") as HTMLInputElement
  ).checked = prefs.incrementalEnabled;
  (document.getElementById("pref-incremental-max") as HTMLInputElement).value =
    prefs.incrementalMax.toString();
  (
    document.getElementById("pref-deselect-on-click") as HTMLInputElement
  ).checked = prefs.deselectOnDocumentClick;
  (
    document.getElementById("pref-semantic-search-enabled") as HTMLInputElement
  ).checked = prefs.semanticSearchEnabled;
  (
    document.getElementById("pref-selection-highlight") as HTMLInputElement
  ).value = prefs.selectionHighlightColor || "#ffff00";
  (
    document.getElementById("pref-updates-check-enabled") as HTMLInputElement
  ).checked = prefs.updatesCheckEnabled !== false;
  (document.getElementById("pref-fonts-use-bundled") as HTMLInputElement).checked =
    prefs.fontsUseBundled !== false;
  // The user font list is built when the Fonts tab is opened. Until then the
  // stored family is kept as an option of its own, because the form below
  // saves what the select says: a missing option would reset the writer's font.
  const editorFont = document.getElementById("pref-fonts-editor") as HTMLSelectElement;
  ensureFontOption(editorFont, prefs.fontEditor || "Lora");
  editorFont.value = prefs.fontEditor || "Lora";
  const uiFont = document.getElementById("pref-fonts-ui") as HTMLSelectElement;
  ensureFontOption(uiFont, prefs.fontUi || "Inter");
  uiFont.value = prefs.fontUi || "Inter";
}

/** The agent switches. */
function fillAgentFields(prefs: Preferences): void {
  (
    document.getElementById("pref-agent-planner") as HTMLInputElement
  ).checked = prefs.plannerEnabled !== false;
  (
    document.getElementById("pref-agent-web-search") as HTMLInputElement
  ).checked = prefs.webSearchEnabled !== false;
  (
    document.getElementById("pref-agent-file-system") as HTMLInputElement
  ).checked = prefs.fileSystemEnabled !== false;
  (
    document.getElementById("pref-agent-shell-exec") as HTMLInputElement
  ).checked = prefs.shellExecEnabled === true;
}

export function openPreferencesModal(): void {
  const prefs = getPreferences();

  fillPreferencesForm(prefs);

  updateCustomColorsVisibility();
  updateApiKeyGroupVisibility();
  refreshModelList();

  const modal = document.getElementById("preferences-modal");
  const content = modal?.querySelector(".modal-content") as HTMLElement | null;
  if (content) {
    content.style.position = "";
    content.style.left = "";
    content.style.top = "";
    content.style.transform = "";
  }

  if (modal) modal.classList.remove("hidden");
}

export function closePreferencesModal(): void {
  const modal = document.getElementById("preferences-modal");
  if (modal) modal.classList.add("hidden");
}

function updateCustomColorsVisibility(): void {
  const prefs = getPreferences();
  const customGroup = document.getElementById("custom-colors-group");
  if (customGroup) {
    if (prefs.theme === "custom") {
      customGroup.classList.remove("hidden");
    } else {
      customGroup.classList.add("hidden");
    }
  }
}

/**
 * Fill the language picker once: the intention first, then every language the
 * platform names. The list is not a selection made here - it is ISO 639-1, and
 * the names come from `Intl`, so Chinese, Russian and the rest are present.
 */
function fillValuesLanguages(select: HTMLSelectElement): void {
  if (select.dataset.filled === "true") return;
  const system = document.createElement("option");
  system.value = SYSTEM_LANGUAGE;
  system.textContent = "Follow the system";
  select.appendChild(system);
  const options = document.createDocumentFragment();
  for (const { tag, name } of languageOptions()) {
    const option = document.createElement("option");
    option.value = tag;
    option.textContent = name;
    options.appendChild(option);
  }
  select.appendChild(options);
  select.dataset.filled = "true";
}

function makeModalDraggable(): void {
  const modal = document.getElementById("preferences-modal");
  const header = modal?.querySelector(".modal-header") as HTMLElement | null;
  const content = modal?.querySelector(".modal-content") as HTMLElement | null;
  if (!modal || !header || !content) return;

  let isDragging = false;
  let startX = 0;
  let startY = 0;
  let initialLeft = 0;
  let initialTop = 0;

  header.addEventListener("mousedown", (e) => {
    if ((e.target as HTMLElement).closest(".modal-close")) return;
    isDragging = true;
    startX = e.clientX;
    startY = e.clientY;
    const rect = content.getBoundingClientRect();
    initialLeft = rect.left;
    initialTop = rect.top;
    e.preventDefault();
  });

  document.addEventListener("mousemove", (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    content.style.position = "fixed";
    content.style.left = `${initialLeft + dx}px`;
    content.style.top = `${initialTop + dy}px`;
    content.style.transform = "none";
  });

  document.addEventListener("mouseup", () => {
    isDragging = false;
  });
}

/**
 * The folder list: every file is opened to check it and its size is read, so it
 * costs a few hundred milliseconds on a big folder and is built once, when the
 * Fonts tab is opened. `force` is the Reload button, which exists exactly for
 * when the folder has changed.
 */
let userFontsListLoaded = false;

function loadUserFonts(force = false): void {
  if (userFontsListLoaded && !force) return;
  const listEl = document.getElementById("pref-fonts-user-list");
  const dirEl = document.getElementById("pref-fonts-user-dir");
  if (!listEl || !dirEl) {
    console.warn("[fonts] UI elements missing - tab not in DOM? listEl:", listEl, "dirEl:", dirEl);
    return;
  }
  console.log("[fonts] loadUserFonts called");

  listEl.innerHTML = "<em>Scansione in corso…</em>";

  void (async () => {
    try {
      const dir = await invoke<string>("get_user_fonts_dir");
      dirEl.textContent = dir;
      const fonts = await invoke<
        { path: string; filename: string; family_guess: string; size_bytes: number }[]
      >("list_user_fonts");
      userFontsListLoaded = true;

      if (fonts.length === 0) {
        listEl.innerHTML =
          "<em>Nessun font trovato. Trascina file .ttf / .otf / .woff / .woff2 nella cartella e clicca 'Reload'.</em>";
        return;
      }

      listEl.innerHTML = "";
      for (const f of fonts) {
        const entry = document.createElement("div");
        entry.className = "font-entry";
        const left = document.createElement("span");
        left.textContent = `${f.family_guess} (${(f.size_bytes / 1024).toFixed(1)} KB)`;
        const right = document.createElement("span");
        right.className = "font-source";
        right.textContent = "user folder";
        entry.appendChild(left);
        entry.appendChild(right);
        listEl.appendChild(entry);
      }
    } catch (e) {
      listEl.innerHTML = `<em>Errore: ${String(e)}</em>`;
    }
  })();
}

function switchPreferencesTab(tabName: string): void {
  console.log(`[prefs] switchPreferencesTab('${tabName}')`);
  document.querySelectorAll(".pref-tab").forEach((tab) => {
    tab.classList.toggle("active", (tab as HTMLElement).dataset.tab === tabName);
  });
  document.querySelectorAll(".pref-tab-content").forEach((content) => {
    content.classList.toggle("active", (content as HTMLElement).dataset.tab === tabName);
  });
  if (tabName === "fonts") {
    prepareFontsTab();
  }
}

/** Builds the Fonts tab when it is opened: the folder list and the two font selects. */
function prepareFontsTab(): void {
  // Diagnostic: log if the Fonts tab was requested but the content element is missing
  const el = document.querySelector('.pref-tab-content[data-tab="fonts"]');
  console.log("[prefs] Fonts content element:", el);
  if (!el) {
    console.error("[prefs] Fonts tab is in the tab bar but the content is missing from the DOM");
  }

  // This is the tab that looks at the folder: the folder list (which opens
  // every file) and the two font selects are built now, not at startup.
  const prefs = getPreferences();
  const editorFont = document.getElementById("pref-fonts-editor") as HTMLSelectElement;
  fillUserFontOptions(editorFont);
  editorFont.value = prefs.fontEditor || "Lora";
  const uiFont = document.getElementById("pref-fonts-ui") as HTMLSelectElement;
  fillUserFontOptions(uiFont);
  uiFont.value = prefs.fontUi || "Inter";
  loadUserFonts();
}

function resetPrompt(promptType: string, deps: PreferencesModalDeps): void {
  const defaults: Record<string, string> = {
    suggestions: defaultSuggestionsPrompt,
    assistant: defaultAIAssistantPrompt,
    extraction: defaultEntityExtractionPrompt,
    toolcalling: defaultToolCallingPrompt,
  };
  const fieldMap: Record<string, string> = {
    suggestions: "pref-suggestions-prompt",
    assistant: "pref-ai-assistant-prompt",
    extraction: "pref-entity-extraction-prompt",
    toolcalling: "pref-tool-calling-prompt",
  };
  const textArea = document.getElementById(fieldMap[promptType]) as HTMLTextAreaElement | null;
  if (textArea && defaults[promptType]) {
    textArea.value = defaults[promptType];
    savePreferencesFromModal(deps);
  }
}

const fieldEl = (id: string) => document.getElementById(id);
const fieldSelect = (id: string) => (fieldEl(id) as HTMLSelectElement)?.value || "";
const fieldInput = (id: string) => (fieldEl(id) as HTMLInputElement)?.value || "";
const fieldChecked = (id: string) => (fieldEl(id) as HTMLInputElement)?.checked ?? false;
const fieldTextArea = (id: string) => (fieldEl(id) as HTMLTextAreaElement)?.value || "";

/** Reads the form into a Preferences object; the theme's own fields come from `storedTheme`. */
function readPreferencesForm(storedTheme: Preferences): Preferences {
  return {
    theme: fieldSelect("pref-theme") as ThemeMode,
    toolbarDisplayMode: (fieldSelect("pref-toolbar-display") as Preferences["toolbarDisplayMode"]) || "icons",
    customBg: fieldInput("pref-custom-bg"),
    customToolbar: fieldInput("pref-custom-toolbar"),
    customPaper: fieldInput("pref-custom-paper"),
    customPanel: fieldInput("pref-custom-panel"),
    customRail: storedTheme.customRail,
    customBgImage: storedTheme.customBgImage,
    customBgImageOpacity: storedTheme.customBgImageOpacity,
    customPanelImage: storedTheme.customPanelImage,
    customPanelImageOpacity: storedTheme.customPanelImageOpacity,
    customBgImageFit: storedTheme.customBgImageFit,
    customPanelImageFit: storedTheme.customPanelImageFit,
    customBgImageSize: storedTheme.customBgImageSize,
    customPanelImageSize: storedTheme.customPanelImageSize,
    customZoneLooks: storedTheme.customZoneLooks,
    customTextEditor: fieldInput("pref-custom-text-editor"),
    customAccent: fieldInput("pref-custom-accent"),
    incrementalEnabled: fieldChecked("pref-incremental-enabled"),
    incrementalMax: parseInt(fieldInput("pref-incremental-max"), 10) || 10,
    aiProvider: fieldSelect("pref-ai-provider") as Preferences["aiProvider"] || "ollama",
    aiOllamaMode: (fieldSelect("pref-ai-ollama-mode") as Preferences["aiOllamaMode"]) || "local",
    aiModel: fieldInput("pref-ai-model"),
    aiApiKey: fieldInput("pref-ai-api-key"),
    aiBaseUrl: fieldInput("pref-ai-base-url"),
    aiManualProfiles: getManualProfiles(),
    aiManualActive: getActiveManualName(),
    aiSuggestionsInterval: parseInt(fieldInput("pref-ai-suggestions-interval"), 10) || 30,
    aiContextInterval: parseInt(fieldInput("pref-ai-context-interval"), 10) || 30,
    aiInterfaceLanguage: fieldSelect("pref-ai-interface-language") || "English",
    aiWritingLanguage: fieldSelect("pref-ai-writing-language") || "English",
    valuesLanguage: fieldSelect("pref-values-language") || SYSTEM_LANGUAGE,
    aiAssistantName: fieldInput("pref-ai-assistant-name"),
    aiUserName: fieldInput("pref-ai-user-name"),
    suggestionsPrompt: fieldTextArea("pref-suggestions-prompt"),
    aiAssistantPrompt: fieldTextArea("pref-ai-assistant-prompt"),
    entityExtractionRole: fieldInput("pref-entity-extraction-role"),
    entityExtractionPrompt: fieldTextArea("pref-entity-extraction-prompt"),
    toolCallingPrompt: fieldTextArea("pref-tool-calling-prompt"),
    deselectOnDocumentClick: fieldChecked("pref-deselect-on-click"),
    semanticSearchEnabled: fieldChecked("pref-semantic-search-enabled"),
    selectionHighlightColor: fieldInput("pref-selection-highlight") || "#ffff00",
    updatesCheckEnabled: fieldChecked("pref-updates-check-enabled"),
    fontsUseBundled: fieldChecked("pref-fonts-use-bundled"),
    fontEditor: fieldSelect("pref-fonts-editor") || "Lora",
    fontUi: fieldSelect("pref-fonts-ui") || "Inter",
    plannerEnabled: fieldChecked("pref-agent-planner"),
    webSearchEnabled: fieldChecked("pref-agent-web-search"),
    fileSystemEnabled: fieldChecked("pref-agent-file-system"),
    shellExecEnabled: fieldChecked("pref-agent-shell-exec"),
  };
}

/** The contrast notice: it says what would be hard to read, and changes nothing. */
function applyContrastNotice(prefs: Preferences): void {
  const note = document.getElementById("custom-contrast-note");
  if (note) {
    const warning = contrastWarning(themeInputOf(prefs));
    note.textContent = warning ?? "";
    note.classList.toggle("hidden", !warning);
  }
}

/**
 * Manual provider: the form holds the fields of the profile in use, so the
 * save folds them back into the stored profile list. When another provider
 * is selected the list is preserved untouched.
 */
function foldManualProfileDraft(prefs: Preferences): void {
  if (prefs.aiProvider === MANUAL_PROVIDER) {
    const folded = foldDraftIntoProfiles({
      name: fieldInput("pref-ai-manual-name"),
      apiType: (fieldSelect("pref-ai-manual-type") as "openai" | "anthropic") || "openai",
      baseUrl: prefs.aiBaseUrl,
      model: prefs.aiModel,
      contextSize: parseInt(fieldInput("pref-ai-manual-ctx"), 10) || 0,
    });
    prefs.aiManualProfiles = folded.profiles;
    prefs.aiManualActive = folded.activeName;
  }
}

export function savePreferencesFromModal(deps: PreferencesModalDeps): void {
  // The rail colour, the images and the per-zone looks are not fields of this
  // form: they belong to the theme's own window and travel from the stored
  // preferences untouched.
  const prefs = readPreferencesForm(getPreferences());

  applyContrastNotice(prefs);
  foldManualProfileDraft(prefs);

  void savePreferences(prefs, deps);
  deps.updateThemeIcon(prefs.theme);
  updateCustomColorsVisibility();
  updateApiKeyGroupVisibility();

  window.dispatchEvent(new CustomEvent("aurawrite:preferences-changed"));
}

/** The click handler of "Reset all data": confirm, stop the server, delete the secrets, clear the data. */
async function handleResetAllData(): Promise<void> {
  const confirmed = await showConfirmDialog(
    "Delete all data",
    "This will permanently delete ALL user data:\n\n" +
      "- All downloaded models and llama.cpp\n" +
      "- The project database (all projects, documents, entities)\n" +
      "- All preferences and AI settings\n" +
      "- The AI setup wizard state\n\n" +
      "The app will need to restart. Are you sure?",
    "Delete everything",
  );
  if (!confirmed) return;
  const btn = document.getElementById("pref-reset-all-data") as HTMLButtonElement | null;
  const resultEl = document.getElementById("pref-reset-all-data-result");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Clearing...";
  }
  try {
    await invoke("llamacpp_stop_server").catch(() => {});
    const apiProviders = ["openai", "anthropic", "deepseek", "openrouter", "ollama", "ollama-cloud", "lmstudio", "minimax", "zai"];
    for (const p of apiProviders) {
      await invoke("secrets_delete", { key: `ai-api-key:${p}` }).catch(() => {});
    }
    // Manual profiles keep their keys under `manual:<name>`.
    for (const profile of getManualProfiles()) {
      await invoke("secrets_delete", { key: `ai-api-key:${manualSecretName(profile.name)}` }).catch(() => {});
    }
    await invoke("secrets_delete", { key: "ai-api-key" }).catch(() => {});
    await preloadApiKey();
    localStorage.clear();
    const msg = await invoke("resources_clear_all_user_data");
    if (resultEl) resultEl.textContent = String(msg);
    if (btn) btn.textContent = "Done — restart app";
  } catch (e) {
    if (resultEl) resultEl.textContent = "Error: " + (e instanceof Error ? e.message : String(e));
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Reset all data";
    }
  }
}

/** Fonts tab: open the folder in the file manager, reload the folder list and the app fonts. */
function wireFontsTab(): void {
  // Fonts tab: open in explorer / reload list (v0.4.0+)
  const fontsOpenDir = document.getElementById("pref-fonts-open-dir");
  fontsOpenDir?.addEventListener("click", async () => {
    try {
      const dir = await invoke<string>("get_user_fonts_dir");
      await openLocalPath(dir);
    } catch (e) {
      showErrorToast(`Could not open folder: ${String(e)}`, 5000);
    }
  });
  const fontsReload = document.getElementById("pref-fonts-reload");
  fontsReload?.addEventListener("click", () => {
    loadUserFonts(true);
    reloadUserFonts();
  });
}

/** Maintenance tab: clean the orphan links of the database. */
function wireMaintenanceTab(): void {
  // Maintenance tab: clean orphan links (v0.4.2+)
  const btnCleanLinks = document.getElementById("pref-maintenance-clean-links");
  btnCleanLinks?.addEventListener("click", async () => {
    btnCleanLinks.setAttribute("disabled", "true");
    try {
      const removed = await invoke<number>("db_cleanup_orphan_links");
      if (removed > 0) {
        showErrorToast(`Cleaned ${removed} orphan link(s).`, 5000);
      } else {
        showErrorToast("No orphan links found. Database is clean.", 5000);
      }
    } catch (e) {
      showErrorToast(`Cleanup failed: ${String(e)}`, 5000);
    } finally {
      btnCleanLinks.removeAttribute("disabled");
    }
  });
}

/** Every field of the form saves on change and on input. */
function wirePreferenceFieldSaves(deps: PreferencesModalDeps): void {
  document
    .querySelectorAll(
      "#pref-theme, #pref-toolbar-display, #pref-custom-bg, #pref-custom-toolbar, #pref-custom-paper, #pref-custom-panel, #pref-custom-text-editor, #pref-custom-accent, #pref-incremental-enabled, #pref-incremental-max, #pref-ai-model, #pref-ai-api-key, #pref-ai-base-url, #pref-ai-manual-type, #pref-ai-manual-ctx, #pref-ai-suggestions-interval, #pref-ai-context-interval, #pref-ai-interface-language, #pref-ai-interface-language-mirror, #pref-ai-writing-language, #pref-ai-writing-language-mirror, #pref-values-language, #pref-ai-assistant-name, #pref-ai-user-name, #pref-suggestions-prompt, #pref-ai-assistant-prompt, #pref-entity-extraction-role, #pref-entity-extraction-prompt, #pref-tool-calling-prompt, #pref-deselect-on-click, #pref-semantic-search-enabled, #pref-selection-highlight, #pref-updates-check-enabled, #pref-fonts-use-bundled, #pref-fonts-editor, #pref-fonts-ui, #pref-agent-planner, #pref-agent-web-search, #pref-agent-file-system, #pref-agent-shell-exec",
    )
    .forEach((el) => {
      el.addEventListener("change", () => savePreferencesFromModal(deps));
      el.addEventListener("input", () => savePreferencesFromModal(deps));
    });
}

/**
 * Wire the preferences modal: open/close buttons, drag, tab switching,
 * prompt reset buttons, generic change/input save, fonts tab, maintenance
 * tab and reset-all-data. Called once during app bootstrap, in the same
 * position the listeners were originally attached in main.ts.
 */
export function setupPreferencesModal(deps: PreferencesModalDeps): void {
  const btnPreferences = document.getElementById("btn-preferences");
  btnPreferences?.addEventListener("click", openPreferencesModal);

  setupCustomThemeControls(deps);

  const preferencesClose = document.getElementById("preferences-close");
  preferencesClose?.addEventListener("click", closePreferencesModal);

  const modalOverlay = document.querySelector(".modal-overlay");
  modalOverlay?.addEventListener("click", closePreferencesModal);

  wireFontsTab();

  wireMaintenanceTab();

  makeModalDraggable();

  document.querySelectorAll(".pref-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const tabName = (tab as HTMLElement).dataset.tab;
      if (tabName) switchPreferencesTab(tabName);
      if (tabName === "agent") loadPermissionsList();
    });
  });

  // AI Behavior sends the writer here for the language, without taking its two
  // choices away: they stay its own and keep working as they always did.
  document.querySelectorAll("[data-open-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = (button as HTMLElement).dataset.openTab;
      if (tab) switchPreferencesTab(tab);
    });
  });

  document.querySelectorAll(".btn-reset-prompt").forEach((btn) => {
    btn.addEventListener("click", () => {
      const promptType = (btn as HTMLElement).dataset.default;
      if (promptType) resetPrompt(promptType, deps);
    });
  });

  document.getElementById("pref-theme")?.addEventListener("change", () => {
    updateCustomColorsVisibility();
  });

  // The language of the values. Changing it is a real change: the document's
  // numbers are rewritten in the new language and the preferences are saved.
  // It does NOT touch the AI's Interface and Writing Language: those are three
  // separate choices, all in this tab, and none of them follows another. This
  // listener runs before the generic save below.
  const valuesLanguageSelect = document.getElementById("pref-values-language") as HTMLSelectElement | null;
  valuesLanguageSelect?.addEventListener("change", () => {
    const resolved = resolveLanguage(valuesLanguageSelect.value);
    setValuesLanguage(resolved);
    window.dispatchEvent(new CustomEvent("aurawrite:values-language-changed"));
  });

  document.getElementById("pref-reset-all-data")?.addEventListener("click", handleResetAllData);

  // The AI's two choices are shown twice: in Language settings and in AI
  // Behavior. The two views are one datum, so whichever is changed, the other
  // shows it; the save below reads the Language settings copy.
  for (const [canonicalId, mirrorId] of [
    ["pref-ai-interface-language", "pref-ai-interface-language-mirror"],
    ["pref-ai-writing-language", "pref-ai-writing-language-mirror"],
  ] as const) {
    const canonical = document.getElementById(canonicalId) as HTMLSelectElement | null;
    const mirror = document.getElementById(mirrorId) as HTMLSelectElement | null;
    if (!canonical || !mirror) continue;
    canonical.addEventListener("change", () => {
      mirror.value = canonical.value;
    });
    mirror.addEventListener("change", () => {
      canonical.value = mirror.value;
    });
  }

  wirePreferenceFieldSaves(deps);
}
