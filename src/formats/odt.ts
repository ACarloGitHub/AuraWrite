/**
 * ODT import/export — placeholders.
 * toOdt throws and fromOdt rejects "not yet implemented".
 * Plan: wiki/todo/_priorita-5.md, section 11.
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
