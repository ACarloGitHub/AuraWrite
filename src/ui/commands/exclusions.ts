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

export const UI_EXCLUSIONS: readonly UiExclusion[] = [
  { name: "pref-tab-agent", why: "Agent tab: permissions, authorized folders, the agent's own tools and data" },
  { name: "pref-agent-workspace-path", why: "Agent tab: the workspace path is a permission" },
  {
    name: "pref-agent-channel-start",
    why: "Agent tab: opening the channel that carries the agent's own commands is the person's approval, never the agent's",
  },
  {
    name: "pref-agent-channel-stop",
    why: "Agent tab: closing the channel is the person's decision, not the agent's",
  },
  { name: "pref-agent-workspace-open", why: "Agent tab: opening the workspace is a permission" },
  { name: "pref-agent-web-search", why: "Agent tab: the agent's own tools" },
  { name: "pref-agent-file-system", why: "Agent tab: the agent's own tools" },
  { name: "pref-agent-shell-exec", why: "Agent tab: the agent's own tools" },
  { name: "pref-agent-planner", why: "Agent tab: the agent's own tools" },
  { name: "pref-agent-rag", why: "Agent tab: the agent's own tools" },
  { name: "pref-agent-add-folder", why: "Agent tab: authorized folders are a permission" },
  { name: "pref-agent-clear-session", why: "Agent tab: granted permissions for the session" },
  { name: "pref-agent-reset-workspace", why: "Agent tab: erases the agent's workspace" },
  { name: "agent-permissions-list", why: "Agent tab: the granted permissions" },
  { name: "pref-data-chat-delete", why: "Agent tab: deletes the agent's own data" },
  { name: "pref-data-rag-delete", why: "Agent tab: deletes the agent's own data" },
  { name: "pref-data-wiki-delete", why: "Agent tab: deletes the agent's own data" },
  { name: "pref-data-plans-delete", why: "Agent tab: deletes the agent's own data" },
  { name: "pref-data-delete-all", why: "Agent tab: deletes all of the agent's own data" },
  {
    name: "pref-ai-manual-delete",
    why: "Preferences: deleting a manual provider deletes its API key too, and a key does not come back",
  },
  {
    name: "pref-reset-all-data",
    why: "Preferences: deletes every project, every preference and every stored key; nothing comes back",
  },
  {
    name: "embed-llamacpp-remove",
    why: "Preferences: asks the person for a confirmation before removing the downloaded llama.cpp",
  },
  {
    name: "embed-nomic-remove",
    why: "Preferences: asks the person for a confirmation before removing the downloaded embedding model",
  },
  {
    name: "embed-remove-all",
    why: "Preferences: asks the person for a confirmation before removing every local AI resource",
  },
  {
    name: "ocr-ai-runtime-remove",
    why: "Preferences: asks the person for a confirmation before removing the OCR runtime",
  },
];

/** The dangerous controls that ARE commands, each with the reason it is safe to press. */
export const DANGER_ALLOWED: readonly UiExclusion[] = [
  {
    name: "pref-custom-bg-image-remove",
    why: "appearance: clears the custom theme's background image, and another one can be chosen",
  },
  {
    name: "pref-custom-panel-image-remove",
    why: "appearance: clears the panel image of the custom theme, and another one can be chosen",
  },
  {
    name: "llamacpp-stop-server",
    why: "stops the local llama.cpp server, and the person can start it again",
  },
  {
    name: "llamacpp-stop-server-ai",
    why: "stops the local llama.cpp server from the AI Provider page, and it can be started again",
  },
];