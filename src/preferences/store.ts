/**
 * Preferences store: read/save of the persisted preferences.
 * Extracted from main.ts (2026-08-21, refactoring plan step 1.3).
 *
 * CRITICAL: the localStorage key "aurawrite-preferences" is a de-facto
 * contract shared with ai-manager.ts (API key handling) and the resizable
 * panels (width sub-fields). Never change it.
 */
import { invoke } from "@tauri-apps/api/core";
import { setCachedApiKey, getEffectiveProviderName } from "../ai-panel/ai-manager";
import { defaultPreferences, type Preferences } from "./types";

export {
  type Preferences,
  type ThemeMode,
  defaultPreferences,
  defaultSuggestionsPrompt,
  defaultAIAssistantPrompt,
  defaultEntityExtractionPrompt,
  defaultToolCallingPrompt,
} from "./types";

const PREFERENCES_KEY = "aurawrite-preferences";

function mergeSavedPreferences(saved: string): Preferences {
  return { ...defaultPreferences, ...JSON.parse(saved) };
}

export function getPreferences(): Preferences {
  const saved = localStorage.getItem(PREFERENCES_KEY);
  if (saved) {
    return mergeSavedPreferences(saved);
  }
  return defaultPreferences;
}

/**
 * Persist preferences to localStorage and store the API key securely.
 * Note: does NOT apply preferences to the DOM — the caller (main.ts)
 * keeps applying them via applyPreferences() after persisting, in the
 * same order as the original monolithic savePreferences().
 */
async function storeApiKey(prefs: Preferences): Promise<void> {
  const effectiveProvider = getEffectiveProviderName(prefs.aiProvider, prefs.aiOllamaMode, prefs.aiManualActive);
  if (prefs.aiApiKey !== undefined && prefs.aiApiKey.trim()) {
    setCachedApiKey(effectiveProvider, prefs.aiApiKey);
    try {
      await invoke("secrets_set", { key: `ai-api-key:${effectiveProvider}`, value: prefs.aiApiKey });
    } catch (e) {
      console.error("[secrets] failed to save API key:", e);
    }
  }
}

export async function persistPreferences(prefs: Preferences): Promise<void> {
  const prefsToStore = { ...prefs, aiApiKey: "" };
  localStorage.setItem(PREFERENCES_KEY, JSON.stringify(prefsToStore));
  await storeApiKey(prefs);
  // NOTE: an empty key field does NOT delete the stored key here. A global
  // save happens for many reasons (another field changed, a draft form, the
  // "New provider" command blanking the screen), and deleting a secret as a
  // side effect of one of them would lose data. Removing a key is an explicit
  // action on the key field itself — see the AI Provider tab listener.
}
