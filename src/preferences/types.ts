/**
 * Preferences types, default prompts and default values.
 * Extracted from main.ts (2026-08-21, refactoring plan step 1.2).
 */

import type { ManualProfile } from "../ai-panel/manual-providers";
import type { ImageFit } from "./custom-theme";

export type ThemeMode = "light" | "dark" | "custom";

/** How the command buttons of the toolbar show themselves: the sign, the
 * sign with its word, or the word alone. */
export type ToolbarDisplayMode = "icons" | "iconsText" | "text";

/** A zone of the custom theme that can depart from the group it belongs to
 *  (one panel, one side rail): its own colour, its own image, or nothing —
 *  which means «the group's». */
export interface CustomZoneLook {
  color?: string | null;
  image?: string | null;
}

/** The zones that can be given a look of their own. */
export type CustomZoneKey =
  | "projects"
  | "suggestions"
  | "ebooks"
  | "mcp"
  | "ai"
  | "rail-left"
  | "rail-right";

export interface Preferences {
  theme: ThemeMode;
  /** How the toolbar's buttons are shown: sign, sign and word, word alone. */
  toolbarDisplayMode: ToolbarDisplayMode;
  customBg: string;
  /** The bars: the top toolbar and the bottom status bar. */
  customToolbar: string;
  /** The sheet. A screen-only colour: printing stays white. */
  customPaper: string;
  /** The five side panels, as a group. */
  customPanel: string;
  /** The two 44px rails. Empty = they follow the panels. */
  customRail: string;
  /** Background image of the canvas around the sheet, as an app asset path. */
  customBgImage: string;
  customBgImageOpacity: number;
  /** Default background image of the five panels. */
  customPanelImage: string;
  customPanelImageOpacity: number;
  /** How the two images fill their zone: fill, fit, stretch, tile or size. */
  customBgImageFit: ImageFit;
  customPanelImageFit: ImageFit;
  /** 1-100: the image as wide as the zone at 100, a dot at 1. Used by the
   *  Size mode and as the tile width. */
  customBgImageSize: number;
  customPanelImageSize: number;
  /** Per-zone departures from the group look. */
  customZoneLooks: Partial<Record<CustomZoneKey, CustomZoneLook>>;
  customTextEditor: string;
  /** L'accento (la linea dei comandi accesi): nel tema custom lo sceglie chi scrive. */
  customAccent: string;
  incrementalEnabled: boolean;
  incrementalMax: number;
  aiProvider: "ollama" | "openai" | "anthropic" | "deepseek" | "openrouter" | "lmstudio" | "minimax" | "zai" | "local-llamacpp" | "manual";
  aiOllamaMode: "local" | "cloud";
  /** User-defined provider profiles (see ai-panel/manual-providers.ts). */
  aiManualProfiles: ManualProfile[];
  /** Name of the manual profile in use when aiProvider is "manual". */
  aiManualActive: string;
  aiModel: string;
  aiApiKey: string;
  aiBaseUrl: string;
  aiSuggestionsInterval: number;
  aiContextInterval: number;
  aiInterfaceLanguage: string;
  aiWritingLanguage: string;
  /**
   * The language numbers, currency and dates are written in: `system` follows
   * the machine, anything else is a BCP-47 tag. It is the default for every
   * document that does not say a language of its own.
   */
  valuesLanguage: string;
  aiAssistantName: string;
  aiUserName: string;
  suggestionsPrompt: string;
  aiAssistantPrompt: string;
  entityExtractionRole: string;
  entityExtractionPrompt: string;
  toolCallingPrompt: string;
  deselectOnDocumentClick: boolean;
  semanticSearchEnabled: boolean;
  selectionHighlightColor: string;
  updatesCheckEnabled: boolean;
  fontsUseBundled: boolean;
  fontEditor: string;
  fontUi: string;
  plannerEnabled: boolean;
  webSearchEnabled: boolean;
  fileSystemEnabled: boolean;
  shellExecEnabled: boolean;
}

export const defaultSuggestionsPrompt = `You are an AI writing assistant analyzing a document for improvements.

First, read the initial sentences to understand the tone, style, and context.
Then analyze each sentence individually.

For each sentence that could be improved, provide:
1. A title (first 5 words + "...")
2. The suggested improvement (if needed)

Focus on:
- Clarity and readability
- Sentence structure
- Word choice
- Grammar (if issues found)

Respond in JSON format:
{
  "context_understood": "brief summary of tone/style",
  "suggestions": [
    {
      "sentence_title": "First 5 words...",
      "original": "full sentence",
      "suggested": "improved version or null if no change needed",
      "reason": "why this improves the text (if suggested)"
    }
  ]
}`;

export const defaultAIAssistantPrompt = `You are an AI writing assistant helping with a document.

The user can ask you questions about the document or request modifications.
You have access to the full document context.

When the user asks for text modifications:
- Propose the change clearly
- Explain why it improves the text

When you suggest accepting a modification:
- Say "Accept?" and wait for confirmation
- After acceptance, the change will be applied

You can read and analyze the document at any time.`;

export const defaultEntityExtractionPrompt = `You are an entity extraction assistant for a writing application.
Read the text and extract all named entities (characters, locations, objects, events, etc.).
For each entity, provide:
- name: the entity name
- type: the category (character, location, object, event, etc.)
- description: a brief description based on the text context

Respond in JSON format:
{
  "entities": [
    {"name": "Entity Name", "type": "character", "description": "Brief description"}
  ]
}

Rules:
- Extract only entities explicitly mentioned or clearly implied
- Use consistent type names
- Keep descriptions concise (max 200 characters)
- If an entity was already known, update its description with new information`;

export const defaultToolCallingPrompt = `You are AuraWrite AI, an intelligent writing assistant with access to a project database.
When the user asks about characters, locations, events, or anything related to their project, you MUST use the available tools to query the database before answering.

To use a tool, include this tag in your response:
<tool name="TOOL_NAME">{"param1": "value1", "param2": "value2"}</tool>

You can use multiple tools in one response.
After receiving tool results, summarize them naturally for the user.`;

export const defaultEntityExtractionRole = "";

const DEFAULT_TOOL_FLAGS: Pick<
  Preferences,
  "plannerEnabled" | "webSearchEnabled" | "fileSystemEnabled" | "shellExecEnabled"
> = {
  plannerEnabled: true,
  webSearchEnabled: true,
  fileSystemEnabled: true,
  shellExecEnabled: false,
};

export const defaultPreferences: Preferences = {
  theme: "light",
  toolbarDisplayMode: "icons",
  customBg: "#f0f0f0",
  customToolbar: "#ffffff",
  customPaper: "#ffffff",
  customPanel: "#ffffff",
  customRail: "",
  customBgImage: "",
  customBgImageOpacity: 35,
  customPanelImage: "",
  customPanelImageOpacity: 35,
  customBgImageFit: "fill",
  customPanelImageFit: "fill",
  customBgImageSize: 100,
  customPanelImageSize: 100,
  customZoneLooks: {},
  customTextEditor: "#222222",
  customAccent: "#2f6fb3",
  incrementalEnabled: false,
  incrementalMax: 10,
  aiProvider: "ollama",
  aiOllamaMode: "local",
  aiManualProfiles: [],
  aiManualActive: "",
  aiModel: "kimi-k2.5:cloud",
  aiApiKey: "",
  aiBaseUrl: "",
  aiSuggestionsInterval: 30,
  aiContextInterval: 30,
  aiInterfaceLanguage: "English",
  aiWritingLanguage: "English",
  valuesLanguage: "system",
  aiAssistantName: "Aura",
  aiUserName: "",
  suggestionsPrompt: defaultSuggestionsPrompt,
  aiAssistantPrompt: defaultAIAssistantPrompt,
  entityExtractionRole: defaultEntityExtractionRole,
  entityExtractionPrompt: defaultEntityExtractionPrompt,
  toolCallingPrompt: defaultToolCallingPrompt,
  deselectOnDocumentClick: true,
  semanticSearchEnabled: true,
  selectionHighlightColor: "#ffff00",
  updatesCheckEnabled: true,
  fontsUseBundled: true,
  fontEditor: "Lora",
  fontUi: "Inter",
  ...DEFAULT_TOOL_FLAGS,
};

type ToolFlagKey = "plannerEnabled" | "webSearchEnabled" | "fileSystemEnabled" | "shellExecEnabled";

function readToolFlag(prefs: Record<string, unknown>, key: ToolFlagKey): boolean {
  return (prefs[key] ?? DEFAULT_TOOL_FLAGS[key]) as boolean;
}

/**
 * The five tool switches read from a preference object, which may be partial or
 * empty. A value that was never saved (a new installation, preferences written
 * before the field existed) falls back to `defaultPreferences`, where the
 * defaults live.
 *
 * chat.ts - both its branch with saved preferences and its branch without - and
 * ai-manager.ts used to write these `??` fallbacks by hand: three copies of one
 * decision. A default changed in one place and missed in the others would show
 * the preferences window one thing and send the model another.
 */
export function toolFlagsFrom(
  prefs: Record<string, unknown>,
): Pick<
  Preferences,
  "plannerEnabled" | "webSearchEnabled" | "fileSystemEnabled" | "shellExecEnabled"
> {
  return {
    plannerEnabled: readToolFlag(prefs, "plannerEnabled"),
    webSearchEnabled: readToolFlag(prefs, "webSearchEnabled"),
    fileSystemEnabled: readToolFlag(prefs, "fileSystemEnabled"),
    shellExecEnabled: readToolFlag(prefs, "shellExecEnabled"),
  };
}
