import { createEditor, syncDocumentPaginationState } from "./editor/editor";
import { applyDocumentJson, clearEditorDocument } from "./editor/document-loader";
import { installTestHooks } from "./editor/test-hooks";
import { startChannelSurface } from "./ai-panel/channel";
import { setupToolbar, setDocumentHome } from "./editor/toolbar";
import { initUserFonts } from "./editor/fonts-ui";
import { setupAIPanel, resetChatChunks } from "./ai-panel/chat";
import { setupMCPPanel } from "./ai-panel/mcp-panel";
import { setContextFooterModel, updateContextFooter } from "./ai-panel/context-footer";
import { initOcrToolbar } from "./ocr/ocr-toolbar";
import { setupOcrPreferencesTab } from "./ocr/ocr-preferences";
import { loadAIFromPreferences, preloadApiKey } from "./ai-panel/ai-manager";
import { setupSuggestionsPanel } from "./ai-panel/suggestions-panel";
import { initProjectPanel } from "./editor/project-panel";
import { initKeyboardHelp } from "./editor/keyboard-help";
import { initEbookPanel } from "./ebook/panel";
import { initErrorBoundaries } from "./error-boundary";
import { applyCloseIcon } from "./ui/close-icon";
import { setPressed } from "./ui/pressed";
import { setupCommandTooltips } from "./ui/tooltip";
import { checkForUpdatesOnStartup, checkLlamaCppUpdateOnStartup } from "./updates";
import { invoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { updateDownloadProgress } from "./download-toast";
import { shouldShowWizard, showAIWizard, setAIWizardDismissedCallback } from "./setup/ai-wizard";
import {
  setupEmbeddingsTab,
  maybeShowEmbeddingsOnboarding,
  setupLocalModelsTab,
  setupLlamacppParamsTab,
  EMBED_ONBOARDING_KEY,
} from "./preferences/resources-tab";
import { shouldShowOcrAiWizard, showOcrAiWizard } from "./ocr/ocr-ai-wizard";
import { hexToRgba } from "./utils/format";
import { setupAIProviderTab } from "./preferences/ai-provider-tab";
import {
  type Preferences,
  type ThemeMode,
  getPreferences,
  persistPreferences,
} from "./preferences/store";
import { setupPreferencesModal, savePreferencesFromModal } from "./preferences/modal";
import { colorSchemeOf, CUSTOM_THEME_VARS, derivedThemeVars, themeInputOf } from "./preferences/custom-theme";
import { applyZoneColours, applyZoneImages, clearZoneLooks } from "./preferences/custom-theme-zones";
import { updateSecretsStatus, setupAgentAndDataTabs } from "./preferences/agent-tab";
import { setLoading } from "./loading-state";
import { setupResizablePanels } from "./editor/resizable-panels";
import { openFindBar, setupFindReplaceUI } from "./editor/find-replace-ui";
import { setupAppShortcuts } from "./editor/app-shortcuts";
import { applyEditorZoom, scheduleEditorZoomSync, setEditorZoomParts, ZOOM_SYNCED_EVENT } from "./editor/editor-zoom";
import { reformatTables } from "./editor/table-formulas-plugin";
import { resolveLanguage, setValuesLanguage } from "./i18n/regional";
import {
  documentLanguageOverride,
  installDocumentLanguage,
  setupDocumentLanguage,
  withDocumentLanguage,
} from "./editor/document-language";
import type { Node as PMNode } from "prosemirror-model";
import "./styles/index.css";

const THEME_KEY = "aurawrite-theme";
const ZOOM_KEY = "aurawrite-zoom";


let currentZoom = 100;


async function savePreferences(prefs: Preferences): Promise<void> {
  await persistPreferences(prefs);
  applyPreferences(prefs);
}

function applyThemePreferences(prefs: Preferences): void {
  const root = document.documentElement;
  root.removeAttribute("data-theme");
  for (const name of CUSTOM_THEME_VARS) root.style.removeProperty(name);
  root.style.removeProperty("color-scheme");
  if (prefs.theme === "custom") applyZoneColours(prefs);
  else clearZoneLooks();

  if (prefs.theme === "light") {
    root.style.removeProperty("--custom-bg");
    root.style.removeProperty("--custom-toolbar");
    root.style.removeProperty("--custom-paper");
    root.style.removeProperty("--custom-panel");
    root.style.removeProperty("--custom-rail");
    root.style.removeProperty("--custom-text-editor");
  } else if (prefs.theme === "dark") {
    root.setAttribute("data-theme", "dark");
    root.style.removeProperty("--custom-bg");
    root.style.removeProperty("--custom-toolbar");
    root.style.removeProperty("--custom-paper");
    root.style.removeProperty("--custom-panel");
    root.style.removeProperty("--custom-rail");
    root.style.removeProperty("--custom-text-editor");
  } else if (prefs.theme === "custom") {
    root.setAttribute("data-theme", "custom");
    // The six choices travel as `--custom-*`, which the stylesheet maps onto the
    // zones; the rest of the palette is implied by `derivedThemeVars`.
    root.style.setProperty("--custom-bg", prefs.customBg);
    root.style.setProperty("--custom-toolbar", prefs.customToolbar);
    root.style.setProperty("--custom-paper", prefs.customPaper);
    root.style.setProperty("--custom-panel", prefs.customPanel);
    if (prefs.customRail.trim()) root.style.setProperty("--custom-rail", prefs.customRail);
    else root.style.removeProperty("--custom-rail");
    root.style.setProperty("--custom-text-editor", prefs.customTextEditor);
    const input = themeInputOf(prefs);
    for (const [name, value] of Object.entries(derivedThemeVars(input))) {
      root.style.setProperty(name, value);
    }
    root.style.colorScheme = colorSchemeOf(input);
    // The images are assets and have to be resolved: the colour part of the
    // theme is already on, the backgrounds arrive a moment later.
    void applyZoneImages(prefs).catch((error) => {
      console.error("[custom theme] background images failed:", error);
    });
  }

  localStorage.setItem(THEME_KEY, prefs.theme);
}

function applyFontPreferences(prefs: Preferences): void {
  const root = document.documentElement;
  // Apply font preferences (v0.4.0+)
  if (prefs.fontsUseBundled) {
    // Use bundled Lora/Inter; CSS fallbacks still resolve to system
    root.style.setProperty(
      "--font-editor",
      `"${prefs.fontEditor || "Lora"}", Georgia, "Times New Roman", serif`
    );
    root.style.setProperty(
      "--font-family",
      `"${prefs.fontUi || "Inter"}", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
    );
  } else {
    // Skip bundled, go straight to system stack
    root.style.setProperty("--font-editor", `Georgia, "Times New Roman", serif`);
    root.style.setProperty(
      "--font-family",
      `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
    );
  }
}

function applyPreferences(prefs: Preferences): void {
  const root = document.documentElement;
  applyThemePreferences(prefs);

  // How the toolbar's buttons show themselves (icon, icon and text, text):
  // one attribute on the root, the stylesheet does the rest. The words change
  // the width of every group, so the overflow rescue re-measures the bar: no
  // window was resized, nothing else would wake it up.
  const nextToolbarMode = prefs.toolbarDisplayMode || "icons";
  const toolbarModeChanged = root.dataset.toolbarMode !== nextToolbarMode;
  root.dataset.toolbarMode = nextToolbarMode;
  if (toolbarModeChanged) {
    window.dispatchEvent(new Event("resize"));
  }

  // Apply selection highlight color (works in all themes)
  const hlColor = prefs.selectionHighlightColor || "#ffff00";
  root.style.setProperty("--selection-highlight", hexToRgba(hlColor, 0.4));
  root.style.setProperty("--selection-highlight-flash", hexToRgba(hlColor, 0.6));

  applyFontPreferences(prefs);

  // R-b: the editor's rendered font changed - let the pagination plugin
  // re-probe the live metrics and redraw page breaks immediately.
  window.dispatchEvent(new Event("aurawrite:editor-metrics-changed"));
}

function initTheme(): void {
  const prefs = getPreferences();
  applyPreferences(prefs);
  updateThemeIcon(prefs.theme);
}

function toggleTheme(): void {
  const prefs = getPreferences();
  const themes: ThemeMode[] = ["light", "dark", "custom"];
  const currentIndex = themes.indexOf(prefs.theme);
  const newTheme = themes[(currentIndex + 1) % themes.length];

  prefs.theme = newTheme;
  savePreferences(prefs);
  updateThemeIcon(newTheme);
}

/**
 * I tre temi della riga dell'identità (guscio scelto): tre parole, non un interruttore che
 * gira. Scrivono la stessa preferenza dell'ingranaggio e del pulsante in barra, e mostrano
 * accesa quella vera — una fonte sola per il tema.
 */
function setupThemeChoices(): void {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-theme-choice]"));
  if (!buttons.length) return;

  const paint = (theme: ThemeMode): void => {
    for (const button of buttons) {
      setPressed(button, button.dataset.themeChoice === theme);
    }
    updateThemeIcon(theme);
  };

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const prefs = getPreferences();
      const choice = button.dataset.themeChoice as ThemeMode | undefined;
      if (!choice || prefs.theme === choice) return;
      prefs.theme = choice;
      void savePreferences(prefs);
      paint(choice);
    });
  }

  paint(getPreferences().theme);
}

function updateThemeIcon(theme: ThemeMode): void {
  const btn = document.getElementById("btn-theme");
  if (btn) {
    if (theme === "light") {
      btn.textContent = "☀️";
    } else if (theme === "dark") {
      btn.textContent = "🌙";
    } else {
      btn.textContent = "🎨";
    }
  }
}

function initZoom(): void {
  const savedZoom = localStorage.getItem(ZOOM_KEY);
  if (savedZoom) {
    currentZoom = parseInt(savedZoom, 10);
  }
  applyZoom();
}

function applyZoom(): void {
  applyEditorZoom(currentZoom);
  const zoomLevelEl = document.getElementById("zoom-level");
  if (zoomLevelEl) {
    zoomLevelEl.textContent = `${currentZoom}%`;
  }
  const slider = document.getElementById("zoom-slider") as HTMLInputElement | null;
  if (slider) slider.value = String(currentZoom);
}

function setZoomValue(value: number): void {
  currentZoom = Math.max(50, Math.min(200, value));
  localStorage.setItem(ZOOM_KEY, String(currentZoom));
  applyZoom();
}

function setZoom(delta: number): void {
  setZoomValue(currentZoom + delta);
}

/**
 * «Follow cursor» (footer del guscio scelto): compare solo quando il foglio sborda in
 * orizzontale — cioè quando i pannelli stringono la colonna — e, acceso, tiene il cursore
 * dentro la parte visibile. Spento, lo scorrimento resta dove l'ha messo il lettore.
 */
let followCursor = true;
let followPending = false;

function updateFollowCursorVisibility(): void {
  const host = document.getElementById("editor");
  const button = document.getElementById("btn-follow-cursor");
  if (!host || !button) return;
  button.hidden = host.scrollWidth <= host.clientWidth + 1;
}

function keepCursorInView(): void {
  if (!followCursor) return;
  const host = document.getElementById("editor");
  const selection = window.getSelection();
  if (!host || !selection || selection.rangeCount === 0) return;
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return;
  const hostRect = host.getBoundingClientRect();
  if (rect.left < hostRect.left) {
    host.scrollLeft += rect.left - hostRect.left - 24;
  } else if (rect.right > hostRect.right) {
    host.scrollLeft += rect.right - hostRect.right + 24;
  }
}

function setupFollowCursor(): void {
  const button = document.getElementById("btn-follow-cursor") as HTMLButtonElement | null;
  if (button) {
    followCursor = button.getAttribute("aria-pressed") !== "false";
    button.addEventListener("click", () => {
      followCursor = !followCursor;
      setPressed(button, followCursor);
      keepCursorInView();
    });
  }

  document.addEventListener("selectionchange", () => {
    if (followPending) return;
    followPending = true;
    requestAnimationFrame(() => {
      followPending = false;
      keepCursorInView();
      updateFollowCursorVisibility();
    });
  });

  window.addEventListener("resize", () => updateFollowCursorVisibility());
  // The panels resize the column without touching the window: the zoom sync
  // that follows is the moment the scroll area has its new size, and the
  // button (which exists only when the sheet overflows) is re-judged then.
  window.addEventListener(ZOOM_SYNCED_EVENT, () => updateFollowCursorVisibility());
  updateFollowCursorVisibility();
}

let downloadListenerInstalled = false;
function downloadProgressOf(payload: any) {
  const p = payload as any;
  if (!p || typeof p.id !== "string") return null;
  return {
    id: p.id,
    name: p.name ?? p.id,
    phase: p.phase ?? "downloading",
    bytes: typeof p.bytes === "number" ? p.bytes : 0,
    total: typeof p.total === "number" ? p.total : 0,
    speed_bps: typeof p.speed_bps === "number" ? p.speed_bps : 0,
    eta_seconds: typeof p.eta_seconds === "number" ? p.eta_seconds : Infinity,
    error: p.error,
  };
}

function setupDownloadProgressListener(): void {
  if (downloadListenerInstalled) return;
  downloadListenerInstalled = true;
  tauriListen<any>("download-progress", (event) => {
    const update = downloadProgressOf(event.payload);
    if (update) updateDownloadProgress(update);
  }).catch((e) => console.warn("[download-toast] listen failed:", e));
}

function isPrintPreviewBoot(): boolean {
  return (
    new URLSearchParams(window.location.search).get("view") === "print-preview"
    || (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } })
      .__TAURI_INTERNALS__?.metadata?.currentWindow?.label === "print-preview"
  );
}

document.addEventListener("DOMContentLoaded", async () => {
  // F1.5: the print-preview sibling window must NEVER boot the editor.
  // It recognizes itself by URL flag (first load) or by its window label
  // (after the print panel reloads the webview), so it always comes back
  // as a preview and the open document in the real window is never touched.
  if (isPrintPreviewBoot()) {
    const { startPrintPreviewWindow } = await import("./print-preview-mode");
    await startPrintPreviewWindow();
    return;
  }

  initErrorBoundaries();
  // Un solo segno di chiudere in tutto il programma, anche dove la finestra la crea il codice.
  applyCloseIcon(document);
  // Il suggerimento dei comandi: tempo fisso, una forma sola, tutta la shell.
  setupCommandTooltips();
  initTheme();
  setupThemeChoices();
  initZoom();

  await preloadApiKey();
  invoke("workspace_init").catch(() => {});
  const prefs = getPreferences();
  applyPreferences(prefs);
  // The language the values are written in: resolved now, before the editor is
  // built, so the first cell that is formatted already uses it.
  setValuesLanguage(resolveLanguage(prefs.valuesLanguage));

  // User fonts: read the folder's names (it opens no file) and declare the
  // faces the stored preferences already use, before the editor is built. The
  // full list is built by the font selectors when someone opens them.
  await initUserFonts({
    editor: prefs.fontEditor,
    ui: prefs.fontUi,
    useBundled: prefs.fontsUseBundled !== false,
  });

  const editorElement = document.getElementById("editor");
  if (!editorElement) {
    console.error("Editor element not found");
    return;
  }

  // Pure visual zoom: a sizer reserves the scaled area for the scroll
  // container; the mount carries the transform and holds the page. Layout
  // units stay the page's own, so the zoom can never reflow the text.
  const zoomSizer = document.createElement("div");
  zoomSizer.className = "editor-zoom-sizer";
  const zoomMount = document.createElement("div");
  zoomMount.className = "editor-zoom-mount";
  zoomSizer.appendChild(zoomMount);
  editorElement.appendChild(zoomSizer);
  setEditorZoomParts({ host: editorElement, sizer: zoomSizer, mount: zoomMount });
  applyZoom();

  const editorView = createEditor(zoomMount);
  syncDocumentPaginationState(editorView);
  // The verification tool's doors (wiki: concepts/verification-tools). Nothing
  // here is visible or reachable without the engine's debug port, which a
  // normal launch never opens.
  installTestHooks(editorView);
  // The door for an agent outside the app (wiki: concepts/comandi-mancanti.md).
  // It starts only when the person opens the channel from Preferences; until then
  // there is nothing listening and the badge stays hidden.
  startChannelSurface(() => editorView);

  new ResizeObserver(() => scheduleEditorZoomSync()).observe(zoomMount);
  // A sheet has a width of its own: a page format or the switch between paged
  // and continuous view changes it while the mount keeps its height, so the
  // zoom has to be told to re-reserve the area (it reads the page's width).
  new ResizeObserver(() => scheduleEditorZoomSync()).observe(editorView.dom);
  // The column itself is not the window: opening and closing the side panels
  // shrinks and widens it, and the sheet must be re-centred in what is left of
  // it (the panels take the background first; the sheet stays behind them, and
  // only a column narrower than the sheet makes it overflow). A window resize
  // was the only thing that re-ran the sync, so a panel left the sheet where
  // the panel was now standing.
  new ResizeObserver(() => scheduleEditorZoomSync()).observe(editorElement);
  window.addEventListener("aurawrite:page-format-changed", () => scheduleEditorZoomSync());
  window.addEventListener("aurawrite:cassie-paged-changed", () => scheduleEditorZoomSync());
  window.addEventListener("resize", () => scheduleEditorZoomSync());
  // The language of the values changed: every formatted cell is rewritten in
  // the new language (a real edit, so it can be undone and is saved).
  window.addEventListener("aurawrite:values-language-changed", () => {
    // A document that declares its own language is above the preference: the
    // preference changes only the documents that follow it.
    if (documentLanguageOverride()) return;
    reformatTables(editorView);
  });
  // The language of the document changed from the footer: every formatted cell
  // is written again; the save flag and the auto-save are the toolbar's business.
  window.addEventListener("aurawrite:document-language-changed", () => {
    reformatTables(editorView);
  });
  setupDocumentLanguage();

  // Loading flag (typed module, still mirrored on window for DevTools)
  setLoading(false);

  // Listen for clear editor events
  window.addEventListener("aurawrite:clear-editor", () => {
    setLoading(true);
    installDocumentLanguage(null);
    clearEditorDocument(editorView);
    setDocumentHome("none");
    console.log("Editor cleared");
    setTimeout(() => setLoading(false), 50);
  });

  // Resizable side panels (AI chat, projects)
  setupResizablePanels();

  // Listen for download progress events from the Rust backend
  setupDownloadProgressListener();

  // Embeddings tab + first-launch onboarding dialog
  setupEmbeddingsTab();
  maybeShowEmbeddingsOnboarding();

  // Local models tab + llama.cpp params tab
  setupLocalModelsTab();
  setupLlamacppParamsTab();

  // OCR preferences tab
  setupOcrPreferencesTab();

  // AI wizard first launch — only show after embeddings wizard is done
  if (shouldShowWizard() && localStorage.getItem(EMBED_ONBOARDING_KEY)) {
    showAIWizard();
  }

  // OCR AI wizard — show after AI wizard is dismissed (same session or next launch)
  if (shouldShowOcrAiWizard()) {
    if (!shouldShowWizard()) {
      // AI wizard already dismissed — show OCR AI wizard now
      showOcrAiWizard();
    } else {
      // AI wizard still pending: when it is dismissed (X, skip, overlay or
      // done), show the OCR AI wizard after a short delay. Explicit callback
      // (replaces the MutationObserver on the modal class, refactoring step 1.7).
      setAIWizardDismissedCallback(() => {
        if (shouldShowOcrAiWizard()) {
          setTimeout(() => showOcrAiWizard(), 500);
        }
      });
    }
  }

  // Initialize project panel
  initProjectPanel({
    onDocumentSelect: (doc) => {
      console.log("Document selected:", doc.title);
      void import("./editor/codemirror-editor").then((m) => m.closeCodeMirror());
      resetChatChunks();
      setLoading(true);
      try {
        if (doc.content_json && doc.content_json.trim() !== "") {
          applyDocumentJson(editorView, doc.content_json);
          console.log("Loaded document content");
        } else {
          // Document is empty — clear the editor
          installDocumentLanguage(null);
          clearEditorDocument(editorView);
          console.log("Loaded empty document");
        }
      } catch (e) {
        console.error("Failed to parse document content:", e);
        console.error("Raw content_json (first 500 chars):", doc.content_json?.slice(0, 500));
        console.error("Document id:", doc.id, "title:", doc.title);
        // Fallback: clear editor on parse error
        clearEditorDocument(editorView);
      }
      // A project document lives in the database: it has a saved copy, and the
      // title bar must not call it "not saved yet".
      setDocumentHome("project");
      setTimeout(() => setLoading(false), 50);
    },    onProjectChange: (project) => {
      console.log("Project changed:", project?.name || "none");
    },
    getEditorContent: () => {
      return JSON.stringify(
        withDocumentLanguage(editorView.state.doc.toJSON() as Record<string, unknown>),
      );
    },
  });

  setupAIPanel(editorView);
  setupMCPPanel();
  setupSuggestionsPanel(editorView);
  setupToolbar(editorView);
  initOcrToolbar(() => editorView);
  initEbookPanel();

  const initialPrefs = loadAIFromPreferences();
  setContextFooterModel(initialPrefs.aiProvider, initialPrefs.aiModel);
  updateContextFooter();
  window.addEventListener("aurawrite:preferences-changed", () => {
    const prefs = loadAIFromPreferences();
    setContextFooterModel(prefs.aiProvider, prefs.aiModel);
    updateContextFooter();
  });

  initKeyboardHelp();

  setupFindReplaceUI(editorView);

  const btnTheme = document.getElementById("btn-theme");
  btnTheme?.addEventListener("click", toggleTheme);

  const modalDeps = { applyPreferences, updateThemeIcon };
  setupPreferencesModal(modalDeps);
  setupAIProviderTab({ savePreferencesFromModal: () => savePreferencesFromModal(modalDeps), updateSecretsStatus });

  function migrateOldAISettings(): void {
    const oldSettings = localStorage.getItem("aurawrite-ai-settings");
    if (!oldSettings) return;
    try {
      const parsed = JSON.parse(oldSettings);
      const current = getPreferences();
      if (parsed.provider && !localStorage.getItem("aurawrite-preferences-migrated")) {
        const merged: Preferences = {
          ...current,
          aiProvider: parsed.provider || current.aiProvider,
          aiModel: parsed.model || current.aiModel,
          aiApiKey: parsed.apiKey || current.aiApiKey,
          aiBaseUrl: parsed.baseUrl || current.aiBaseUrl,
        };
        savePreferences(merged);
        localStorage.setItem("aurawrite-preferences-migrated", "1");
      }
    } catch {
      // Migration failed, keep defaults
    }
  }
  migrateOldAISettings();

  // Apply first-load preferences
  const firstLoadPrefs = getPreferences();
  applyPreferences(firstLoadPrefs);
  updateThemeIcon(firstLoadPrefs.theme);

  const btnZoomIn = document.getElementById("btn-zoom-in");
  const btnZoomOut = document.getElementById("btn-zoom-out");
  btnZoomIn?.addEventListener("click", () => setZoom(10));
  btnZoomOut?.addEventListener("click", () => setZoom(-10));

  // Il cursore dello zoom (footer del guscio scelto): stessi limiti dei pulsanti, e i
  // pulsanti restano agli estremi — un solo posto scrive `currentZoom`.
  const zoomSlider = document.getElementById("zoom-slider") as HTMLInputElement | null;
  if (zoomSlider) {
    zoomSlider.value = String(currentZoom);
    zoomSlider.addEventListener("input", () => {
      setZoomValue(Number(zoomSlider.value));
      updateFollowCursorVisibility();
    });
  }

  setupFollowCursor();

  setupAgentAndDataTabs();

  setupAppShortcuts({ openFindBar, zoomIn: () => setZoom(10), zoomOut: () => setZoom(-10) });

  if (import.meta.env.DEV) {
    (window as any).auraTest = {
      checkOllama: () => invoke('embedding_check_service'),
      generateEmbedding: (text: string, isQuery = false) => 
        invoke('embedding_generate', { text, isQuery }),
      saveEmbedding: (projectId: string, documentId: string, contentText: string) =>
        invoke('embedding_save_document', { projectId, documentId, contentText, chunkSize: 100, chunkOverlap: 20 }),
      searchSimilar: async (projectId: string, query: string, limit = 5) => {
        const queryVector = await invoke('embedding_generate', { text: query, isQuery: true });
        return invoke('embedding_search_documents', { projectId, queryVector, limit });
      },
      searchSimilarEntities: async (projectId: string, query: string, limit = 5) => {
        const queryVector = await invoke('embedding_generate', { text: query, isQuery: true });
        return invoke('embedding_search_entities', { projectId, queryVector, limit });
      },
      getEntityEmbeddings: (entityType: string, entityId: string) =>
        invoke('embedding_get_for_entity', { entityType, entityId }),
      getCurrentState: () => ({
        project: (window as any).auraProject,
        section: (window as any).auraSection, 
        document: (window as any).auraDocument
      })
    };
  }


  // Check for new releases at startup (silent if disabled or offline)
  void checkForUpdatesOnStartup();
  void checkLlamaCppUpdateOnStartup();
});

// ---------------------------------------------------------------------------
// CONTO DELLE PAROLE — si corregge per differenza, non si riconta da capo.
//
// Il numero grande di un libro (misurato sul libro di prova: 404.009 parole,
// 2.447.824 caratteri) si otteneva ricostruendo tutto il testo a ogni battuta:
// `doc.textContent` più una divisione in 404.009 pezzi, 18 ms per battuta, la
// seconda voce più cara del tasto.
//
// Il conto però è una somma di blocchi: ogni blocco si conta una volta e si
// ricorda; la battuta ne cambia uno solo, e il totale si corregge per
// differenza. La definizione di parola resta IDENTICA a prima, perché è quella
// che Carlo vede sullo schermo: si contano le sequenze di caratteri non-spazio
// nel testo del documento, e due blocchi che si toccano (uno finisce con una
// lettera, il successivo comincia con una lettera) formano una parola sola -
// il testo concatenato non ha separatori fra i blocchi, e quel conto qui si
// toglie e si rimette con la stessa regola.
// ---------------------------------------------------------------------------

interface BlockCount {
  chars: number;
  /** Sequenze di caratteri non-spazio dentro il blocco. */
  runs: number;
  /** Il blocco comincia e finisce con un carattere non-spazio. */
  firstSolid: boolean;
  lastSolid: boolean;
}

const blockCounts = new WeakMap<PMNode, BlockCount>();
let wordsTotal = 0;
let charsTotal = 0;
let countedDoc: PMNode | null = null;

function countBlock(node: PMNode): BlockCount {
  const hit = blockCounts.get(node);
  if (hit) return hit;
  const text = node.textContent;
  const parts = text.length ? text.split(/\s+/) : [];
  let runs = 0;
  for (const part of parts) if (part) runs++;
  const out: BlockCount = {
    chars: text.length,
    runs,
    firstSolid: text.length > 0 && !/^\s/.test(text),
    lastSolid: text.length > 0 && !/\s$/.test(text),
  };
  blockCounts.set(node, out);
  return out;
}

/**
 * Il conto di un documento.
 *
 * Costo: una passata sui BLOCCHI (4.267 sul libro, ognuno contato una volta e
 * poi ricordato), non sui 2,4 milioni di caratteri. La definizione resta quella
 * di prima, compreso un caso che la formula vecchia risolveva da sola: un
 * blocco senza testo (una foto) non separa niente, perché nel testo concatenato
 * fra i due paragrafi non c'è nulla, e le due parole restano una.
 */
function countDocument(doc: PMNode): { words: number; chars: number } {
  let runs = 0;
  let chars = 0;
  let joins = 0;
  let previousSolid = false;
  for (let i = 0; i < doc.childCount; i++) {
    const c = countBlock(doc.child(i));
    runs += c.runs;
    chars += c.chars;
    if (c.chars === 0) continue; // nessun testo: non separa e non unisce
    if (previousSolid && c.firstSolid) joins += 1;
    previousSolid = c.lastSolid;
  }
  return { words: runs - joins, chars };
}

function updateWordCount(view: any): void {
  const doc: PMNode = view.state.doc;
  if (doc !== countedDoc) {
    const counted = countDocument(doc);
    wordsTotal = counted.words;
    charsTotal = counted.chars;
    countedDoc = doc;
  }

  const wordCountEl = document.getElementById("word-count");
  const charCountEl = document.getElementById("char-count");

  if (wordCountEl) wordCountEl.textContent = `Words: ${wordsTotal}`;
  if (charCountEl) charCountEl.textContent = `Characters: ${charsTotal}`;
}

(window as any).updateWordCount = updateWordCount;

// ============================================================================
