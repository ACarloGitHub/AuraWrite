/**
 * The controls the agent is deliberately NOT allowed to command.
 *
 * One reason, out of all the interface: the Agent tab of the Preferences holds
 * the permissions, the authorized folders, the agent's own tools and the data it
 * keeps. An agent that can press those controls can widen its own permissions,
 * which is the one door that must stay in the person's hand.
 *
 * Everything else in the app is commandable (wiki: concepts/comandi-interfaccia).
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
];