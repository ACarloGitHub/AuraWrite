/**
 * Le schede della toolbar, come comandi.
 *
 * Le schede si chiamano con la parola scritta sulla barra (`Home`, `Insert`,
 * `Page`, `More`), non con il nome interno di `data-cat` (`layout`, `view`): il
 * nome, l'area e la descrizione stanno nel markup (`data-cmd-*`). Qui resta solo
 * il lettore dello stato: `aria-selected` dice quale scheda è aperta, e il click è
 * quello del pulsante vero.
 */
import type { UiCommandBehavior } from "./registry";
import { selectedState } from "./state";

const TABS: readonly string[] = ["tab-home", "tab-insert", "tab-layout", "tab-view"];

/** The behavior of one toolbar tab: its state is read from `aria-selected`. */
function tabCommand(name: string): UiCommandBehavior {
  return { name, state: selectedState(name) };
}

export const TAB_COMMANDS: UiCommandBehavior[] = TABS.map((name) => tabCommand(name));
