/**
 * Le schede della toolbar, come comandi.
 *
 * I quattro pulsanti hanno `data-cmd="ribbon-tab"` con la chiave, quindi
 * `ribbon-tab@insert` funzionava già — ma l'elenco dei comandi non lo sapeva
 * (`list` rispondeva «0 commands matching "ribbon"»), e un agente non usa ciò che
 * non può trovare. Da qui in poi ogni scheda ha il suo nome, la sua descrizione e
 * il suo stato: `aria-selected` è la verità di quale scheda è aperta, e il click è
 * quello del pulsante vero (nessun secondo percorso).
 */
import type { UiCommand } from "./registry";
import { clickCommand } from "./click";
import { selectedState } from "./state";

/** Le quattro schede della riga, nell'ordine in cui stanno nella toolbar. */
const TABS: ReadonlyArray<readonly [string, string]> = [
  ["home", "Formatting: font, bold, lists, alignment, styles"],
  ["insert", "Objects and fields: table, image, shapes, text box, decorations, link"],
  ["layout", "The page: margins, paged view, page breaks, print, formatting marks"],
  ["view", "Panels and zoom, and the other tools that do not fit elsewhere"],
];

export const TAB_COMMANDS: UiCommand[] = TABS.map(([name, what]) => ({
  ...clickCommand(`tab-${name}`, "toolbar", `Show the ${name} tab of the toolbar — ${what}`),
  state: selectedState(`tab-${name}`),
}));
