// ============================================================================
// Le briciole sopra il foglio — la riga che dice dove siamo nel lavoro.
//
// Il disegno la vuole così (`prototipi/guscio-esterno.html`, riga 857):
// «Draft › Part One › **The woodcutter's chapter**» — il progetto, la sezione,
// il documento aperto, con il documento in grassetto.
//
// PERCHÉ UN MODULO A PARTE: la riga la scrivono due strade diverse — il pannello
// Projects, quando si apre un documento dall'albero, e il codice dei file, quando
// si apre un file dal disco — e ognuna aveva la sua idea di che cosa mettere.
// Così la riga seguiva il documento aperto da una parte e restava ferma
// dall'altra (difetto 7 del guscio). Chi scrive il titolo scrive anche le
// briciole, con questa sola funzione: una composizione, un posto.
//
// Si scrive con i nodi, mai con `innerHTML`: un nome di file o di documento è
// testo dell'utente e non deve poter diventare markup.
// ============================================================================

const SEPARATORE = " › ";

function cleanParts(parti: string[] | null): string[] {
  return (parti ?? []).map((parte) => parte.trim()).filter(Boolean);
}

function boldCrumb(parte: string): HTMLElement {
  const forte = document.createElement("b");
  forte.textContent = parte;
  return forte;
}

function paintCrumbs(crumbs: HTMLElement, parts: readonly string[]): void {
  parts.forEach((parte, indice) => {
    if (indice > 0) crumbs.append(SEPARATORE);
    if (indice === parts.length - 1) {
      crumbs.append(boldCrumb(parte));
    } else {
      crumbs.append(parte);
    }
  });
}

/**
 * Scrive le briciole. `parti` è il percorso dalla radice al documento aperto:
 * l'ultima è il documento e va in grassetto. `null` (o vuoto) le svuota.
 */
export function writeDocumentCrumbs(parti: string[] | null): void {
  const crumbs = document.getElementById("doc-crumbs");
  if (!crumbs) return;
  crumbs.textContent = "";
  const pulite = cleanParts(parti);
  if (pulite.length === 0) return;
  paintCrumbs(crumbs, pulite);
}