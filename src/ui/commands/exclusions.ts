/**
 * The controls the agent is deliberately NOT allowed to command, and the dangerous
 * ones it is.
 *
 * One reason, out of all the interface, is that some controls are the person's:
 *
 *   - the Agent tab of the Preferences holds the permissions, the authorized
 *     folders, the agent's own tools, the data it keeps and the channel that
 *     carries its own commands. An agent that can press those controls can widen
 *     its own permissions, which is the one door that must stay in the person's
 *     hand;
 *   - a control that asks a confirmation (`window.confirm` in its listener) is not
 *     a command either: the dialog blocks the window until a person answers, so an
 *     agent that presses it hangs;
 *   - a control that destroys something which does not come back — a key, every
 *     project — is not a command, confirmation or not.
 *
 * Everything else in the app is commandable (wiki: concepts/comandi-interfaccia).
 * The dangerous controls that stay commandable are in `DANGER_ALLOWED`, each with
 * the reason why it is safe to press: appearance that can be set again, a local
 * server that can be started again. `Refactoring/tests/ui-commands.test.ts` reads
 * the `pref-btn-danger` marker in `index.html` and refuses a marked control that is
 * in neither list.
 */
import type { UiExclusion } from "./registry";

/** One entry of the two lists: the control the agent cannot command, and why. */
function exclusion(name: string, why: string): UiExclusion {
  return { name, why };
}

/** The reason shared by the switches of the agent's own tools. */
const AGENT_TOOLS_WHY = "Agent tab: the agent's own tools";

/** The reason shared by the actions that delete the agent's own data. */
const AGENT_DATA_WHY = "Agent tab: deletes the agent's own data";

export const UI_EXCLUSIONS: readonly UiExclusion[] = [
  exclusion("pref-tab-agent", "Agent tab: permissions, authorized folders, the agent's own tools and data"),
  exclusion("pref-agent-workspace-path", "Agent tab: the workspace path is a permission"),
  exclusion(
    "pref-agent-channel-start",
    "Agent tab: opening the channel that carries the agent's own commands is the person's approval, never the agent's",
  ),
  exclusion("pref-agent-channel-stop", "Agent tab: closing the channel is the person's decision, not the agent's"),
  exclusion("pref-agent-workspace-open", "Agent tab: opening the workspace is a permission"),
  exclusion("pref-agent-web-search", AGENT_TOOLS_WHY),
  exclusion("pref-agent-file-system", AGENT_TOOLS_WHY),
  exclusion("pref-agent-shell-exec", AGENT_TOOLS_WHY),
  exclusion("pref-agent-planner", AGENT_TOOLS_WHY),
  exclusion("pref-agent-add-folder", "Agent tab: authorized folders are a permission"),
  exclusion("pref-agent-clear-session", "Agent tab: granted permissions for the session"),
  exclusion("pref-agent-reset-workspace", "Agent tab: erases the agent's workspace"),
  exclusion("agent-permissions-list", "Agent tab: the granted permissions"),
  exclusion("pref-data-chat-delete", AGENT_DATA_WHY),
  exclusion("pref-data-rag-delete", AGENT_DATA_WHY),
  exclusion("pref-data-wiki-delete", AGENT_DATA_WHY),
  exclusion("pref-data-plans-delete", AGENT_DATA_WHY),
  exclusion("pref-data-delete-all", "Agent tab: deletes all of the agent's own data"),
  exclusion(
    "pref-ai-manual-delete",
    "Preferences: deleting a manual provider deletes its API key too, and a key does not come back",
  ),
  exclusion(
    "pref-reset-all-data",
    "Preferences: deletes every project, every preference and every stored key; nothing comes back",
  ),
  exclusion(
    "embed-llamacpp-remove",
    "Preferences: asks the person for a confirmation before removing the downloaded llama.cpp",
  ),
  exclusion(
    "embed-nomic-remove",
    "Preferences: asks the person for a confirmation before removing the downloaded embedding model",
  ),
  exclusion(
    "embed-remove-all",
    "Preferences: asks the person for a confirmation before removing every local AI resource",
  ),
  exclusion(
    "ocr-ai-runtime-remove",
    "Preferences: asks the person for a confirmation before removing the OCR runtime",
  ),
];

/** The dangerous controls that ARE commands, each with the reason it is safe to press. */
export const DANGER_ALLOWED: readonly UiExclusion[] = [
  exclusion(
    "pref-custom-bg-image-remove",
    "appearance: clears the custom theme's background image, and another one can be chosen",
  ),
  exclusion(
    "pref-custom-panel-image-remove",
    "appearance: clears the panel image of the custom theme, and another one can be chosen",
  ),
  exclusion("llamacpp-stop-server", "stops the local llama.cpp server, and the person can start it again"),
  exclusion(
    "llamacpp-stop-server-ai",
    "stops the local llama.cpp server from the AI Provider page, and it can be started again",
  ),
];