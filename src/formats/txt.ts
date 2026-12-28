export function toPlainText(doc: any): string {
  return doc.textBetween(0, doc.content.size, "\n");
}

/** The non-empty lines of a plain-text file, with Windows and old-Mac line ends folded to "\n". */
function plainLines(text: string): string[] {
  return text.replace(/\r\n?/g, "\n").split("\n").filter((line) => line.length > 0);
}

/** One plain-text line as a paragraph with a single text node. */
function plainParagraph(line: string) {
  return {
    type: "paragraph",
    content: [{ type: "text", text: line }],
  };
}

export function fromPlainText(text: string): any {
  const lines = plainLines(text);
  const content = lines.map(plainParagraph);

  return {
    type: "doc",
    content: content.length > 0 ? content : [{ type: "paragraph" }],
  };
}
