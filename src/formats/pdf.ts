/**
 * PDF Import/Export - Placeholder
 * 
 * TODO: Implementare estrazione PDF strutturata
 * 
 * Per l'import PDF:
 * - Usare pdf.js per leggere il PDF
 * - Estrarre testo con posizioni
 * - Tentare di ricostruire la struttura (titoli, paragrafi)
 * - Limitazione: layout complesso non sarà preservato
 * 
 * Per l'export PDF:
 * - Usare pdf-lib per creare PDF da zero
 * - Mappare nodi ProseMirror a elementi PDF
 * - Supporto base per testo, titoli, liste
 * 
 * Riferimenti:
 * - pdf.js: https://mozilla.github.io/pdf.js/
 * - pdf-lib: https://pdf-lib.com/
 */

function notImplemented(feature: string): Error {
  return new Error(
    `${feature} not yet implemented. ` +
    "This is a placeholder for future enhancement."
  );
}

export async function fromPDF(_arrayBuffer: ArrayBuffer): Promise<string> {
  throw notImplemented("PDF import");
}

export function toPDF(_doc: any): any {
  throw notImplemented("PDF export");
}
