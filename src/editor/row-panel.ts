// ============================================================================
// Le righe che si aprono sotto la prima barra (spaziatura, margini).
//
// Sono righe, non scatole volanti: prendono tutta la larghezza della **colonna di
// scrittura**, non della finestra. Prima erano `left: 0; right: 0` sulla finestra,
// quindi coprivano i rail e i pannelli aperti — la riga dell'interlinea che
// sconfinava a sinistra (difetto 4 del guscio).
//
// La colonna si legge dal suo stesso bordo: la prima barra la attraversa tutta, e
// il suo rettangolo dice dove comincia e dove finisce. La posizione verticale la
// dà chi apre (sotto il proprio pulsante), la larghezza la dà questa funzione.
// ============================================================================

/** Mette una riga al posto giusto: sotto il suo pulsante, larga quanto la colonna. */
export function placeRowPanel(panel: HTMLElement, trigger: HTMLElement | null): void {
  const colonna = (trigger?.closest(".toolbar") as HTMLElement | null) ?? null;
  const rect = colonna?.getBoundingClientRect();
  const larghezza = document.documentElement.clientWidth;
  const sinistra = rect ? Math.max(0, Math.round(rect.left)) : 0;
  const destra = rect ? Math.max(0, Math.round(larghezza - rect.right)) : 0;
  panel.style.setProperty("--riga-sinistra", `${sinistra}px`);
  panel.style.setProperty("--riga-destra", `${destra}px`);
  if (trigger) panel.style.top = `${Math.round(trigger.getBoundingClientRect().bottom + 4)}px`;
}