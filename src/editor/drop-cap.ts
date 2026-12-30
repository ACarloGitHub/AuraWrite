/**
 * E7 — the drop cap: the first letter of a paragraph, N lines tall, with the
 * text flowing around it ([[concepts/editor-enrichment-drop-cap]]).
 *
 * The contract (catalogo, §2): «Prima lettera grande su N righe, aggirata dal
 * testo». Word's own dialog asks three things — where (in text or in margin),
 * how many lines, how far from the text — and computes the size itself: the
 * letter is exactly N lines of THAT paragraph, so its size is never a stored
 * number.
 *
 * Two rules here, and they are the whole design:
 *  - the letter is NOT a node and NOT a style: it is a property of the paragraph
 *    (`dropCapLines` + `dropCapGap`), and on screen it is a decoration on the
 *    first visible character. Nothing is inserted into the text, so the writer
 *    keeps typing the same paragraph;
 *  - the letter takes the paragraph's own formatting (font, bold, colour): if
 *    the first letter was bold, the big letter is bold. The size alone is
 *    computed, and it comes from the line height, not from the font size.
 *
 * The page calculator must know the letter BEFORE it measures (law D13): a
 * float that changes the first lines' width and is applied afterwards would
 * give the screen and the paper two different paginations. The band it
 * reserves lives in `pagination-cassie.ts` (`dropCapBandOf`).
 */
import type { Node as PMNode } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";
import type { TextMetrics } from "./text-metrics";

export const CM_TO_PX_DC = 96 / 2.54;

/** Word offers 1 (off) and 2…10; the campaign's first giro stops at 6. */
export const DROP_CAP_MIN_LINES = 2;
export const DROP_CAP_MAX_LINES = 6;
/** The gap Word puts between the letter and the text when none is chosen. */
export const DEFAULT_DROP_CAP_GAP_CM = 0.2;

export interface DropCapSpec {
  /** How many lines the letter is tall. */
  lines: number;
  /** The distance from the letter to the text, in px. */
  gapPx: number;
}

/** La distanza in cm del blocco: null se assente, vuota o non valida (mai negativa). */
function gapCmOf(rawGap: unknown): number | null {
  if (rawGap == null || String(rawGap).trim() === "") return null;
  const gap = Number(rawGap);
  return Number.isFinite(gap) && gap >= 0 ? gap : null;
}

/** The paragraph's drop cap, or null. Values are clamped to what Word accepts. */
export function dropCapOf(node: PMNode): DropCapSpec | null {
  const raw = Number(node.attrs?.dropCapLines);
  if (!Number.isFinite(raw) || raw < DROP_CAP_MIN_LINES) return null;
  const lines = Math.min(DROP_CAP_MAX_LINES, Math.round(raw));
  const gap = gapCmOf(node.attrs?.dropCapGap) ?? DEFAULT_DROP_CAP_GAP_CM;
  return { lines, gapPx: gap * CM_TO_PX_DC };
}

/**
 * The index of the first character a reader sees: Word takes the first visible
 * one, so a paragraph opening with a space or a quote drops that character.
 */
export function firstVisibleIndex(text: string): number {
  const m = /\S/.exec(text);
  return m ? m.index : -1;
}

/**
 * The first visible character of the block's TEXT: leading atoms (fields,
 * hard breaks) are skipped, because a field is not a character that can wear
 * the drop-cap style. T1.37 decision: the letter after a leading field becomes
 * the big one. `index` counts characters as `node.textContent` does (a leaf
 * with `leafText` counts its string), so the page walk finds it with the same
 * number.
 */
function firstVisibleTextChar(node: PMNode): { char: string; index: number } | null {
  let offset = 0;
  let found: { char: string; index: number } | null = null;
  node.forEach((child) => {
    if (found) return;
    if (child.isText) {
      const text = child.text ?? "";
      const local = firstVisibleIndex(text);
      if (local >= 0) {
        found = { char: text[local], index: offset + local };
      } else {
        offset += text.length;
      }
    } else if (child.isLeaf) {
      const leafText = child.type.spec.leafText;
      offset += leafText ? leafText(child).length : 0;
    } else {
      offset += child.textContent.length;
    }
  });
  return found;
}

/**
 * The band the letter reserves, in the same numbers the walk uses: the width is
 * the glyph measured at the size the letter is drawn with (N lines of the
 * paragraph) plus the gap; the height is exactly N lines.
 */
export function dropCapBandOf(
  node: PMNode,
  base: TextMetrics,
  lineFactor: number,
  measure: (text: string, font: string) => number,
): { widthPx: number; heightPx: number; gapPx: number; index: number; sizePx: number } | null {
  const cap = dropCapOf(node);
  if (!cap) return null;
  const hit = firstVisibleTextChar(node);
  if (!hit) return null;
  const char = hit.char;
  const index = hit.index;
  const linePx = base.sizePx * lineFactor;
  const sizePx = cap.lines * linePx;
  // The letter wears the paragraph's own face; only its size is computed.
  const font = sizeFont(base.font, sizePx);
  return {
    widthPx: measure(char, font) + cap.gapPx,
    heightPx: cap.lines * linePx,
    gapPx: cap.gapPx,
    index,
    sizePx,
  };
}

/** `"bold 14.67px Lora"` → the same face at another size. */
export function sizeFont(font: string, sizePx: number): string {
  return font.replace(/-?\d+(?:\.\d+)?px/, sizePx.toFixed(2) + "px");
}

// ---------------------------------------------------------------------------
// The screen: a decoration on the first character, wearing the same numbers the
// walk reserved. The plugin lives in `pagination-cassie.ts`, because only the
// page's own arithmetic knows the font and the line of a block.
// ---------------------------------------------------------------------------

export interface DropCapBand {
  widthPx: number;
  heightPx: number;
  gapPx: number;
  sizePx: number;
}

export interface CapRange {
  from: number;
  to: number;
  band: DropCapBand;
}

/** Every drop cap in the document, with the range of its letter. */
export function dropCapRanges(
  doc: PMNode,
  bandFor: (node: PMNode) => DropCapBand | null,
): CapRange[] {
  const out: CapRange[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return true;
    const band = bandFor(node);
    if (!band) return true;
    // T1.37: il range cade nel primo nodo di TESTO con un carattere visibile;
    // gli atomi in testa (campi, hard_break) si saltano e non producono range.
    let pm = 0;
    let found = false;
    node.forEach((child) => {
      if (found) return false;
      if (child.isText) {
        const text = child.text ?? "";
        const local = firstVisibleIndex(text);
        if (local >= 0) {
          const from = pos + 1 + pm + local;
          out.push({ from, to: from + 1, band });
          found = true;
          return false;
        }
      }
      pm += child.nodeSize;
      return;
    });
    return true;
  });
  return out;
}

/** The Paragraph panel's two fields, applied to every block in the selection. */
export function setDropCap(view: EditorView, lines: number | null, gapCm: number | null): void {
  const { state } = view;
  const tr = state.tr;
  let changed = false;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return true;
    const nextLines =
      lines === null
        ? null
        : Math.min(DROP_CAP_MAX_LINES, Math.max(DROP_CAP_MIN_LINES, Math.round(lines)));
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, dropCapLines: nextLines, dropCapGap: gapCm });
    changed = true;
    return false;
  });
  if (changed) view.dispatch(tr.scrollIntoView());
}

/** The drop cap the caret is in, for the panel to show it. */
export function dropCapAtSelection(view: EditorView): { lines: number | null; gapCm: number | null } {
  const $from = view.state.selection.$from;
  for (let depth = $from.depth; depth >= 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === "paragraph" || node.type.name === "heading") {
      const raw = Number(node.attrs?.dropCapLines);
      return {
        lines: Number.isFinite(raw) && raw >= DROP_CAP_MIN_LINES ? Math.round(raw) : null,
        gapCm: gapCmOf(node.attrs?.dropCapGap),
      };
    }
  }
  return { lines: null, gapCm: null };
}

// ---------------------------------------------------------------------------
// The Paragraph panel's two fields (the same place Word keeps them).
// ---------------------------------------------------------------------------

/** I due campi del pannello Paragraph: il select delle righe e il campo della distanza. */
function dropCapControls(): { select: HTMLSelectElement | null; gap: HTMLInputElement | null } {
  return {
    select: document.getElementById("sel-drop-cap") as HTMLSelectElement | null,
    gap: document.getElementById("inp-drop-cap-gap") as HTMLInputElement | null,
  };
}

/** Wire the panel's controls once, at startup. */
export function setupDropCapPanel(view: EditorView): void {
  const { select, gap } = dropCapControls();
  if (!select) return;
  const apply = (): void => {
    const lines = select.value ? Number(select.value) : null;
    if (lines === null) {
      setDropCap(view, null, null);
    } else {
      const cm = gap && gap.value !== "" ? Number(gap.value) : null;
      setDropCap(view, lines, Number.isFinite(cm as number) ? (cm as number) : null);
    }
    view.focus();
  };
  select.addEventListener("change", apply);
  gap?.addEventListener("change", apply);
}

/** The panel follows the caret: the block's own numbers, or "None". */
export function syncDropCapInputs(view: EditorView): void {
  const { select, gap } = dropCapControls();
  if (!select) return;
  const current = dropCapAtSelection(view);
  const value = current.lines === null ? "" : String(current.lines);
  if (select.value !== value) select.value = value;
  if (gap) {
    const text = current.gapCm === null ? "" : String(current.gapCm);
    if (document.activeElement !== gap && gap.value !== text) gap.value = text;
  }
}

// ---------------------------------------------------------------------------
// E7 — the letter as markup. The screen draws it with a decoration, which no
// serialization carries: the HTML export and the print sheet are rebuilt from
// the DOM, so the letter is written there by hand, with the same numbers.
// ---------------------------------------------------------------------------

/** Il fattore di riga predefinito di un titolo (h1 1.2, h2 1.3, h3..h6 1.4), o null. */
function headingFactorOf(block: HTMLElement): number | null {
  const m = /^H([1-6])$/.exec(block.tagName);
  if (!m) return null;
  const level = Number(m[1]);
  return level === 1 ? 1.2 : level === 2 ? 1.3 : 1.4;
}

/**
 * La dimensione della lettera nel markup: senza interlinea scelta il ritmo
 * predefinito del blocco (1.5 per riga per i paragrafi, il fattore del titolo
 * per i titoli, in em); con `data-line-height` la stessa formula CSS del blocco
 * (--aw-lh x naturale), cosi' il foglio mostra la lettera che l'editor riserva.
 */
function dropCapFontSize(lines: number, block: HTMLElement): string {
  const lh = block.getAttribute("data-line-height");
  if (lh !== null && lh.trim() !== "") {
    const natural = /^H[1-6]$/.test(block.tagName) ? "--aw-natural-h" : "--aw-natural";
    return `calc(${lines} * 1em * var(--aw-lh, 1.5) * var(${natural}, 1.15))`;
  }
  const factor = headingFactorOf(block) ?? 1.5;
  return `${(lines * factor).toFixed(2)}em`;
}

/** La distanza in cm scritta nel markup del blocco, o la predefinita. */
function domGapCm(block: HTMLElement): number {
  const rawGap = block.getAttribute("data-drop-cap-gap");
  const gapCm = rawGap === null || rawGap.trim() === "" ? NaN : Number(rawGap);
  return Number.isFinite(gapCm) && gapCm >= 0 ? gapCm : DEFAULT_DROP_CAP_GAP_CM;
}

/** Avvolge la prima lettera visibile del testo nello span dato; salta i campi. */
function wrapFirstLetter(block: HTMLElement, span: HTMLElement): boolean {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // T1.37: il testo dentro un campo (atomo) non è la lettera del capolettera:
    // resta al campo, e la lettera grande è la prima del testo dopo il campo.
    const parent = node.parentElement;
    if (parent && parent.closest("[data-aw-field]")) continue;
    const text = node.nodeValue ?? "";
    const index = text.search(/\S/);
    if (index < 0) continue;
    const range = document.createRange();
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    range.surroundContents(span);
    return true;
  }
  return false;
}

/** Scrive la lettera del capolettera nel markup di un blocco, se ha righe valide. */
function wrapBlockDropCap(block: HTMLElement): void {
  const lines = Number(block.getAttribute("data-drop-cap-lines"));
  if (!Number.isFinite(lines) || lines < 2) return;
  const gap = domGapCm(block);
  const span = document.createElement("span");
  span.className = "aw-dropcap";
  span.setAttribute(
    "style",
    `float: left; font-size: ${dropCapFontSize(lines, block)}; line-height: 1; margin-right: ${gap.toFixed(2)}cm;`,
  );
  wrapFirstLetter(block, span);
}

/** E7: `<span class="aw-dropcap">` around the first visible letter of a paragraph. */
export function wrapDropCaps(container: HTMLElement, opts: { skipFirst?: boolean } = {}): void {
  let skipped = !opts.skipFirst;
  for (const block of Array.from(container.querySelectorAll<HTMLElement>("[data-drop-cap-lines]"))) {
    // A sheet that CONTINUES a paragraph starts in the middle of it: its first
    // block is not the paragraph's beginning, so the letter is not there.
    if (!skipped) {
      skipped = true;
      continue;
    }
    wrapBlockDropCap(block);
  }
}

