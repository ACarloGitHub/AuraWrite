/**
 * ODT Import/Export - Placeholder
 * 
 * TODO: Implementare supporto ODT
 * 
 * La libreria 'odf' potrebbe non essere compatibile con il setup attuale.
 * Alternativa: usare JSZip per creare manualmente il file ODT (formato ZIP)
 */

function notImplemented(feature: string): Error {
  return new Error(
    `${feature} not yet implemented. ` +
    "This is a placeholder for future enhancement."
  );
}

export function toOdt(_doc: any): any {
  throw notImplemented("ODT export");
}

export async function fromOdt(_arrayBuffer: ArrayBuffer): Promise<string> {
  throw notImplemented("ODT import");
}
