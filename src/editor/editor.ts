import { EditorState, Plugin, PluginKey, AllSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import {
  Schema,
  DOMParser as ProseMirrorDOMParser,
  NodeSpec,
  MarkSpec,
  type DOMOutputSpec,
  type NodeType,
  type MarkType,
  type Node as PMNode,
} from "prosemirror-model";
import { schema as basicSchema } from "prosemirror-schema-basic";
import { history, undo, redo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { baseKeymap } from "prosemirror-commands";
import { splitListItem, sinkListItem, liftListItem } from "prosemirror-schema-list";
import { tableNodes, tableEditing } from "prosemirror-tables";
import "prosemirror-tables/style/tables.css";
import { createTrailingBlockPlugin } from "./trailing-block";
import { createRowHeightPlugin } from "./row-height";
import { createTableColumnsPlugin } from "./table-columns";
import { createTableNumberingPlugin } from "./table-numbering";
import { createTableFormulasPlugin } from "./table-formulas-plugin";
import { cellPaddingOf, cellPaddingVars } from "./table-padding";
import { parseSpacingPt } from "./paragraph-spacing";
import { parseIndentCm } from "./paragraph-indent";
import { formatTabStops, parseTabStops, protectTabs, restoreTabCharacters, tabCommand } from "./paragraph-tabs";
import { createTabStopsPlugin } from "./paragraph-tabs-view";
import { applyFormattingMarks, createFormattingMarksPlugin } from "./formatting-marks";
import { TableWidthView, columnPercents, columnWeights, round2 } from "./table-widths";
import { selectionHighlightPlugin } from "./selection-highlight";
import { chunkDecorationsPlugin } from "./chunk-decorations";
import { pageBreakPlugin } from "./page-break-widget";
import { suggestionsMarkerPlugin } from "./suggestions-marker-plugin";
import { findReplacePlugin } from "./find-replace";
import { createCassiePaginationPlugin } from "./pagination-cassie-plugin";
import { createPageDecorLayerPlugin } from "./page-decor-layer";
import { createDropCapPlugin } from "./pagination-cassie";
import { linkPopoverPlugin, openLinkPopover } from "./link-plugin";
import { createImageDropPlugin, createImagePastePlugin } from "./image-drop-plugin";
import { ImageNodeView } from "./image-node-view";
import { FigureNodeView } from "./figure-node-view";
import { IMAGE_STYLE_ATTRS, OPACITY_ATTR, STYLED_BOX_NODE_SPEC, FIGURE_NODE_SPEC, imageStyleGetDOM, imageStyleToDOM, FREE_LAYOUT_ATTRS, CAPTION_STYLE_ATTRS, captionMemoryGetDOM, captionMemoryToDOM } from "./enriched-schema";
import { FIELD_NODE_SPEC } from "./field-node";
import { DEFAULT_DROP_CAP_GAP_CM, DROP_CAP_MAX_LINES, DROP_CAP_MIN_LINES } from "./drop-cap";
import { freeLayoutGetDOM, freeLayoutToDOM } from "./free-layout";
import { StyledBoxNodeView } from "./box-node-view";
import { SHAPE_NODE_SPEC } from "./shape-node";
import { ShapeNodeView } from "./shape-node-view";
import {
  BORDER_SIDE_CSS,
  BORDER_SIDE_DATA,
  cssBorder,
  type BorderSide,
} from "./table-borders";
import { BUBBLE_NODE_SPEC } from "./bubble-node";
import { BubbleNodeView } from "./bubble-node-view";
import { createAtomicElementGuardPlugin, transformStyleOf } from "./element-view";
import { createFreeLayoutPlugin, createElementTypeGuardPlugin } from "./free-layout-plugin";
import { isWrapping, textConditionFromMarker, textConditionMarker, textConditionOf } from "./element-condition";
import { computeImageCss, normalizeImageStyle } from "./image-style";
import { floatGapPx } from "./text-obstacles";
import { syncSecondaryToolbar } from "./toolbar";
import { initPagedMode, getCassieMode, getCassiePagedMode, setCassiePagedMode } from "./pagination-state";

// ============================================================================
// Custom Schema — Extended for full rich text editing
// ============================================================================

/** E1: the spacing pair as markup (data attributes + the CSS variables). */
function spacingFromDom(el: HTMLElement): { spaceBefore: number | null; spaceAfter: number | null } {
  return {
    spaceBefore: parseSpacingPt(el.getAttribute("data-space-before")),
    spaceAfter: parseSpacingPt(el.getAttribute("data-space-after")),
  };
}

function spacingMarkup(
  node: { attrs: Record<string, unknown> },
  attrs: Record<string, string>,
  styles: string[],
): void {
  if (node.attrs.spaceBefore != null) {
    attrs["data-space-before"] = String(node.attrs.spaceBefore);
    styles.push(`--aw-sb: ${node.attrs.spaceBefore}pt`);
  }
  if (node.attrs.spaceAfter != null) {
    attrs["data-space-after"] = String(node.attrs.spaceAfter);
    styles.push(`--aw-sa: ${node.attrs.spaceAfter}pt`);
  }
}

/** E2: the indent trio as markup (data attributes + the CSS variables). */
function indentFromDom(el: HTMLElement): Record<string, number | null> {
  return {
    indentLeft: parseIndentCm(el.getAttribute("data-indent-left")),
    indentRight: parseIndentCm(el.getAttribute("data-indent-right")),
    indentFirst: parseIndentCm(el.getAttribute("data-indent-first")),
  };
}

function indentMarkup(
  node: { attrs: Record<string, unknown> },
  attrs: Record<string, string>,
  styles: string[],
): void {
  const pairs: Array<[string, string, string]> = [
    ["indentLeft", "data-indent-left", "--aw-il"],
    ["indentRight", "data-indent-right", "--aw-ir"],
    ["indentFirst", "data-indent-first", "--aw-if"],
  ];
  for (const [attr, data, variable] of pairs) {
    if (node.attrs[attr] != null) {
      attrs[data] = String(node.attrs[attr]);
      styles.push(`${variable}: ${node.attrs[attr]}cm`);
    }
  }
}

/** E3: the tab stops as markup (the canonical `<cm><l|c|r|d><leader?>;…` string). */
function tabStopsFromDom(el: HTMLElement): { tabStops: string | null } {
  const raw = el.getAttribute("data-tab-stops");
  return { tabStops: formatTabStops(parseTabStops(raw)) };
}

/** E7: the drop cap, read from the markup (HTML export, paste). */
export function dropCapFromDom(dom: HTMLElement): { dropCapLines: number | null; dropCapGap: number | null } {
  const rawLines = dom.getAttribute("data-drop-cap-lines");
  const rawGap = dom.getAttribute("data-drop-cap-gap");
  const lines = rawLines === null || rawLines.trim() === "" ? NaN : Number(rawLines);
  const gap = rawGap === null || rawGap.trim() === "" ? NaN : Number(rawGap);
  return {
    dropCapLines: Number.isFinite(lines) && lines >= DROP_CAP_MIN_LINES
      ? Math.min(DROP_CAP_MAX_LINES, Math.round(lines))
      : null,
    dropCapGap: Number.isFinite(gap) && gap >= 0 ? gap : null,
  };
}

/** E7: the drop cap, written into the markup (HTML export, D10). */
export function dropCapMarkup(node: { attrs: Record<string, unknown> }, attrs: Record<string, string>): void {
  const lines = Number(node.attrs.dropCapLines);
  if (!Number.isFinite(lines) || lines < DROP_CAP_MIN_LINES) return;
  attrs["data-drop-cap-lines"] = String(Math.min(DROP_CAP_MAX_LINES, Math.round(lines)));
  const rawGap = node.attrs.dropCapGap;
  const gap = rawGap == null || String(rawGap).trim() === "" ? DEFAULT_DROP_CAP_GAP_CM : Number(rawGap);
  if (Number.isFinite(gap) && gap >= 0) attrs["data-drop-cap-gap"] = String(gap);
}

function tabStopsMarkup(
  node: { attrs: Record<string, unknown> },
  attrs: Record<string, string>,
): void {
  const value = typeof node.attrs.tabStops === "string" ? node.attrs.tabStops : null;
  if (value) attrs["data-tab-stops"] = value;
}

const paragraphWithPageBreak: NodeSpec = {
  content: "inline*",
  group: "block",
  attrs: {
    align: { default: "left" },
    // E1: the Word spacing pair, in pt. null = the stylesheet's own rhythm;
    // a number is the block's margin (the engine's Math.max model, like CSS).
    spaceBefore: { default: null },
    spaceAfter: { default: null },
    // E2: the Word indent trio, in cm. null = none; the first line is signed
    // (negative = hanging). The calculator shortens the lines by these numbers.
    indentLeft: { default: null },
    indentRight: { default: null },
    indentFirst: { default: null },
    // E3: the Word tab stops, in canonical form (`6c;12r.;16d`). null = none of
    // its own: past the last stop a tab follows the 1.25 cm grid. The tab
    // CHARACTER travels as a `\t` in the text (Word's `<w:tab/>`).
    tabStops: { default: null },
    // The Word spacing (a multiple of the font's NATURAL line). null = the
    // stylesheet's own rhythm; a value rides as --aw-lh and the CSS multiplies
    // it by --aw-natural, the natural line the metrics probe keeps current.
    lineHeight: { default: null },
    pageBreakBefore: { default: false },
    // The title above a table and the note below it: a paragraph like any other,
    // so it moves with the text, exports as text and is measured as text. The
    // value says which of the two it is ("title" | "note"); everything else about
    // it (font, colour) comes from the stylesheet, as the figure's caption does.
    tableCaption: { default: null },
    // E7: the drop cap, as Word has it — how many lines the first letter is
    // tall (null = none) and how far it sits from the text (cm, null = 0.2).
    // The letter is a decoration, not a node: nothing is inserted into the text.
    dropCapLines: { default: null },
    dropCapGap: { default: null },
    // No depth attribute here: the text sits on ONE fixed level for the whole
    // document (contract §3.1, revised 2026-09-07). A per-paragraph number was
    // the design that failed the review - it put a new attribute on the most
    // used node in the program to drive a control nobody could use.
  },
  parseDOM: [
    {
      tag: "p",
      getAttrs: (dom: HTMLElement) => ({
        align: dom.getAttribute("data-align") || dom.style.textAlign || "left",
        lineHeight:
          dom.getAttribute("data-line-height") ||
          dom.style.lineHeight ||
          null,
        spaceBefore: parseSpacingPt(dom.getAttribute("data-space-before")),
        spaceAfter: parseSpacingPt(dom.getAttribute("data-space-after")),
        ...indentFromDom(dom),
        ...tabStopsFromDom(dom),
        pageBreakBefore: dom.classList.contains("page-break-before"),
        tableCaption: dom.getAttribute("data-table-caption") || null,
        ...dropCapFromDom(dom),
      }),
    },
  ],
  toDOM(node) {
    const attrs: Record<string, string> = {
      "data-align": node.attrs.align as string,
    };
    // The spacing travels WITH the paragraph (inline variable): the print
    // sheet and the HTML export serialize this same toDOM, so the paper reads
    // the same number without a probe of its own. The natural line it is
    // multiplied by comes from the host (--aw-natural), serialized too.
    const styles: string[] = [];
    if (node.attrs.lineHeight != null && node.attrs.lineHeight !== "") {
      attrs["data-line-height"] = String(node.attrs.lineHeight);
      styles.push(`--aw-lh: ${node.attrs.lineHeight}`);
    }
    spacingMarkup(node, attrs, styles);
    indentMarkup(node, attrs, styles);
    tabStopsMarkup(node, attrs);
    if (styles.length) attrs.style = styles.join("; ");
    if (node.attrs.pageBreakBefore) {
      attrs.class = "page-break-before";
    }
    if (node.attrs.tableCaption) {
      attrs["data-table-caption"] = node.attrs.tableCaption as string;
    }
    dropCapMarkup(node, attrs);
    return ["p", attrs, 0];
  },
};

const headingSpec: NodeSpec = {
  content: "inline*",
  group: "block",
  defining: true,
  attrs: {
    level: { default: 1 },
    align: { default: "left" },
    // Same contract as the paragraph: null keeps the heading's own CSS line.
    lineHeight: { default: null },
    spaceBefore: { default: null },
    spaceAfter: { default: null },
    indentLeft: { default: null },
    indentRight: { default: null },
    indentFirst: { default: null },
    tabStops: { default: null },
    // E7: same contract as the paragraph (a chapter opening can drop a cap).
    dropCapLines: { default: null },
    dropCapGap: { default: null },
  },
  parseDOM: [
    {
      tag: "h1.title",
      getAttrs: (node) => {
        const el = node as HTMLElement;
        const styleAlign = (el.style?.textAlign || "").trim();
        return { level: 1, align: styleAlign || "center", lineHeight: el.getAttribute("data-line-height") || null, ...spacingFromDom(el), ...indentFromDom(el), ...tabStopsFromDom(el), ...dropCapFromDom(el) };
      },
    },
    {
      tag: "h1",
      getAttrs: (node) => {
        const el = node as HTMLElement;
        const styleAlign = (el.style?.textAlign || "").trim();
        return { level: 1, align: styleAlign || "left", lineHeight: el.getAttribute("data-line-height") || null, ...spacingFromDom(el), ...indentFromDom(el), ...tabStopsFromDom(el), ...dropCapFromDom(el) };
      },
    },
    {
      tag: "h2",
      getAttrs: (node) => {
        const el = node as HTMLElement;
        const styleAlign = (el.style?.textAlign || "").trim();
        return { level: 2, align: styleAlign || "left", lineHeight: el.getAttribute("data-line-height") || null, ...spacingFromDom(el), ...indentFromDom(el), ...tabStopsFromDom(el), ...dropCapFromDom(el) };
      },
    },
    {
      tag: "h3",
      getAttrs: (node) => {
        const el = node as HTMLElement;
        const styleAlign = (el.style?.textAlign || "").trim();
        return { level: 3, align: styleAlign || "left", lineHeight: el.getAttribute("data-line-height") || null, ...spacingFromDom(el), ...indentFromDom(el), ...tabStopsFromDom(el), ...dropCapFromDom(el) };
      },
    },
    {
      tag: "h4",
      getAttrs: (node) => {
        const el = node as HTMLElement;
        const styleAlign = (el.style?.textAlign || "").trim();
        return { level: 4, align: styleAlign || "left", lineHeight: el.getAttribute("data-line-height") || null, ...spacingFromDom(el), ...indentFromDom(el), ...tabStopsFromDom(el), ...dropCapFromDom(el) };
      },
    },
    {
      tag: "h5",
      getAttrs: (node) => {
        const el = node as HTMLElement;
        const styleAlign = (el.style?.textAlign || "").trim();
        return { level: 5, align: styleAlign || "left", lineHeight: el.getAttribute("data-line-height") || null, ...spacingFromDom(el), ...indentFromDom(el), ...tabStopsFromDom(el), ...dropCapFromDom(el) };
      },
    },
    {
      tag: "h6",
      getAttrs: (node) => {
        const el = node as HTMLElement;
        const styleAlign = (el.style?.textAlign || "").trim();
        return { level: 6, align: styleAlign || "left", lineHeight: el.getAttribute("data-line-height") || null, ...spacingFromDom(el), ...indentFromDom(el), ...tabStopsFromDom(el), ...dropCapFromDom(el) };
      },
    },
  ],
  toDOM(node) {
    const headingTag = `h${node.attrs.level}`;
    const attrs: Record<string, string> = {
      "data-align": node.attrs.align as string,
    };
    const styles: string[] = [];
    if (node.attrs.align === "center") {
      styles.push("text-align: center");
    }
    if (node.attrs.lineHeight != null && node.attrs.lineHeight !== "") {
      attrs["data-line-height"] = String(node.attrs.lineHeight);
      styles.push(`--aw-lh: ${node.attrs.lineHeight}`);
    }
    spacingMarkup(node, attrs, styles);
    indentMarkup(node, attrs, styles);
    tabStopsMarkup(node, attrs);
    if (styles.length) attrs.style = styles.join("; ");
    if (node.attrs.level === 1 && node.attrs.align === "center") {
      attrs.class = "title";
    }
    dropCapMarkup(node, attrs);
    return [headingTag, attrs, 0];
  },
};

const listItemSpec: NodeSpec = {
  content: "paragraph block*",
  defining: true,
  parseDOM: [{ tag: "li" }],
  toDOM() {
    return ["li", 0];
  },
};

const bulletListSpec: NodeSpec = {
  content: "list_item+",
  group: "block",
  parseDOM: [{ tag: "ul" }],
  toDOM() {
    return ["ul", 0];
  },
};

const orderedListSpec: NodeSpec = {
  content: "list_item+",
  group: "block",
  attrs: {
    order: { default: 1 },
  },
  parseDOM: [
    {
      tag: "ol",
      getAttrs: (dom: HTMLElement) => {
        const start = dom.getAttribute("start");
        return {
          order: start ? parseInt(start, 10) : 1,
        };
      },
    },
  ],
  toDOM(node) {
    const attrs: Record<string, string> = {};
    if (node.attrs.order !== 1) {
      attrs.start = String(node.attrs.order);
    }
    return ["ol", attrs, 0];
  },
};

const blockquoteSpec: NodeSpec = {
  content: "block+",
  group: "block",
  defining: true,
  parseDOM: [{ tag: "blockquote" }],
  toDOM() {
    return ["blockquote", 0];
  },
};

const codeBlockSpec: NodeSpec = {
  content: "text*",
  marks: "",
  group: "block",
  code: true,
  defining: true,
  attrs: {
    language: { default: "" },
  },
  parseDOM: [
    {
      tag: "pre",
      preserveWhitespace: "full",
      getAttrs: (dom: HTMLElement) => ({
        language: dom.getAttribute("data-language") || "",
      }),
    },
  ],
  toDOM(node) {
    const attrs: Record<string, string> = {
      "data-language": node.attrs.language as string,
    };
    return ["pre", attrs, ["code", 0]];
  },
};

const imageSpec: NodeSpec = {
  inline: false,
  group: "block",
  selectable: true,
  attrs: {
    src: { default: "" },
    alt: { default: "" },
    title: { default: "" },
    width: { default: null },
    height: { default: null },
    align: { default: "center" },
    // Contract §2.10: wrapping is the born-default; the user changes it.
    wrap: { default: "wrapped" },
    rotation: { default: 0 },
    flipH: { default: false },
    flipV: { default: false },
    aspectLocked: { default: true },
    // Phase 1 (enrichment) style attrs — dialect + logic in enriched-schema.ts
    ...IMAGE_STYLE_ATTRS,
    // Caption settings and hidden caption text: the image is a bare image, but
    // remembers what the caption looked like while it is hidden.
    ...CAPTION_STYLE_ATTRS,
    captionMemory: { default: "" },
    // U1: opacity is shared by every element.
    ...OPACITY_ATTR,
    // F3.a: depth + free position (dialect + rules in free-layout.ts).
    ...FREE_LAYOUT_ATTRS,
  },
  parseDOM: [
    {
      tag: "img[src]",
      getAttrs: (dom: HTMLElement | string) => {
        if (typeof dom === "string") return false;
        const w = dom.getAttribute("width");
        const h = dom.getAttribute("height");
        return {
          src: dom.getAttribute("src") || "",
          alt: dom.getAttribute("alt") || "",
          title: dom.getAttribute("title") || "",
          width: w ? parseInt(w, 10) || null : null,
          height: h ? parseInt(h, 10) || null : null,
          align: dom.getAttribute("data-align") || "center",
          wrap: textConditionFromMarker(dom.getAttribute("data-wrap")),
          rotation: parseFloat(dom.getAttribute("data-rotation") || "0") || 0,
          flipH: dom.hasAttribute("data-flip-h"),
          flipV: dom.hasAttribute("data-flip-v"),
          aspectLocked: !dom.hasAttribute("data-aspect-unlocked"),
          ...imageStyleGetDOM(dom),
          ...captionMemoryGetDOM(dom),
          ...freeLayoutGetDOM(dom),
        };
      },
    },
  ],
  toDOM(node) {
    const attrs: Record<string, string> = {
      src: node.attrs.src as string,
      alt: node.attrs.alt as string,
    };
    if (node.attrs.title) attrs.title = node.attrs.title as string;
    if (node.attrs.width) attrs.width = String(node.attrs.width);
    if (node.attrs.height) attrs.height = String(node.attrs.height);
    attrs["data-align"] = node.attrs.align as string;
    const wrapMarker = textConditionMarker(textConditionOf(node));
    if (wrapMarker !== null) attrs["data-wrap"] = wrapMarker;
    // Free-layout markers (F3.a).
    Object.assign(attrs, freeLayoutToDOM(node));
    if (node.attrs.rotation) attrs["data-rotation"] = String(node.attrs.rotation);
    if (node.attrs.flipH) attrs["data-flip-h"] = "";
    if (node.attrs.flipV) attrs["data-flip-v"] = "";
    if (!node.attrs.aspectLocked) attrs["data-aspect-unlocked"] = "";
    Object.assign(attrs, imageStyleToDOM(node));
    Object.assign(attrs, captionMemoryToDOM(node.attrs as Record<string, unknown>));
    // T1.4, D10 rule 1: the frame and the shadow must travel with the image,
    // or print and the exported HTML would lose them. The editor draws the
    // frame as an `outline` (it takes no room), so the export does too.
    const style = normalizeImageStyle(node.attrs as Record<string, unknown>);
    const css = computeImageCss(style);
    // Exempt from the generic `.ProseMirror img` decoration (4px radius, 1px
    // transparent border) and from its max-height cap, exactly like the
    // editor's own wrapper does; the chosen radius is written even when 0.
    const styleParts: string[] = [
      `border-radius: ${style.cornerRadius}px`,
      "border: 0",
      "max-height: none",
    ];
    if (css.border) {
      styleParts.push(`outline: ${css.border}`);
      styleParts.push("outline-offset: 0px");
    }
    if (css.boxShadow) styleParts.push(`box-shadow: ${css.boxShadow}`);
    const opacity = Number(node.attrs.opacity);
    if (isFinite(opacity) && opacity < 100) styleParts.push(`opacity: ${Math.max(0, opacity) / 100}`);
    // U5/U6, D10 rule 1: rotation and mirroring travel inline, so the printed
    // sheet and the exported HTML rotate like the editor does (the box has
    // done this since U5; the image carried only the markers until now).
    const transform = transformStyleOf(node.attrs as Record<string, unknown>);
    if (transform) styleParts.push(`transform: ${transform}`);
    const align = String(node.attrs.align ?? "center");
    if (isWrapping(textConditionOf(node)) && (align === "left" || align === "right") && !node.attrs.free) {
      // Self-contained float: the exported HTML has no stylesheet, so the
      // float and its air (frame and shadow included) travel inline. The air is
      // the same number the node views paint and the page counter adds up.
      const gap = floatGapPx(node.attrs as Record<string, unknown>, node.type.name);
      styleParts.push(`float: ${align}`);
      styleParts.push(`${align === "left" ? "margin-right" : "margin-left"}: ${gap}px`);
      styleParts.push("margin-top: 0");
      styleParts.push("margin-bottom: 0");
    }
    if (styleParts.length) attrs.style = styleParts.join("; ");
    return ["img", attrs];
  },
};

const underlineMark: MarkSpec = {
  parseDOM: [
    { tag: "u" },
    { style: "text-decoration=underline" },
  ],
  toDOM() {
    return ["u", 0];
  },
};

const strikethroughMark: MarkSpec = {
  parseDOM: [
    { tag: "s" },
    { tag: "del" },
    { tag: "strike" },
    { style: "text-decoration=line-through" },
  ],
  toDOM() {
    return ["s", 0];
  },
};

const subscriptMark: MarkSpec = {
  parseDOM: [{ tag: "sub" }],
  toDOM() {
    return ["sub", 0];
  },
};

const superscriptMark: MarkSpec = {
  parseDOM: [{ tag: "sup" }],
  toDOM() {
    return ["sup", 0];
  },
};

const textColorMark: MarkSpec = {
  attrs: {
    color: { default: "" },
  },
  parseDOM: [
    {
      style: "color",
      getAttrs: (value) => {
        if (!value) return false;
        const normalized = normalizeColor(value);
        if (normalized === "#000000" || normalized === "rgb(0,0,0)" || normalized === "black") return false;
        return { color: value as string };
      },
    },
  ],
  toDOM(node) {
    if (!node.attrs.color) return ["span", {}, 0];
    return ["span", { style: `color: ${node.attrs.color}` }, 0];
  },
};

function normalizeColor(value: string): string {
  const v = value.toLowerCase().trim();
  if (v === "black") return "#000000";
  const match = v.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  if (match) {
    const r = parseInt(match[1], 10);
    const g = parseInt(match[2], 10);
    const b = parseInt(match[3], 10);
    return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
  }
  return v;
}

const highlightMark: MarkSpec = {
  attrs: {
    color: { default: "#ffff00" },
  },
  parseDOM: [
    {
      tag: "span",
      getAttrs: (dom: HTMLElement) => {
        const bg = dom.style.backgroundColor;
        if (!bg) return false;
        return highlightColorFromCss(bg);
      },
    },
    {
      style: "background-color",
      getAttrs: (value) => {
        return highlightColorFromCss(value as string) || false;
      },
    },
  ],
  toDOM(node) {
    return ["span", { style: `background-color: ${node.attrs.color}` }, 0];
  },
};

/**
 * Accept a CSS background-color as an explicit highlight ONLY when it is a
 * real, visible fill. Google Docs attaches white/transparent backgrounds to
 * plain copied text; treating those as highlights painted spurious yellow
 * marks on paste (Carlo, 2026-08-26).
 */
/** `#rgb` or `#rrggbb` expanded to lowercase `#rrggbb`, or null. */
function hexColorOf(value: string): string | null {
  const match = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (!match) return null;
  const digits = match[1].length === 3 ? match[1].replace(/./g, "$&$&") : match[1];
  return `#${digits}`;
}

/** True when the hex fill is near-white (every channel above 245). */
function isNearWhiteHex(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return r > 245 && g > 245 && b > 245;
}

function highlightColorFromCss(bg: string): { color: string } | false {
  if (!bg) return false;
  const v = bg.trim().toLowerCase();
  if (!v || v === "transparent" || v === "none" || v === "inherit" || v === "initial") {
    return false;
  }
  if (v === "white") return false;
  const hex = rgbToHex(v);
  if (hex) {
    // Near-white fills are not highlights.
    if (isNearWhiteHex(hex)) return false;
    return { color: hex };
  }
  const hexColor = hexColorOf(v);
  if (hexColor) {
    if (isNearWhiteHex(hexColor)) return false;
    return { color: v };
  }
  // rgb()/rgba(): reject transparent or near-white, accept the rest as hex.
  const rgba = v.match(/rgba?\(([^)]+)\)/);
  if (rgba) {
    const parts = rgba[1].split(",").map((s) => parseFloat(s.trim()));
    const [r, g, b] = parts;
    const alpha = parts.length > 3 ? parts[3] : 1;
    if (!isFinite(alpha) || alpha < 0.05) return false;
    if (r > 245 && g > 245 && b > 245) return false;
    return { color: `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}` };
  }
  // Named colors (e.g. "yellow"): keep them as-is.
  return { color: v };
}

const fontSizeMark: MarkSpec = {
  attrs: {
    size: { default: "16px" },
  },
  parseDOM: [
    {
      style: "font-size",
      getAttrs: (value) => {
        return { size: value as string };
      },
    },
  ],
  toDOM(node) {
    return ["span", { style: `font-size: ${node.attrs.size}` }, 0];
  },
};

const fontFamilyMark: MarkSpec = {
  attrs: {
    font: { default: "" },
  },
  parseDOM: [
    {
      style: "font-family",
      getAttrs: (value) => {
        return { font: value as string };
      },
    },
  ],
  toDOM(node) {
    if (!node.attrs.font) return ["span", {}, 0];
    return ["span", { style: `font-family: ${node.attrs.font}` }, 0];
  },
};

function rgbToHex(rgb: string): string | null {
  const match = rgb.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  if (!match) return null;
  const r = parseInt(match[1], 10);
  const g = parseInt(match[2], 10);
  const b = parseInt(match[3], 10);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

// ============================================================================
// Build the Extended Schema
// ============================================================================

// Two cell attributes paint through the same `style` attribute, so both setters
// APPEND to it: the second one to run must not wipe the first (a cell with a fill
// and a vertical alignment carried only one of the two).
function appendStyle(attrs: Record<string, unknown>, declaration: string): void {
  const current = typeof attrs.style === "string" ? attrs.style : "";
  attrs.style = current ? `${current.replace(/;?\s*$/, "; ")}${declaration}` : declaration;
}

/** Add a class to a cell without losing the ones already there. */
function appendClass(attrs: Record<string, unknown>, name: string): void {
  const current = typeof attrs.class === "string" ? attrs.class.split(/\s+/).filter(Boolean) : [];
  if (!current.includes(name)) current.push(name);
  attrs.class = current.join(" ");
}

/**
 * One side of a cell's border, all four handled alike: the value is read off its
 * data attribute — which is also what the DOCX import writes — and rendered as
 * an inline border on that side only, over the stylesheet's `border` shorthand.
 * `null` is the table's own line and writes nothing.
 */
function borderSideAttribute(side: BorderSide) {
  return {
    default: null,
    getFromDOM(dom: Element) {
      return dom.getAttribute(BORDER_SIDE_DATA[side]);
    },
    setDOMAttr(value: unknown, attrs: Record<string, unknown>) {
      if (typeof value !== "string" || !value) return;
      attrs[BORDER_SIDE_DATA[side]] = value;
      const css = cssBorder(value);
      if (css) appendStyle(attrs, `${BORDER_SIDE_CSS[side]}: ${css}`);
    },
  };
}

const tableNodeSpecs = tableNodes({
  tableGroup: "block",
  cellContent: "block+",
  cellAttributes: {
    backgroundColor: {
      default: null,
      getFromDOM(dom) {
        // An empty string is "no fill, explicitly" — the state the × leaves behind,
        // which has to survive a reload and beat the header row's default tint.
        if ((dom as HTMLElement).classList.contains("aw-no-fill")) return "";
        return (dom as HTMLElement).style.backgroundColor || null;
      },
      setDOMAttr(value, attrs) {
        if (value === "") {
          appendClass(attrs, "aw-no-fill");
          return;
        }
        if (value) appendStyle(attrs, `background-color: ${value}`);
      },
    },
    // Where the text sits inside the cell: Word's `w:vAlign`, ODF's
    // `style:vertical-align`. `top` is the default of both and is stored as null so
    // a document carries only the cells that differ.
    //
    // The class is not decoration: the stylesheet sets `vertical-align: top` on every
    // cell, and the class rule (with !important) is what makes this win even when a
    // later rule outranks the inline style.
    verticalAlign: {
      default: null,
      getFromDOM(dom) {
        const el = dom as HTMLElement;
        if (el.classList.contains("aw-v-middle")) return "middle";
        if (el.classList.contains("aw-v-bottom")) return "bottom";
        const value = el.style.verticalAlign;
        return value === "middle" || value === "bottom" ? value : null;
      },
      setDOMAttr(value, attrs) {
        if (value === "middle" || value === "bottom") {
          appendClass(attrs, value === "middle" ? "aw-v-middle" : "aw-v-bottom");
          appendStyle(attrs, `vertical-align: ${value}`);
        }
      },
    },
    // The four sides of the cell (table-borders.ts): a preset of the bar writes
    // them, Word carries them as w:tcBorders, and the line between two cells is
    // decided by both sides together.
    borderTop: borderSideAttribute("borderTop"),
    borderRight: borderSideAttribute("borderRight"),
    borderBottom: borderSideAttribute("borderBottom"),
    borderLeft: borderSideAttribute("borderLeft"),
    // Forms and numbers (table-formula.ts): the cell keeps the formula it was given
    // (`=SUM(ABOVE)`) and the format its number is written with; the text of the
    // cell is the RESULT, so measure, paper and Word all see a number.
    formula: {
      default: null,
      // Il segno ƒ sulla cella calcolata lo disegna il foglio di stile da questo
      // attributo: è un'avvertenza per chi scrive, non un contenuto — sul foglio
      // non c'è (05-document.css).
      getFromDOM(dom: Element) {
        return dom.getAttribute("data-formula") || null;
      },
      setDOMAttr(value: unknown, attrs: Record<string, unknown>) {
        if (typeof value === "string" && value) attrs["data-formula"] = value;
      },
    },
    cellFormat: { default: null },
    // The number a formatted cell shows, and the exact text that was written
    // for it. The cell's text IS the result, so without these two a formatted
    // date could not be read back when the language changes: the serial is what
    // the date really is, and the text says whether the writer has touched it
    // since (if the text differs, the number is stale and is ignored).
    cellValue: { default: null },
    cellText: { default: null },
    // The language of this cell's value; empty means the document's own.
    cellLanguage: { default: null },
  },
});

// A row's own height: a MINIMUM in px, dragged from the line under it
// (`row-height.ts`). It is drawn as the row's CSS height and written to the DOCX as
// `w:trHeight` with the "at least" rule.
const rowNodeSpec: NodeSpec = {
  ...tableNodeSpecs.table_row,
  attrs: { rowHeight: { default: null } },
  parseDOM: [
    {
      tag: "tr",
      getAttrs: (dom: HTMLElement) => ({
        rowHeight: Number(dom.getAttribute("data-row-height")) || null,
      }),
    },
  ],
  toDOM(node) {
    const attrs: Record<string, string> = {};
    if (node.attrs.rowHeight) {
      attrs.style = `height: ${node.attrs.rowHeight}px`;
      attrs["data-row-height"] = String(node.attrs.rowHeight);
    }
    return ["tr", attrs, 0];
  },
};

// A table carries its column widths as percentages of the text column
// (`table-widths.ts`): the colgroup below is what the print sheet and the HTML
// export get, and it is why the table follows the page format instead of the width
// it had the day it was resized. The live editor draws the same colgroup from
// `TableWidthView`, because the node view must keep it in step while dragging.
const tableNodeSpec: NodeSpec = {
  ...tableNodeSpecs.table,
  // The look of the whole table, named (`plain`, `banded`, or nothing = the grid
  // the stylesheet draws). The drawing is in 05-document.css: a fill chosen on a
  // single cell wins over the table's bands, which is what a writer expects.
  attrs: {
    tableStyle: { default: null },
    // Il riempimento interno della cella, in cm, un valore per lato; null = il
    // margine di Word (table-padding.ts).
    cellPadding: { default: null },
  },
  parseDOM: [
    {
      tag: "table",
      getAttrs: (dom: Element) => ({
        tableStyle: dom.getAttribute("data-table-style") || null,
      }),
    },
  ],
  toDOM(node) {
    const attrs: Record<string, string> = {};
    if (node.attrs.tableStyle) attrs["data-table-style"] = node.attrs.tableStyle as string;
    // Le quattro misure del margine interno come variabili CSS: il foglio di
    // stampa riceve questo stesso elemento, quindi le riceve anche lui, e la
    // cella si disegna con lo stesso numero nei due posti (table-padding.ts).
    attrs.style = Object.entries(cellPaddingVars(cellPaddingOf(node.attrs)))
      .map(([name, value]) => `${name}: ${value}`)
      .join("; ");
    const percents = columnPercents(columnWeights(node));
    const columns = percents.map((percent) => [
      "col",
      { style: `width: ${round2(percent)}%` },
    ]);
    return ["table", attrs, ["colgroup", ...columns], ["tbody", 0]] as unknown as DOMOutputSpec;
  },
};

let nodes = basicSchema.spec.nodes.update("paragraph", paragraphWithPageBreak);
nodes = nodes
  .update("doc", {
    content: "block+",
    // The language the document is written in (values, dates, currency). It is
    // written when saving and read when opening; absent means "follow the
    // preferences". The editor keeps the runtime value in document-language.ts,
    // because a transaction cannot change the doc node's attributes in this
    // version of ProseMirror.
    attrs: {
      language: { default: null },
      // Which line-spacing semantics the file was written with. "word" = the
      // chosen multiples are multiples of the font's natural line (and a null
      // attr is the document's own rhythm). Absent in legacy files: the loader
      // migrates their fossil "1.5" defaults and stamps the marker, so a 1.5
      // chosen AFTER the change is never mistaken for the fossil again.
      spacing: { default: "word" },
    },
  })
  .append({
    heading: headingSpec,
    list_item: listItemSpec,
    bullet_list: bulletListSpec,
    ordered_list: orderedListSpec,
    blockquote: blockquoteSpec,
    code_block: codeBlockSpec,
    image: imageSpec,
    styled_box: STYLED_BOX_NODE_SPEC,
    figure: FIGURE_NODE_SPEC,
    field: FIELD_NODE_SPEC,
    shape: SHAPE_NODE_SPEC,
    bubble: BUBBLE_NODE_SPEC,
    ...tableNodeSpecs,
    table: tableNodeSpec,
    table_row: rowNodeSpec,
  });

const marks = basicSchema.spec.marks.append({
  underline: underlineMark,
  strikethrough: strikethroughMark,
  textColor: textColorMark,
  highlight: highlightMark,
  fontSize: fontSizeMark,
  fontFamily: fontFamilyMark,
  subscript: subscriptMark,
  superscript: superscriptMark,
});

const editorSchema = new Schema({
  nodes,
  marks,
});

export { editorSchema as schema };

export type SchemaNodeType = NodeType;
export type SchemaMarkType = MarkType;

// ============================================================================
// Word Count Plugin
// ============================================================================

const wordCountPluginKey = new PluginKey("wordCount");

const wordCountPlugin = new Plugin({
  key: wordCountPluginKey,
  view: () => ({
    update(view, prevState) {
      if (view.state.doc !== prevState.doc) {
        const updateFn = (window as Window & { updateWordCount?: (view: EditorView) => void }).updateWordCount;
        if (updateFn) {
          updateFn(view);
        }
      }
    },
  }),
});

export { wordCountPlugin };

// ============================================================================
// Editor View
// ============================================================================

export type EditorViewType = EditorView;

function scrollSelectionIntoView(view: EditorView): void {
  const { head } = view.state.selection;
  if (head < 0) return;

  const rect = view.coordsAtPos(head, 1);

  let scrollTarget: HTMLElement | null = view.dom;
  while (scrollTarget && scrollTarget !== document.documentElement) {
    const style = getComputedStyle(scrollTarget);
    const overflowY = style.overflowY;
    if (
      overflowY === "auto" ||
      overflowY === "scroll" ||
      style.overflow === "auto" ||
      style.overflow === "scroll"
    ) {
      break;
    }
    scrollTarget = scrollTarget.parentElement;
  }
  if (!scrollTarget) scrollTarget = view.dom;

  const elRect = scrollTarget.getBoundingClientRect();

  const margin = 80;
  if (
    rect.top >= elRect.top + margin &&
    rect.bottom <= elRect.bottom - margin
  ) {
    return;
  }

  const targetCenter = elRect.top + elRect.height / 2;
  const currentCenter = (rect.top + rect.bottom) / 2;
  const delta = currentCenter - targetCenter;

  scrollTarget.scrollBy({
    top: delta,
    behavior: "smooth",
  });
}

/**
 * The paged sheet must not stick to the toolbar: the mount (the sheet's own
 * box, which carries the visual zoom) takes a class of its own, and the style
 * sheet holds the strip of background that marks the beginning of the
 * document above the sheet. See `.aw-paged-start` in styles.css.
 */
function syncCassiePagedClass(view: EditorView, enabled: boolean): void {
  view.dom.classList.toggle("is-cassie-paged", enabled);
  view.dom.parentElement?.classList.toggle("aw-paged-start", enabled);
}

export function createEditor(element: HTMLElement): EditorViewType {
  initPagedMode();

  const state = EditorState.create({
    schema: editorSchema,
    plugins: [
      history(),
      keymap({ "Mod-z": undo, "Mod-y": redo, "Mod-Shift-z": redo }),
      keymap({
        // Con tutto il documento selezionato non c'è un cursore da dividere: `splitListItem` e
        // `splitBlock` rifiutano, e Invio restava muto (difetto del 2026-12-14). Invio sostituisce
        // la selezione, come negli altri editor.
        Enter: (state, dispatch) => {
          if (state.selection instanceof AllSelection) {
            if (dispatch) dispatch(state.tr.deleteSelection().scrollIntoView());
            return true;
          }
          return splitListItem(editorSchema.nodes.list_item)(state, dispatch);
        },
        // E3: Tab writes a tabulation (sinks in a list, moves in a table).
        Tab: tabCommand(false),
        "Shift-Tab": tabCommand(true),
        "Mod-Tab": tabCommand(false, true),
        "Mod-]": sinkListItem(editorSchema.nodes.list_item),
        "Mod-[": liftListItem(editorSchema.nodes.list_item),
        "Mod-k": (_state, _dispatch, view) => {
          if (view) openLinkPopover(view);
          return true;
        },
      }),
      // Shift+Enter = hard line break inside the paragraph (Word's manual
      // break). baseKeymap binds nothing to Shift-Enter, so without this the
      // browser inserts an <br> unreliably. Code blocks keep the newline text
      // instead (they have no hard_break in content).
      keymap({
        "Shift-Enter": (state, dispatch) => {
          const { selection } = state;
          if (!selection.empty) return false;
          const { $from } = selection;
          const parent = $from.parent;
          if (parent.type.spec.code) {
            if (dispatch) dispatch(state.tr.insertText("\n").scrollIntoView());
            return true;
          }
          const brType = state.schema.nodes.hard_break;
          if (!brType) return false;
          if (!parent.contentMatchAt($from.index()).matchType(brType)) return false;
          if (dispatch) {
            dispatch(state.tr.replaceSelectionWith(brType.create()).scrollIntoView());
          }
          return true;
        },
      }),
      keymap(baseKeymap),
      wordCountPlugin,
      selectionHighlightPlugin,
      chunkDecorationsPlugin,
      pageBreakPlugin,
      suggestionsMarkerPlugin,
      findReplacePlugin,
      createTabStopsPlugin(),
      // E7: the drop caps, as decorations on the letter they style.
      createDropCapPlugin(),
      createFormattingMarksPlugin(),
      createCassiePaginationPlugin({ enabled: getCassieMode }),
      // E8: the sheet's own border and watermark, drawn behind the text once
      // the pagination plugin has closed the pages (plugin views update in
      // order, so this one reads a geometry that is already in place).
      createPageDecorLayerPlugin(),
      linkPopoverPlugin,
      createImageDropPlugin(),
      createImagePastePlugin(),
      // The table's columns are proportions of the text column, and they are
      // dragged by the border between two of them (`table-columns.ts`). The two
      // columns trade width; the table is always as wide as the text, so it follows
      // the page format instead of keeping the width it was dragged to.
      tableEditing(),
      // «Tabella 1, 2, …»: the number lives on the title paragraph and follows the
      // document, so it is never typed and never gets out of step.
      createTableNumberingPlugin(),
      // The cell that holds a formula shows its RESULT, kept up to date here.
      createTableFormulasPlugin(),
      // Drag the line under a row to give it a minimum height.
      createRowHeightPlugin(),
      // After the row drag: it owns the cursor, and a column border runs after it.
      createTableColumnsPlugin(),
      // A table is isolating: without a block after it the caret has nowhere to go
      // and the document appears to end inside the table.
      createTrailingBlockPlugin(),
      createAtomicElementGuardPlugin("styled_box"),
      createAtomicElementGuardPlugin("figure"),
      createAtomicElementGuardPlugin("bubble"),
      // F3: paints the free elements and enforces the anchoring rule.
      createFreeLayoutPlugin(),
      // F3: typing with an image or a figure selected writes next to it
      // instead of destroying it (bug 9). Separate from the layout plugin
      // because it guards the ELEMENTS, free or not: it must work before any
      // element is taken out of the flow.
      createElementTypeGuardPlugin(),
      new Plugin({
        key: new PluginKey("imageToolbarSync"),
        view() {
          return {
            update(view) {
              syncSecondaryToolbar(view as EditorView);
            },
          };
        },
      }),
    ],
  });

  const view = new EditorView(element, {
    state,
    attributes: {
      class: "prosemirror-editor",
    },
    nodeViews: {
      table: (node) => new TableWidthView(node),
      image: (node, view, getPos) => new ImageNodeView(node, view, getPos),
      styled_box: (node, view, getPos) => new StyledBoxNodeView(node, view, getPos),
      figure: (node, view, getPos) => new FigureNodeView(node, view, getPos),
      shape: (node, view, getPos) => new ShapeNodeView(node, view, getPos),
      bubble: (node, view, getPos) => new BubbleNodeView(node, view, getPos),
    },
    handleScrollToSelection(view) {
      scrollSelectionIntoView(view);
      return true;
    },
  });

  // Set initial pagination classes based on getCassiePagedMode()
  syncCassiePagedClass(view, getCassiePagedMode());
  // E4: the marks switch restored from the last session, before the first paint.
  applyFormattingMarks(view);

  window.addEventListener("aurawrite:cassie-paged-changed", ((e: CustomEvent) => {
    syncCassiePagedClass(view, e.detail.enabled);
    const tr = view.state.tr.setMeta("force-cassie-recompute", true);
    view.dispatch(tr);
  }) as EventListener);

  // A new page format changes the column and the height of every page, so the
  // whole document must be measured again (the divider reads the new page).
  window.addEventListener("aurawrite:page-format-changed", (() => {
    const tr = view.state.tr.setMeta("force-cassie-recompute", true);
    view.dispatch(tr);
  }) as EventListener);

  return view as unknown as EditorViewType;
}

export function destroyEditor(view: EditorViewType): void {
  view.destroy();
}

export function getEditorContent(view: EditorViewType): string {
  return view.state.doc.textContent;
}

export function getSelectedText(view: EditorViewType): string {
  const { from, to } = view.state.selection;
  if (from === to) return "";
  return view.state.doc.textBetween(from, to);
}

export function parseHTML(html: string): PMNode {
  const parser = new window.DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const body = doc.body;

  const div = document.createElement("div");
  div.innerHTML = body.innerHTML;

  // E3: a tabulation is whitespace, and ProseMirror's parser collapses it.
  // The sentinel crosses the parse, then the character comes back.
  protectTabs(div);
  const pmParser = ProseMirrorDOMParser.fromSchema(editorSchema);
  return restoreTabCharacters(pmParser.parse(div));
}

export function toggleCassiePagedMode(view: EditorView): void {
  const currentlyPaged = getCassiePagedMode();
  if (currentlyPaged) {
    setCassiePagedMode(false);
    syncCassiePagedClass(view, false);
  } else {
    if (getCassieMode()) {
      // Cassie continuous and Cassie paged are mutually exclusive
      // We just switch to paged
    }
    setCassiePagedMode(true);
    syncCassiePagedClass(view, true);
  }
  const tr = view.state.tr.setMeta("force-cassie-recompute", true);
  view.dispatch(tr);
}

export function syncDocumentPaginationState(_view: EditorView): void {
  // Legacy "page" node system removed. This function is kept as a no-op
  // for backward compatibility with callers in main.ts and toolbar.ts.
}
