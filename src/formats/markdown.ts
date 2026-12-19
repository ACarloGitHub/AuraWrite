function contentToArray(content: any): any[] {
  if (!content) return [];
  const result: any[] = [];
  if (typeof content.forEach === "function") {
    content.forEach((node: any) => result.push(node));
  }
  return result;
}

/**
 * Get the type name of a ProseMirror node, handling BOTH shapes that appear
 * in AuraWrite:
 *  - Serialized form: `node.type === "page"` (a plain string)
 *  - Live ProseMirror form: `node.type.name === "page"` (a Spec object)
 * Returns the type name as a string, or null if neither shape matches.
 */
function getNodeType(node: any): string | null {
  if (!node) return null;
  if (typeof node.type === "string") return node.type;
  if (node.type && typeof node.type.name === "string") return node.type.name;
  return null;
}

/**
 * Normalize a ProseMirror node-like input into a list of child nodes to
 * convert. Handles the three top-level shapes we see in AuraWrite:
 *  - A raw Fragment (has .forEach directly)
 *  - A ProseMirror "doc" node (has .content which is a Fragment)
 *  - A ProseMirror "page" node (has .content which is a Fragment)
 *  - A plain array of nodes
 */
function rootToNodes(input: any): any[] {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  if (typeof input.forEach === "function") {
    // Raw Fragment
    const arr: any[] = [];
    input.forEach((n: any) => arr.push(n));
    return arr;
  }
  if (input.content && typeof input.content.forEach === "function") {
    // ProseMirror node with .content (doc, page, list_item, etc.)
    const arr: any[] = [];
    input.content.forEach((n: any) => arr.push(n));
    return arr;
  }
  // Single node passed directly
  if (input.type && typeof input.type.name === "string") {
    return [input];
  }
  return [];
}

export function toMarkdown(doc: any): string {
  const nodes = rootToNodes(doc);
  let result = "";
  for (const node of nodes) {
    result += nodeToMarkdown(node);
  }
  return result;
}

/**
 * Optional rewrites applied while converting a document to markdown.
 * Used by the Obsidian vault export to rewrite image srcs and internal
 * links.
 */
type MarkdownRewriteOptions = {
  /**
   * Maps an image src to a relative path to use in the .md
   * (e.g. "_attachments/<doc-title>/image.png"). If not provided, image
   * srcs are used as-is.
   */
  imagePathFor?: (src: string, alt?: string, title?: string) => string | null;
  /**
   * Maps an internal link href to a relative path or wikilink. If it
   * returns a string starting with "[[", it is inserted as-is (wikilink).
   * Otherwise it is wrapped in a markdown link [text](result).
   */
  linkPathFor?: (href: string) => string | null;
  /**
   * If true, image paths that start with "attachments/" are emitted
   * as Obsidian wikilink embeds (![[attachments/<file>]]) instead of
   * the standard markdown ![]() syntax. This is more reliable for
   * images that live in subfolders of the vault.
   */
  useObsidianWikilinks?: boolean;
};

/**
 * Like toMarkdown, but with image and link transformations applied
 * (see MarkdownRewriteOptions). Used by the Obsidian vault export to
 * rewrite image srcs and internal links.
 */
export function toMarkdownWithRewrites(
  doc: any,
  opts: MarkdownRewriteOptions = {}
): string {
  const nodes = rootToNodes(doc);
  let result = "";
  for (const node of nodes) {
    result += nodeToMarkdown(node, opts);
  }
  return result;
}

/**
 * The embed line for one image node. Shared by the `image` case, the `figure`
 * case and the inline image - three places used to spell the same rules out.
 */
function imageMarkdownOf(node: any, opts: MarkdownRewriteOptions): string {
  const src: string = node.attrs?.src || "";
  const alt: string = node.attrs?.alt || "";
  const title: string = node.attrs?.title || "";
  // Resolve path: if imagePathFor returns a non-null path, use it; otherwise
  // use src as-is. The Obsidian export uses this to rewrite
  // asset://localhost/... into relative attachments/... names.
  const resolved = opts.imagePathFor && src ? opts.imagePathFor(src, alt, title) : null;
  const finalPath = resolved || src;
  // Obsidian wikilink embed syntax (no description) is more reliable than the
  // standard ![alt](path) form, especially for images in subfolders of the
  // vault: paths starting with the literal "attachments/" go out as wikilinks.
  if (opts.useObsidianWikilinks && finalPath.startsWith("attachments/")) {
    return `![[${finalPath}]]`;
  }
  const titlePart = title ? ` "${title.replace(/"/g, '\\"')}"` : "";
  return `![${alt}](${finalPath}${titlePart})`;
}

/**
 * Plain text of a node. The live page carries `textContent`; the saved content
 * (what the vault export passes, document by document) has to be walked child
 * by child - without this the text of a code block came out empty.
 */
function nodeTextOf(node: any): string {
  if (!node) return "";
  if (typeof node.text === "string") return node.text;
  if (typeof node.textContent === "string" && node.textContent !== "") return node.textContent;
  return contentToArray(node.content)
    .map((c: any) => nodeTextOf(c))
    .join("");
}

/**
 * The inline text of a block's content: its children rendered as inline
 * markdown and joined. Shared by the paragraph and heading cases.
 */
function inlineTextOf(node: any, opts: MarkdownRewriteOptions = {}): string {
  return contentToArray(node.content)
    .map((n: any) => inlineToMarkdown(n, opts))
    .join("") || "";
}

function nodeToMarkdown(node: any, opts: MarkdownRewriteOptions = {}): string {
  const t = getNodeType(node);
  switch (t) {
    case "paragraph": {
      const text = inlineTextOf(node, opts);
      const pageBreak = node.attrs?.pageBreakBefore ? "---\n\n" : "";
      return pageBreak + text + "\n\n";
    }
    case "heading": {
      const level = node.attrs?.level || 1;
      const hText = inlineTextOf(node, opts);
      const hPageBreak = node.attrs?.pageBreakBefore ? "---\n\n" : "";
      return hPageBreak + "#".repeat(level) + " " + hText + "\n\n";
    }
    case "blockquote": {
      const quote = contentToArray(node.content)
        .map((n: any) => nodeToMarkdown(n, opts))
        .join("") || "";
      return "> " + quote.replace(/\n/g, "\n> ");
    }
    case "code_block": {
      const codeText = nodeTextOf(node);
      let fence = "```";
      while (codeText.includes(fence)) {
        fence += "`";
      }
      return fence + "\n" + codeText + "\n" + fence + "\n\n";
    }
    case "bullet_list":
      return (
        contentToArray(node.content)
          .map((item: any) => {
            const itemContent = contentToArray(item.content)
              .map((n: any) => nodeToMarkdown(n, opts))
              .join("") || "";
            return "- " + itemContent.replace(/\n\n/g, "\n");
          })
          .join("\n") + "\n\n"
      );
    case "ordered_list":
      return (
        contentToArray(node.content)
          .map((item: any, index: number) => {
            const itemContent = contentToArray(item.content)
              .map((n: any) => nodeToMarkdown(n, opts))
              .join("") || "";
            return index + 1 + ". " + itemContent.replace(/\n\n/g, "\n");
          })
          .join("\n") + "\n\n"
      );
    case "horizontal_rule":
      return "---\n\n";
    case "page": {
      // Paged-mode wrapper node. Just render its children; the page break
      // is implicit between pages in the source document, no need to add
      // a `---` separator here (that would create spurious horizontal rules
      // in the exported .md).
      return (
        contentToArray(node.content)
          .map((n: any) => nodeToMarkdown(n, opts))
          .join("") + "\n"
      );
    }
    case "list_item": {
      // Top-level list item (e.g. used by bullet_list/ordered_list). Render
      // its children inline so they sit on the same line as the marker.
      return (
        contentToArray(node.content)
          .map((n: any) => nodeToMarkdown(n, opts))
          .join("")
          .replace(/^\n+|\n+$/g, "")
          .replace(/\n\n+/g, "\n") + "\n"
      );
    }
    case "image":
      return imageMarkdownOf(node, opts) + "\n\n";
    case "figure": {
      // The photo attrs sit on the figure node itself and its content is the
      // caption (saved shape and live shape alike). Without this case a figure
      // simply vanished from the exported .md: the fallback below recognises
      // only the live shape.
      const img = imageMarkdownOf(node, opts);
      const caption = contentToArray(node.content)
        .map((n: any) => inlineToMarkdown(n, opts))
        .join("")
        .trim();
      return caption ? `${img}\n\n${caption}\n\n` : `${img}\n\n`;
    }
    case "shape":
      // A drawn shape has no text and Markdown has no drawing: it leaves NOTHING,
      // deliberately. The fallback below would turn it into an empty paragraph,
      // and a blank line nobody asked for is worse than a silence.
      return "";
    default:
      if (node.isBlock) {
        return nodeToMarkdown({ ...node, type: { name: "paragraph" } }, opts);
      }
      return "";
  }
}

function inlineToMarkdown(node: any, opts: MarkdownRewriteOptions = {}): string {
  if (node && (node.isBlock || getNodeType(node) === "paragraph")) {
    // Block-level node inside a paragraph (unusual but possible if
    // the document has nested paragraphs from a previous bug or import).
    // Recurse into its children to find inline content.
    const sub = node.content;
    if (sub && typeof sub.forEach === "function") {
      const kids: any[] = [];
      sub.forEach((c: any) => kids.push(c));
      return kids.map((k) => inlineToMarkdown(k, opts)).join("");
    }
    if (Array.isArray(sub)) {
      return sub.map((k: any) => inlineToMarkdown(k, opts)).join("");
    }
    return "";
  }
  if (getNodeType(node) === "text") {
    let text = node.text || "";
    if (node.marks) {
      for (const mark of node.marks) {
        switch (getNodeType(mark)) {
          case "strong":
            text = "**" + text + "**";
            break;
          case "em":
            text = "*" + text + "*";
            break;
          case "code":
            text = "`" + text.replace(/`/g, "\u200b`") + "`";
            break;
          case "strikethrough":
            text = "~~" + text + "~~";
            break;
          case "underline":
            text = "<u>" + text + "</u>";
            break;
          case "subscript":
            text = "<sub>" + text + "</sub>";
            break;
          case "superscript":
            text = "<sup>" + text + "</sup>";
            break;
          case "link": {
            const href: string = mark.attrs?.href || "";
            if (opts.linkPathFor && href) {
              const resolved = opts.linkPathFor(href);
              if (resolved !== null && resolved !== undefined) {
                // If resolved starts with "[[", emit as wikilink (no [text])
                if (resolved.startsWith("[[")) {
                  text = resolved;
                  break;
                }
                text = "[" + text + "](" + resolved + ")";
                break;
              }
            }
            text = "[" + text + "](" + href + ")";
            break;
          }
        }
      }
    }
    return text;
  }
  // Inline image: not technically inline in ProseMirror (image is a leaf
  // node), but it can appear inside a paragraph. Emit markdown syntax.
  if (getNodeType(node) === "image") {
    return imageMarkdownOf(node, opts);
  }
  return "";
}

export function fromMarkdown(markdown: string): any {
  const preprocessed = preprocessOcrAiOutput(markdown);
  const lines = preprocessed.split("\n");
  const content: any[] = [];
  let i = 0;
  let pendingPageBreak = false;

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith("#")) {
      const match = line.match(/^(#{1,6})\s+(.*)/);
      if (match) {
        content.push({
          type: "heading",
          attrs: { level: match[1].length, pageBreakBefore: pendingPageBreak },
          content: [{ type: "text", text: match[2] }],
        });
        pendingPageBreak = false;
        i++;
        continue;
      }
    }

    if (line.startsWith(">")) {
      const quoteLines = [line.substring(1).trim()];
      i++;
      while (i < lines.length && lines[i].startsWith(">")) {
        quoteLines.push(lines[i].substring(1).trim());
        i++;
      }
      content.push({
        type: "blockquote",
        content: [
          {
            type: "paragraph",
            attrs: { pageBreakBefore: pendingPageBreak },
            content: [{ type: "text", text: quoteLines.join(" ") }],
          },
        ],
      });
      pendingPageBreak = false;
      continue;
    }

    if (line.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      content.push({
        type: "code_block",
        attrs: { pageBreakBefore: pendingPageBreak },
        content: [{ type: "text", text: codeLines.join("\n") }],
      });
      pendingPageBreak = false;
      i++;
      continue;
    }

    if (line.startsWith("|") && line.includes("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].startsWith("|") && lines[i].includes("|")) {
        tableLines.push(lines[i]);
        i++;
      }
      const tableNode = parseMarkdownTable(tableLines, pendingPageBreak);
      if (tableNode) {
        content.push(tableNode);
      }
      pendingPageBreak = false;
      continue;
    }

    if (line.match(/^[-*]\s+/)) {
      const { items, next } = parseListItems(lines, i, /^[-*]\s+/);
      if (pendingPageBreak && items.length > 0) {
        items[0].attrs = { ...(items[0].attrs || {}), pageBreakBefore: true };
        pendingPageBreak = false;
      }
      content.push({ type: "bullet_list", content: items });
      i = next;
      continue;
    }

    if (line.match(/^\d+\.\s+/)) {
      const { items, next } = parseListItems(lines, i, /^\d+\.\s+/);
      if (pendingPageBreak && items.length > 0) {
        items[0].attrs = { ...(items[0].attrs || {}), pageBreakBefore: true };
        pendingPageBreak = false;
      }
      content.push({
        type: "ordered_list",
        attrs: { order: 1 },
        content: items,
      });
      i = next;
      continue;
    }

    if (line === "---" || line === "***") {
      pendingPageBreak = true;
      i++;
      continue;
    }

    if (line.trim() === "") {
      i++;
      continue;
    }

    content.push({
      type: "paragraph",
      attrs: { pageBreakBefore: pendingPageBreak },
      content: parseInlineMarkdown(line),
    });
    pendingPageBreak = false;
    i++;
  }

  return {
    type: "doc",
    content: content.length > 0 ? content : [{ type: "paragraph" }],
  };
}

function preprocessOcrAiOutput(text: string): string {
  let result = text;

  result = result.replace(/<div[^>]*>/gi, "");
  result = result.replace(/<\/div>/gi, "\n");

  result = result.replace(/<br\s*\/?>/gi, "\n");
  result = result.replace(/<hr\s*\/?>/gi, "\n\n");

  result = result.replace(/<center>/gi, "");
  result = result.replace(/<\/center>/gi, "");

  result = result.replace(/<i>(.*?)<\/i>/gi, "*$1*");
  result = result.replace(/<b>(.*?)<\/b>/gi, "**$1**");
  result = result.replace(/<strong>(.*?)<\/strong>/gi, "**$1**");
  result = result.replace(/<em>(.*?)<\/em>/gi, "*$1*");
  result = result.replace(/<u>(.*?)<\/u>/gi, "$1");

  result = result.replace(/<sup>(.*?)<\/sup>/gi, "$1");
  result = result.replace(/<sub>(.*?)<\/sub>/gi, "$1");

  result = result.replace(/\$([^$]+)\$/g, "`$1`");

  result = result.replace(/<span[^>]*>/gi, "");
  result = result.replace(/<\/span>/gi, "");

  result = result.replace(/<p[^>]*>/gi, "");
  result = result.replace(/<\/p>/gi, "\n");

  result = convertHtmlTablesToMarkdown(result);

  result = result.replace(/<[^>]+>/g, "");

  // Le righe separatore non sono tutte da buttare: `---` e `***` sono i
  // salti di pagina dell'import, e dentro un blocco di codice vanno lasciate
  // stare tutte. Le altre (per esempio `----` o `___`) restano rimosse.
  const righe = result.split("\n");
  const filtrate: string[] = [];
  let inCodeFence = false;
  for (const riga of righe) {
    if (riga.startsWith("```")) {
      inCodeFence = !inCodeFence;
      filtrate.push(riga);
      continue;
    }
    if (!inCodeFence && /^[-*_]{3,}$/.test(riga) && riga !== "---" && riga !== "***") continue;
    filtrate.push(riga);
  }
  result = filtrate.join("\n");

  result = result.replace(/\n{3,}/g, "\n\n");

  return result;
}

function convertHtmlTablesToMarkdown(html: string): string {
  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  return html.replace(tableRegex, (_match, tableContent: string) => {
    const rows: string[][] = [];

    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRegex.exec(tableContent)) !== null) {
      const cells: string[] = [];
      const cellRegex = /<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(trMatch[1])) !== null) {
        let cellText = cellMatch[1]
          .replace(/<br\s*\/?>/gi, " ")
          .replace(/<[^>]+>/g, "")
          .replace(/\s+/g, " ")
          .trim();
        if (cellText.includes("|")) {
          cellText = cellText.replace(/\|/g, "\\|");
        }
        cells.push(cellText);
      }
      if (cells.length > 0) {
        rows.push(cells);
      }
    }

    if (rows.length === 0) return "";

    const maxCols = Math.max(...rows.map((r) => r.length));
    for (const row of rows) {
      while (row.length < maxCols) {
        row.push("");
      }
    }

    const colWidths: number[] = [];
    for (let c = 0; c < maxCols; c++) {
      colWidths.push(
        Math.max(3, ...rows.map((r) => r[c].length)),
      );
    }

    let md = "";
    const headerRow = rows[0];
    md += "| " + headerRow.map((c, i) => c.padEnd(colWidths[i])).join(" | ") + " |\n";
    md += "| " + colWidths.map((w) => "-".repeat(w)).join(" | ") + " |\n";

    for (let r = 1; r < rows.length; r++) {
      md +=
        "| " +
        rows[r].map((c, i) => c.padEnd(colWidths[i])).join(" | ") +
        " |\n";
    }

    return md;
  });
}

/**
 * Collect the list items of a consecutive run of list lines starting at
 * lines[i]. Each matching line becomes a list_item holding one paragraph.
 * Returns the items and the index of the first line after the run. Shared
 * by the bullet and ordered list branches of fromMarkdown.
 */
function parseListItems(
  lines: string[],
  i: number,
  marker: RegExp
): { items: any[]; next: number } {
  const items: any[] = [];
  while (i < lines.length && lines[i].match(marker)) {
    const text = lines[i].replace(marker, "");
    items.push({
      type: "list_item",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    });
    i++;
  }
  return { items, next: i };
}

function parseMarkdownTable(lines: string[], pageBreak: boolean): any | null {
  if (lines.length < 2) return null;

  const headerCells = parseTableRow(lines[0]);
  if (headerCells.length === 0) return null;

  const isSeparator = (s: string) => /^[\s|:-]+$/.test(s) && s.includes("-");
  let dataStart = 1;
  if (lines.length > 1 && isSeparator(lines[1])) {
    dataStart = 2;
  }

  const rows: any[] = [];
  for (let c = 0; c < headerCells.length; c++) {
    rows.push({
      type: "table_cell",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: headerCells[c], marks: [{ type: "strong" }] }],
        },
      ],
    });
  }

  const dataRows: any[] = [];
  for (let r = dataStart; r < lines.length; r++) {
    const cells = parseTableRow(lines[r]);
    const rowCells: any[] = [];
    for (let c = 0; c < headerCells.length; c++) {
      const text = cells[c] || "";
      rowCells.push({
        type: "table_cell",
        content: [
          {
            type: "paragraph",
            content: text ? [{ type: "text", text }] : [],
          },
        ],
      });
    }
    dataRows.push({ type: "table_row", content: rowCells });
  }

  return {
    type: "table",
    attrs: { pageBreakBefore: pageBreak },
    content: [
      { type: "table_row", content: rows },
      ...dataRows,
    ],
  };
}

function parseTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.substring(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.substring(0, trimmed.length - 1);
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i++;
    } else if (ch === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseInlineMarkdown(text: string): any[] {
  const result: any[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    const strongMatch = remaining.match(/^\*\*(.+?)\*\*/);
    const emMatch = remaining.match(/^\*(.+?)\*/);
    const codeMatch = remaining.match(/^`(.+?)`/);
    const imageMatch = remaining.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/);

    if (strongMatch) {
      result.push({
        type: "text",
        text: strongMatch[1],
        marks: [{ type: "strong" }],
      });
      remaining = remaining.substring(strongMatch[0].length);
    } else if (emMatch) {
      result.push({ type: "text", text: emMatch[1], marks: [{ type: "em" }] });
      remaining = remaining.substring(emMatch[0].length);
    } else if (codeMatch) {
      result.push({
        type: "text",
        text: codeMatch[1],
        marks: [{ type: "code" }],
      });
      remaining = remaining.substring(codeMatch[0].length);
    } else if (imageMatch) {
      result.push({
        type: "image",
        attrs: {
          src: imageMatch[2],
          alt: imageMatch[1] || "",
          title: imageMatch[3] || "",
          width: null,
          height: null,
          align: "center",
          wrap: "overlap",
          rotation: 0,
          flipH: false,
          flipV: false,
          aspectLocked: true,
        },
      });
      remaining = remaining.substring(imageMatch[0].length);
    } else {
      const nextSpecial = remaining.search(/\*\*|\*|`|!\[/);
      if (nextSpecial === -1) {
        if (remaining.trim()) {
          result.push({ type: "text", text: remaining });
        }
        break;
      } else if (nextSpecial === 0) {
        result.push({ type: "text", text: remaining[0] });
        remaining = remaining.substring(1);
      } else {
        result.push({
          type: "text",
          text: remaining.substring(0, nextSpecial),
        });
        remaining = remaining.substring(nextSpecial);
      }
    }
  }

  return result.length > 0 ? result : [{ type: "text", text: "" }];
}
