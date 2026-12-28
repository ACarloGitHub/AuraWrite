/**
 * PDF import/export — placeholders.
 * fromPDF rejects and toPDF throws "not yet implemented".
 * Plan: wiki/todo/_priorita-5.md, sections 11-12.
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
