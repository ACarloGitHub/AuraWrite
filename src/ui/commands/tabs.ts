/**
 * Le schede della toolbar, come comandi.
 *
 * I quattro pulsanti hanno `data-cmd="ribbon-tab"` con la chiave, quindi
 * `ribbon-tab@insert` funzionava già — ma l'elenco dei comandi non lo sapeva
 * (`list` rispondeva «0 commands matching "ribbon"»), e un agente non usa ciò che
 * non può trovare. Da qui in poi ogni scheda ha il suo nome, la sua descrizione e
 * il suo stato: `aria-selected` è la verità di quale scheda è aperta, e il click è
 * quello del pulsante vero (nessun secondo percorso).
 *
 * La descrizione usa la parola scritta sulla barra (`Home`, `Insert`, `Page`,
 * `More`), non il nome interno di `data-cat` (`layout`, `view`). Il 14-12, davanti a
 * «Show the view tab» e a «Open or close the Insert menu», l'agente ha aperto il
 * menu invece della scheda: due nomi plausibili e nessuno che dicesse quale fosse
 * una scheda.
 */
import type { UiCommand } from "./registry";
import { clickCommand } from "./click";
import { selectedState } from "./state";

/** Nome interno, parola sulla barra, che cosa c'è dentro. */
const TABS: ReadonlyArray<readonly [string, string, string]> = [
  ["home", "Home", "font, bold and italic, colours, lists, alignment, styles"],
  ["insert", "Insert", "objects and fields: table, image, shapes, text box, decorations, link"],
  ["layout", "Page", "the page: margins, paged view, page breaks, print, formatting marks"],
  ["view", "More", "panels and zoom, and the tools that do not fit elsewhere"],
];

export const TAB_COMMANDS: UiCommand[] = TABS.map(([key, label, detail]) => ({
  ...clickCommand(
    `tab-${key}`,
    "toolbar",
    `Show the ${label} tab of the toolbar (the tabs under the File…Tools row, not the menus) — ${detail}`,
  ),
  state: selectedState(`tab-${key}`),
}));
