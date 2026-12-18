/**
 * F1.5 print pages builder — PURE core (no Tauri): turns the CURRENT editor
 * document into a list of A4 sheets using the SAME page-break computation the
 * live editor draws (calculatePageBreaks). Single pagination engine
 * principle: what the editor splits, print splits identically.
 *
 * Print architecture (lesson from the 218MB PDF of 2026-08-31): the paper is
 * NOT drawn as fixed 793x1122 boxes. Print dialogs vary their margins and
 * paper, and a box that exceeds the printable area explodes into a grid of
 * extra pages. Instead, print mode lets the browser paginate a FLOW: each
 * page-chunk is content-only (column width = engine's content width, height
 * <= the engine's content height + one line of slack) followed by a forced
 * break. The chunks are therefore smaller than the smallest plausible
 * printable area (A4 or Letter, any margin preset) -> exactly one physical
 * page per engine page, never more. On screen the same markup is dressed as
 * paper sheets (fixed frame, margins, page number) for the preview window.
 */
import { DOMSerializer } from "prosemirror-model";
import type { Node as PMNode, Slice } from "prosemirror-model";
import {
  calculatePageBreaks,
  getContentHeight,
  getContentWidth,
  getPageFormat,
  isHeaderRow,
  type FreeBandInput,
  type FreeGeometry,
  type PageMargins,
} from "./pagination-cassie";
import { freeElementWidth, freeLayoutMap, freeLeftPx, isFreeNode, parseFreeSpec, stackDepthOf, zLevelOf, type FreeSpec, type FreeWrapBand } from "./free-layout";
import { getEditorMetrics } from "./text-metrics";
import { wrapDropCaps } from "./drop-cap";
import { applyTabAdvances } from "./paragraph-tabs";
import { tabAdvancesFor, type TabPlacement } from "./pagination-cassie";
import { isOverlap, textConditionOf } from "./element-condition";
import {
  WATERMARK_FONT_PX,
  borderBox,
  borderStrokePx,
  getPageDecor,
  watermarkOpacity,
  type PageBorder,
  type PageWatermark,
  type TextArea,
} from "./page-decor";
import type { BandPiece, DomBand } from "./pagination-cassie-plugin";

export interface PrintSheet {
  html: string;
  pageNumber: number;
  continued: boolean;
  /** Free elements drawn on this sheet (overlay), serialized WITHOUT flow. */
  freeHtml: string;
}

export interface PrintDoc {
  sheets: PrintSheet[];
  margins: PageMargins;
  contentWidth: number;
  contentHeight: number;
  totalPages: number;
}

export function buildPrintPages(
  doc: PMNode,
  margins: PageMargins,
  /**
   * Le fasce misurate sulla pagina di AuraWrite (17-09). Quando ci sono, sono
   * LORO i numeri dello spazio riservato al testo sul foglio: il foglio
   * ricostruisce la pagina dell'editor invece di rifarla per conto suo, che e'
   * quello che Carlo pretende - il testo deve essere identico, riga per riga, a
   * prescindere da dove sta l'immagine. Senza questo elenco si torna ai numeri
   * del calcolo, come prima.
   */
  editorBands: DomBand[] = [],
): PrintDoc {
  const { breaks, totalPages, freeGeometry } = calculatePageBreaks(doc, margins);
  const cuts: number[] = [0];
  for (const b of breaks) {
    const last = cuts[cuts.length - 1];
    if (b.pos > last && b.pos < doc.content.size) cuts.push(b.pos);
  }
  cuts.push(doc.content.size);

  const serializer = DOMSerializer.fromSchema(doc.type.schema);
  const contentWidth = getContentWidth(margins);
  const contentHeight = getContentHeight(margins);
  const sheets: PrintSheet[] = [];
  // E3: the tab advances of a block, computed once for the whole block (the
  // same numbers the editor draws) and handed to every fragment it is cut into.
  const tabCache = new Map<PMNode, TabPlacement[]>();
  const blocks = documentBlocks(doc);

  // Free elements must NOT print in the line they live in: they are placed on
  // the sheet they are DRAWN on, with the same rectangle the editor paints
  // (contract §7, one source: the calculator). `inFlow` keeps them out of the
  // slice, `free` collects their overlay markup per page.
  const inFlow = (node: PMNode): boolean => !isFreeNode(node);
  const freeByPage = groupFreeBySheet(doc, cuts, freeGeometry);

  for (let i = 0; i < cuts.length - 1; i++) {
    const slice = doc.slice(cuts[i], cuts[i + 1], true);
    const host = document.createElement("div");
    // F3.2c: the bands whose rectangle touches this sheet. The band says which
    // block it starts shortening (`spacerPos`), so the spacer goes in front of
    // that block; a band that merely CONTINUES from a previous sheet is inserted
    // at the top of this one, clipped, which is what the one continuous flow
    // does on screen.
    const sheetTop = i * contentHeight;
    const sheetBottom = sheetTop + contentHeight;
    // Le fasce misurate sulla pagina arrivano SPEZZATE PER PAGINA: l'editor dice
    // quali righe di QUESTO foglio accorciare, di quanto, da quale lato e da quale
    // blocco. Non c'e' piu' niente da ricavare da dove l'immagine e' finita sul
    // foglio - che e' la richiesta di Carlo del 18-09: il testo arriva misurato,
    // non come conseguenza della foto. Una riserva che scavalca il fondo pagina
    // arriva con un pezzo anche sul foglio dopo (che e' il caso A20 pagina 4).
    // I blocchi che questo foglio stampera', con la loro posizione nel documento:
    // servono perche' un pezzo misurato puo' indicare un paragrafo che su questo
    // foglio NON c'e' (paragrafo spezzato a meta', o riserva che entra dal bianco
    // sopra la prima riga). In quel caso lo porta il primo blocco del foglio, dal
    // suo bordo alto. Mappare i pezzi per identita' del nodo li faceva cadere nel
    // vuoto - ed e' il perche', dopo la build delle 06:56, la distribuzione del
    // testo di A20 era peggiore di prima: non era accorciata da nessuna parte.
    // Le posizioni VERE nel documento dei blocchi che questo foglio stampa: gli
    // offset della fetta non coincidono con le posizioni del documento quando il
    // foglio comincia a meta' paragrafo (openStart), e il pezzo di fascia indica
    // il blocco con la posizione del documento.
    const { delFoglio, iniziDelFoglio, primoBlocco } = sheetBlocks(
      blocks,
      cuts[i],
      cuts[i + 1],
      slice,
      inFlow,
    );
    const { perInizio: fascePerInizio, misurate: fasceMisurate } = sheetMeasuredBands(
      editorBands,
      i,
      iniziDelFoglio,
      primoBlocco,
    );
    const affecting = freeGeometry.filter(
      (g) => g.band && g.band.y1 > sheetTop + 0.5 && g.band.y0 < sheetBottom - 0.5,
    );
    const { bySpacerBlock, startOfNode } = slideBandsByOwner(doc, affecting);
    const placed = new Set<FreeGeometry>();
    let indiceBlocco = 0;
    slice.content.forEach((node, offsetInSlice) => {
      const block = delFoglio[indiceBlocco];
      const docStart = block?.pos ?? cuts[i] + offsetInSlice;
      indiceBlocco++;
      if (!inFlow(node)) return;
      const el = serializer.serializeNode(node, {}) as HTMLElement;
      // Il blocco porta la sua posizione nel documento: all'anteprima serve per
      // ritrovare il paragrafo a cui un elemento libero e' appeso.
      el.dataset.awPos = String(docStart);
      // E3: per i blocchi di testo gli avanzamenti e lo scarto si calcolano sul
      // blocco INTERO del documento (una camminata sola); il frammento del foglio
      // e' tagliato e non ha ne' i caratteri ne' le righe di prima. Tabelle ed
      // elenchi restano sul nodo della fetta, che il ricalcolo lo regge gia'.
      // PRIMA di ricopiare la testa: la copia aggiunge i suoi caratteri in cima
      // al DOM della tabella e sposterebbe gli offset che applyTabAdvances conta
      // sul testo del frammento.
      applyBlockTabs(el, block?.node?.isTextblock ? block.node : node, cuts[i], docStart, contentWidth, tabCache);
      // A table that a previous sheet cut starts again with its head, as on
      // screen: the slice carries the rows after the cut, and the head is copied
      // in front of them (the same row, drawn again, not a row of the document).
      repeatTableHead(el, node, doc, docStart, serializer, contentWidth);
      applyBlockOverlapStyle(el, node, contentWidth);
      insertMeasuredBands(el, docStart, fascePerInizio.get(docStart) ?? [], contentHeight);
      insertCalculatedFloats(
        el,
        node,
        bySpacerBlock.get(node) ?? [],
        sheetTop,
        sheetBottom,
        startOfNode,
        fasceMisurate,
        placed,
      );
      host.appendChild(el);
    });
    // E7: the drop cap is a decoration on the screen and markup has no
    // decorations, so the letter is written here, with the same numbers — the
    // paper must show the letter the editor showed. A sheet that CONTINUES a
    // paragraph starts in the middle of it: no letter there.
    wrapDropCaps(host, { skipFirst: slice.openStart > 0 });
    // Bands that came over from a previous sheet: they begin at the top of this
    // one, clipped, in document order.
    //
    // Only the ones the editor did NOT measure. For a measured element the
    // numbers are already on the sheet, inside its own block: adding the
    // calculator's band as well put a SECOND float at the top of the sheet with
    // no margin, which narrowed the whole page - measured on A20 (title wrapped
    // into 5 lines on paper against 3 on screen, and the lines beside the picture
    // shortened twice). The measured numbers cannot say where an overflow past
    // the sheet's bottom edge begins, so an editor band that CONTINUES on the
    // next sheet is not reproduced there yet: a known limit, smaller than the
    // error it replaces.
    const carried = affecting.filter((g) => !placed.has(g) && !fasceMisurate.has(g.pos));
    insertCarriedBands(host, carried, sheetTop, sheetBottom);
    sheets.push({
      html: host.innerHTML,
      pageNumber: i + 1,
      continued: slice.openStart > 0,
      freeHtml: freeOverlayHtml(freeByPage.get(i + 1) ?? [], i + 1, doc, serializer, contentHeight, contentWidth),
    });
  }
  return { sheets, margins, contentWidth, contentHeight, totalPages: Math.max(sheets.length, totalPages) };
}

interface DocumentBlock {
  pos: number;
  end: number;
  node: PMNode;
}

/** I blocchi di primo livello del documento, con posizione, fine e nodo. */
function documentBlocks(doc: PMNode): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  let p = 0;
  doc.forEach((n) => {
    blocks.push({ pos: p, end: p + n.nodeSize, node: n });
    p += n.nodeSize;
  });
  return blocks;
}

interface SheetBlocks {
  delFoglio: DocumentBlock[];
  iniziDelFoglio: Set<number>;
  primoBlocco: number | null;
}

/**
 * I blocchi del foglio fra i tagli `cutFrom`..`cutTo`: quelli che la fetta
 * stampa, gli inizi dei blocchi nel flusso (posizione vera nel documento) e il
 * primo di essi (`primoBlocco`, null se il foglio non ha blocchi nel flusso).
 */
function sheetBlocks(
  blocks: DocumentBlock[],
  cutFrom: number,
  cutTo: number,
  slice: Slice,
  inFlow: (node: PMNode) => boolean,
): SheetBlocks {
  const delFoglio = blocks.filter((t) => t.pos < cutTo && t.end > cutFrom);
  const iniziDelFoglio = new Set<number>();
  let k = 0;
  slice.content.forEach((node) => {
    if (inFlow(node) && delFoglio[k]) iniziDelFoglio.add(delFoglio[k].pos);
    k++;
  });
  const primoBlocco = iniziDelFoglio.size > 0 ? Math.min(...iniziDelFoglio) : null;
  return { delFoglio, iniziDelFoglio, primoBlocco };
}

interface MeasuredBands {
  perInizio: Map<number, BandPiece[]>;
  misurate: Set<number>;
}

/**
 * Le fasce misurate dall'editor per il foglio `sheetIndex`: i pezzi raggruppati
 * per blocco (`insertPos - 1`), riportati al primo blocco del foglio quando il
 * blocco indicato non e' su questo foglio, e l'insieme delle posizioni misurate.
 */
function sheetMeasuredBands(
  editorBands: DomBand[],
  sheetIndex: number,
  iniziDelFoglio: Set<number>,
  primoBlocco: number | null,
): MeasuredBands {
  const perInizio = new Map<number, BandPiece[]>();
  // Due elementi liberi appesi allo stesso paragrafo (le due immagini
  // affiancate, l'immagine e la nota sovrapposte): il blocco ha BISOGNO di
  // tutte e due le fasce. Mapparne una sola per blocco lasciava il testo girare
  // attorno a una immagine e passare sotto l'altra.
  const misurate = new Set<number>();
  for (const b of editorBands) {
    // Chi ha una misura dell'editor non riceve niente dal calcolo, neppure in
    // cima al foglio: i pezzi dicono gia' dove il calcolo doveva intervenire.
    misurate.add(b.pos);
    for (const pezzo of b.pieces) {
      if (pezzo.page !== sheetIndex) continue; // it belongs to another sheet's lines
      let pz = pezzo;
      if (!iniziDelFoglio.has(pz.insertPos - 1)) {
        if (primoBlocco === null) continue;
        // Il margine NON si azzera: per un pezzo che continua dal foglio prima
        // e' gia' misurato dal bordo alto di questa pagina (bandPieces), ed e'
        // quello che tiene la fascia all'altezza giusta.
        pz = { ...pz, insertPos: primoBlocco + 1 };
      }
      const lista = perInizio.get(pz.insertPos - 1);
      if (lista) lista.push(pz);
      else perInizio.set(pz.insertPos - 1, [pz]);
    }
  }
  return { perInizio, misurate };
}

/**
 * Gli elementi liberi raggruppati per foglio: comanda il foglio dell'ancora.
 * Il calcolo indica una pagina, ma il disegno del foglio parte dalla riga-ancora:
 * se l'ancora sta in un foglio DIVERSO, in quella pagina non c'e' nulla a cui
 * misurarsi, e quando i due non coincidono comanda l'ancora.
 */
function groupFreeBySheet(
  doc: PMNode,
  cuts: number[],
  freeGeometry: FreeGeometry[],
): Map<number, FreeGeometry[]> {
  const anchorOfFree = new Map(freeLayoutMap(doc).map((e) => [e.pos, e.anchorPos]));
  const sheetHolding = (pos: number): number => {
    for (let k = cuts.length - 2; k >= 0; k--) if (pos >= cuts[k]) return k + 1;
    return 1;
  };
  const freeByPage = new Map<number, FreeGeometry[]>();
  for (const geo of freeGeometry) {
    const anchorPos = anchorOfFree.get(geo.pos) ?? null;
    const sheet = anchorPos === null ? geo.page : sheetHolding(anchorPos);
    const list = freeByPage.get(sheet) ?? [];
    list.push(geo);
    freeByPage.set(sheet, list);
  }
  return freeByPage;
}

interface BandsByOwner {
  bySpacerBlock: Map<PMNode, FreeGeometry[]>;
  startOfNode: Map<PMNode, number>;
}

/** Le fasce del calcolo del foglio, riunite sotto il blocco che le porta. */
function slideBandsByOwner(doc: PMNode, affecting: FreeGeometry[]): BandsByOwner {
  const bySpacerBlock = new Map<PMNode, FreeGeometry[]>();
  const startOfNode = new Map<PMNode, number>();
  for (const geo of affecting) {
    const insertPos = geo.band?.insertPos ?? null;
    if (insertPos === null) continue;
    const owner = blockStartOf(doc, insertPos);
    if (!owner) continue;
    startOfNode.set(owner.node, owner.start);
    const list = bySpacerBlock.get(owner.node);
    if (list) list.push(geo);
    else bySpacerBlock.set(owner.node, [geo]);
  }
  return { bySpacerBlock, startOfNode };
}

/**
 * Una fetta che continua una tabella con testa ricopia la riga di testa in cima
 * al corpo (la stessa riga, disegnata di nuovo, non una riga del documento).
 */
function repeatTableHead(
  el: HTMLElement,
  node: PMNode,
  doc: PMNode,
  docStart: number,
  serializer: DOMSerializer,
  contentWidth: number,
): void {
  if (node.type.name !== "table" || docStart <= 0) return;
  // Un passo dentro la tabella: sulla sua posizione iniziale la risoluzione
  // sta ancora FUORI da lei.
  const tabella = tableAncestorAt(doc, docStart + 1);
  // La fetta è una continuazione quando le manca la prima riga vera: la
  // testa va rimessa in cima, come la disegna lo schermo.
  if (
    !tabella ||
    node.firstChild === tabella.node.firstChild ||
    !tabella.node.firstChild ||
    !isHeaderRow(tabella.node.firstChild)
  ) {
    return;
  }
  const testaNode = tabella.node.firstChild;
  const testa = serializer.serializeNode(testaNode, {}) as HTMLElement;
  // Una tabulazione nella testa viaggia con la copia: gli avanzamenti sono quelli
  // della riga di testa originale (la stessa camminata del foglio intero).
  if (testaNode.textContent.includes("\t")) {
    applyTabAdvances(testa, tabAdvancesFor(testaNode, contentWidth));
  }
  const corpo = (el as HTMLTableElement).tBodies[0];
  if (corpo) corpo.insertBefore(testa, corpo.firstChild);
}

/**
 * E3: le tabulazioni del foglio sono quelle che lo schermo disegna. Il frammento
 * puo' cominciare a meta' paragrafo (openStart), e allora va detto quante battute
 * del blocco mancano, o gli avanzamenti slitterebbero.
 */
function applyBlockTabs(
  el: HTMLElement,
  node: PMNode,
  cutFrom: number,
  docStart: number,
  contentWidth: number,
  tabCache: Map<PMNode, TabPlacement[]>,
): void {
  if (!node.textContent.includes("\t")) return;
  let placements = tabCache.get(node);
  if (!placements) {
    placements = tabAdvancesFor(node, contentWidth);
    tabCache.set(node, placements);
  }
  const skip = cutFrom > docStart ? charOffsetAt(node, cutFrom - docStart) : 0;
  applyTabAdvances(el, placements, skip);
}

/** Overlap in the flow: fuori dal flusso di pagina ma al posto che aveva gia'. */
function applyBlockOverlapStyle(el: HTMLElement, node: PMNode, contentWidth: number): void {
  if (!isOverlap(textConditionOf(node))) return;
  // Overlap in the flow: out of the page flow but keeping the place it
  // already had, exactly as on screen (free-style.applyOverlapLayout).
  // The horizontal comes from the alignment, not from the natural left.
  const width = freeElementWidth(node) ?? 0;
  const align = String(node.attrs.align ?? "center");
  const xFrom = align === "left" || align === "right" ? align : "center";
  const left =
    width > 0
      ? freeLeftPx({ left: 0, width: contentWidth }, { xFrom, xOff: 0, yOff: 0, g: "" }, width)
      : 0;
  el.style.position = "absolute";
  el.style.top = "auto";
  el.style.left = `${Math.round(left)}px`;
  if (width > 0) el.style.width = `${width}px`;
  el.style.margin = "0";
  el.style.zIndex = String(stackDepthOf(zLevelOf(node)));
}

/**
 * La fascia MISURATA sulla pagina dell'editor ha la precedenza: stessi numeri,
 * stesso punto, quindi stesso testo. Senza misura, la fascia del calcolo
 * (strada di prima).
 */
function insertMeasuredBands(
  el: HTMLElement,
  docStart: number,
  pieces: BandPiece[],
  contentHeight: number,
): void {
  for (const m of pieces) {
    // The piece is already clipped to its page by the editor; the sheet's own
    // content box is the last word, because a reserved area taller than the
    // paper would push the rest of the text off the sheet.
    const altezza = Math.min(m.heightPx, contentHeight - m.marginTop);
    if (altezza <= 0) continue;
    insertNodeAtOffset(
      el,
      wrapSpacerDom({ side: m.side, widthPx: m.widthPx } as FreeWrapBand, altezza, m.marginTop),
      m.insertPos - docStart - 1,
    );
  }
}

/**
 * I galleggianti del calcolo del blocco: dentro il testo, alla riga che
 * l'immagine tocca (non davanti al blocco con un margine, che accorcerebbe le
 * righe dalla prima).
 */
function insertCalculatedFloats(
  el: HTMLElement,
  node: PMNode,
  geos: FreeGeometry[],
  sheetTop: number,
  sheetBottom: number,
  startOfNode: Map<PMNode, number>,
  misurate: Set<number>,
  placed: Set<FreeGeometry>,
): void {
  // The float goes INSIDE the block's text, at the line the picture touches.
  // In front of the block with a margin it would narrow the lines from its
  // margin box, i.e. from the block's first line: a column of narrowed text
  // above the picture, on paper as on screen.
  for (const geo of geos) {
    placed.add(geo);
    // Chi ha la fascia dell'editor e' gia' sistemata qui sopra: il conto del
    // calcolo non deve aggiungere una seconda riserva nello stesso blocco.
    if (misurate.has(geo.pos)) continue;
    const band = geo.band!;
    const start = startOfNode.get(node) ?? 0;
    // The float starts at the line it must shorten, so no margin is needed;
    // it is clipped at the sheet's own bottom edge, because a reserved area
    // taller than the paper would push the rest of the text off the sheet.
    const top = Math.max(band.y0, sheetTop);
    const height = Math.min(band.y1, sheetBottom) - top;
    insertFloatAtOffset(
      el,
      band,
      band.insertPos === null ? 0 : band.insertPos - start - 1,
      height,
    );
  }
}

/** Le fasce del calcolo avanzate dal foglio prima, in cima a questo foglio. */
function insertCarriedBands(
  host: HTMLElement,
  carried: FreeGeometry[],
  sheetTop: number,
  sheetBottom: number,
): void {
  for (let k = carried.length - 1; k >= 0; k--) {
    const band = carried[k].band!;
    const el = wrapSpacerDom(band, Math.min(band.y1, sheetBottom) - sheetTop);
    if (host.firstChild) host.insertBefore(el, host.firstChild);
    else host.appendChild(el);
  }
}

/** The top-level block containing `pos`, with its start position. */
/**
 * E3: how many CHARACTERS of a block sit before `posInBlock` (a document
 * position relative to the block's own start, first character = 1). A sheet can
 * cut a paragraph mid-way, and the tab advances are keyed by characters (what
 * the serialized DOM carries), not by document positions (which skip a unit for
 * every hard break).
 */
function charOffsetAt(node: PMNode, posInBlock: number): number {
  let chars = 0;
  let pm = 0;
  let out = 0;
  let done = false;
  node.forEach((child) => {
    if (done) return;
    if (child.isText) {
      const len = (child.text ?? "").length;
      if (posInBlock <= pm + 1 + len) {
        out = chars + Math.max(0, posInBlock - (pm + 1));
        done = true;
      }
      pm += len;
      chars += len;
    } else {
      pm += child.nodeSize;
    }
  });
  return done ? out : chars;
}

function blockStartOf(doc: PMNode, pos: number): { node: PMNode; start: number } | null {  let found: { node: PMNode; start: number } | null = null;
  doc.forEach((node, offset) => {
    if (offset > pos) return false;
    if (offset + node.nodeSize > pos) {
      found = { node, start: offset };
      return false;
    }
    return true;
  });
  return found;
}

/** The table a position falls inside, with the start of its content. */
function tableAncestorAt(doc: PMNode, pos: number): { node: PMNode; start: number } | null {
  const $pos = doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === "table") return { node, start: $pos.start(depth) };
  }
  return null;
}

/**
 * The sheet's own spacer: the same float the editor paints, with the numbers the
 * calculator booked (contract §7: one source, no second geometry) and no margin,
 * because it is placed at the line it must shorten.
 */
function wrapSpacerDom(band: FreeWrapBand, height: number, marginTop = 0): HTMLElement {
  // A span, not a div: this markup is re-read by the browser's HTML parser when
  // the sheet is injected, and a div inside a paragraph would close the
  // paragraph. A floated span stays inside the text and floats the same way.
  const el = document.createElement("span");
  el.className = "aw-print-free-wrap";
  el.style.cssFloat = band.side;
  el.style.width = `${band.widthPx}px`;
  el.style.height = `${Math.max(1, Math.round(height))}px`;
  if (marginTop > 0) {
    // The reserved area must begin where the picture is DRAWN, not at the top
    // of the line: same trick the editor uses (margin + shape-outside), or the
    // text reserves a band higher than the image and does not hug it.
    el.style.marginTop = `${marginTop}px`;
    el.style.shapeOutside = `inset(${marginTop}px 0 0 0)`;
  }
  return el;
}

/**
 * Put the float at a character offset inside a serialized block: walk the text
 * nodes, split the one that holds the offset, and insert before the rest. That
 * is the paper equivalent of the editor's widget inside the paragraph.
 */
function insertFloatAtOffset(root: HTMLElement, band: FreeBandInput, offset: number, height: number): void {
  const marginTop = Math.max(0, Math.round(band.y0 - band.lineTop));
  insertNodeAtOffset(root, wrapSpacerDom(band, height, marginTop), offset);
}

/** Mettere un pezzo (il galleggiante) a un certo carattere dentro un blocco. */
function insertNodeAtOffset(root: HTMLElement, float: Node, offset: number): void {
  let left = Math.max(0, Math.round(offset));
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n as Text;
    const len = text.data.length;
    if (left <= len) {
      if (left < len) text.splitText(left);
      text.parentElement?.insertBefore(float, text);
      return;
    }
    left -= len;
  }
  root.insertBefore(float, root.firstChild); // no text at that offset: start the block
}

/**
 * Overlay markup for one sheet. Coordinates come from the engine's own
 * `freeGeometry`: `top` minus the page's first flow position, `left` from the
 * same `freeLeftPx` the editor uses. A free element that hangs over the sheet
 * edge is clipped by the sheet, which is what the contract promises (§4:
 * intero a schermo, tagliato in stampa).
 */
function freeOverlayHtml(
  list: FreeGeometry[],
  sheetPage: number,
  doc: PMNode,
  serializer: DOMSerializer,
  contentHeight: number,
  contentWidth: number,
): string {
  if (list.length === 0) return "";
  const parts: string[] = [];
  for (const geo of list) {
    const node = doc.nodeAt(geo.pos);
    const spec: FreeSpec | null = node ? parseFreeSpec(node.attrs?.free) : null;
    if (!node || !spec) continue;
    // Serialize a copy WITHOUT the free state: the wrapper carries the
    // position, and an element that still thought it was wrapped/absolute
    // would offset itself a second time.
    const plain = node.type.create({ ...node.attrs, free: null, wrap: "overlap", zLevel: 1 }, node.content, node.marks);
    const holder = document.createElement("div");
    holder.appendChild(serializer.serializeNode(plain, {}));
    const width = freeElementWidth(node) ?? contentWidth;
    const left = Math.round(freeLeftPx({ left: 0, width: contentWidth }, spec, width));
    // `sheetPage`, not `geo.page`: the two differ when the element was booked on
    // the sheet that holds its anchor, and the number written here is only the
    // starting point - the preview replaces it with the anchor's own top edge.
    const top = Math.round(geo.top - (sheetPage - 1) * contentHeight);
    // The wrapper gets a DEFINITE width, the same number the calculator
    // reserved: it is the element's drawn rectangle. Without it the box hangs
    // on shrink-to-fit, and the generic image cap (`max-width: 100%`) resolves
    // against a zero-width container: the photo collapses and never shows.
    parts.push(
      `<div class="aw-print-free" data-aw-free-pos="${geo.pos}" style="left:${left}px;top:${top}px;width:${Math.round(width)}px;` +
        `z-index:${stackDepthOf(geo.level)}">${holder.innerHTML}</div>`,
    );
  }
  return parts.join("");
}

/** Sheet markup (screen-dressed and print-safe; see file header). */
export function renderPrintBody(printDoc: PrintDoc): string {
  const m = printDoc.margins;
  // The sheet is the page: same width and height as the editor draws, from the
  // same datum (getPageFormat). 1122 was the A4 height minus one, a correction
  // that made the sheets agree with nothing in particular; the extra pixel is
  // gone and the page is the page.
  const page = getPageFormat();
  // The body starts at the top margin, exactly like the editor and like Word.
  // The header and footer bands are reserved inside the CONTENT HEIGHT
  // (getContentHeight), not as an empty offset above the body: adding them here
  // pushed every text and free element 48px below the editor (Carlo, 2026-09-13).
  const bodyTop = m.top;
  // The natural lines the EDITOR is rendering with right now: the spacing
  // formula on the sheet (calc(--aw-lh * --aw-natural)) must multiply the same
  // numbers the screen multiplies, and the preview window runs no probe of its
  // own — so they travel with the sheet, like the cell paddings do.
  const met = getEditorMetrics();
  const naturals = `--aw-natural:${met.naturalBody};--aw-natural-h:${met.naturalHeading};`;
  // E8: border and watermark are properties of the page, not of the document:
  // the sheets carry them as markup, because the preview window receives only
  // this HTML and never asks the model.
  const decor = pageDecorHtml(m.left, bodyTop, printDoc.contentWidth, printDoc.contentHeight);
  const frame: PrintSheetFrame = {
    page,
    margins: m,
    bodyTop,
    contentWidth: printDoc.contentWidth,
    contentHeight: printDoc.contentHeight,
    naturals,
    decor,
  };
  return printDoc.sheets.map((s) => sheetSectionHtml(s, frame)).join("\n");
}

/** I numeri fissi di ogni foglio di questo documento stampato. */
interface PrintSheetFrame {
  page: ReturnType<typeof getPageFormat>;
  margins: PageMargins;
  bodyTop: number;
  contentWidth: number;
  contentHeight: number;
  naturals: string;
  decor: string;
}

/** Le variabili di stile della sezione del foglio (formato, margini, contenuto). */
function sheetStyleVars(frame: PrintSheetFrame): string {
  return (
    `--sheet-w:${frame.page.widthPx}px;--sheet-h:${frame.page.heightPx}px;` +
    `--bl:${frame.margins.left}px;--bt:${frame.bodyTop}px;` +
    `--cw:${frame.contentWidth}px;--ch:${frame.contentHeight}px;` +
    `--foot:${Math.round(frame.margins.bottom / 2)}px;`
  );
}

/** La sezione di un foglio: decorazione, corpo, strato libero e numero di pagina. */
function sheetSectionHtml(sheet: PrintSheet, frame: PrintSheetFrame): string {
  return (
    `<section class="aw-print-sheet" data-page="${sheet.pageNumber}"` +
    ` style="${sheetStyleVars(frame)}">` +
    frame.decor +
    // The free layer lives INSIDE the body: text and free elements then
    // share one origin, so a free element cannot end up lower than the
    // text on the sheet (T1.6, Carlo 2026-09-11).
    `<div class="ProseMirror aw-print-body${sheet.continued ? " aw-print-cont" : ""}" style="${frame.naturals}">${sheet.html}` +
    (sheet.freeHtml ? `<div class="aw-print-free-layer">${sheet.freeHtml}</div>` : "") +
    `</div>` +
    `<div class="aw-print-pagenum">${sheet.pageNumber}</div>` +
    `</section>`
  );
}

/** The browser's own paper margin from the `@page` rule above, in pixels. */
const PRINT_MARGIN_PX = (12 / 25.4) * 96;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * E8: the decoration of every sheet, in the same geometry the editor draws
 * (page-decor.ts). The coordinates are the screen's, in the sheet's own
 * pixels; `@media print` moves the rule to the text column's own edges, since
 * on paper the chunk starts at the top of the printable area and the browser
 * supplies the margin.
 */
function pageDecorHtml(marginLeft: number, marginTop: number, contentWidth: number, contentHeight: number): string {
  const decor = getPageDecor();
  if (!decor.border && !decor.watermark) return "";
  const page = getPageFormat();
  const area = {
    left: marginLeft,
    top: marginTop,
    width: contentWidth,
    height: contentHeight,
    sheetWidth: page.widthPx,
    sheetHeight: page.heightPx,
  };
  const vars: string[] = [
    `--decor-wm-left:${area.left}px`,
    `--decor-wm-top:${area.top}px`,
    `--decor-wm-w:${area.width}px`,
    `--decor-wm-h:${area.height}px`,
  ];
  let border = "";
  if (decor.border) {
    vars.push(...borderDecorVars(area, decor.border));
    border = '<div class="aw-print-decor__border"></div>';
  }
  const watermark = decor.watermark ? watermarkDecorHtml(decor.watermark) : "";
  return `<div class="aw-print-decor" style="${vars.join(";")}">${watermark}${border}</div>`;
}

/** Le variabili del bordo: rettangolo, tratto e rientro sul foglio. */
function borderDecorVars(area: TextArea, border: PageBorder): string[] {
  const box = borderBox(area, border);
  const stroke = borderStrokePx(border);
  // On paper the rule may not leave the printable area the @page rule asks
  // for: the distance is kept, but shrunk to that margin.
  const paperInset = Math.max(0, Math.min(box.paddingPx, PRINT_MARGIN_PX - stroke));
  return [
    `--decor-bx:${box.left}px`,
    `--decor-by:${box.top}px`,
    `--decor-bw:${box.width}px`,
    `--decor-bh:${box.height}px`,
    `--decor-stroke:${stroke}px`,
    `--decor-color:${border.color}`,
    `--decor-paper-top:${-(paperInset + stroke)}px`,
    `--decor-paper-w:${area.width + 2 * (paperInset + stroke)}px`,
    `--decor-paper-h:${area.height + 2 * (paperInset + stroke)}px`,
  ];
}

/** Il markup della filigrana: font, misura, colore, opacità, rotazione e testo. */
function watermarkDecorHtml(watermark: PageWatermark): string {
  return (
    '<div class="aw-print-decor__watermark"><span style="' +
    `font-family:${escapeHtml(watermark.font)};` +
    `font-size:${WATERMARK_FONT_PX}px;` +
    `color:${watermark.color};` +
    `opacity:${watermarkOpacity(watermark)};` +
    `transform:rotate(${-watermark.angle}deg)">` +
    `${escapeHtml(watermark.text)}</span></div>`
  );
}

/**
 * Base CSS shared by screen and print. @page asks for A4 with a modest
 * margin: dialogs that honor it get nice paper margins; dialogs that ignore
 * it (their own presets) still find the flow-chunks smaller than the
 * printable area. Either way: one chunk, one page.
 */
export const PRINT_BASE_CSS = `
@page { size: A4; margin: 12mm; }
`;

/** The print-critical overrides (must come after every other print style). */
export const PRINT_PRINT_CSS = `
@media print {
  html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
  body > *:not(#aw-print-doc) { display: none !important; }
  #aw-print-doc { display: block !important; }
  .aw-print-sheet {
    width: auto !important; height: auto !important; overflow: visible !important;
    margin: 0 !important; padding: 0 !important; box-shadow: none !important;
    background: transparent !important;
    /* relative + its own stacking context: the free-layer anchors here, and a
       free element sent BEHIND the words (negative depth) still paints above
       the paper. Page expansion is avoided because the height stays auto. */
    position: relative !important; z-index: 0;
    break-after: page; page-break-after: always; break-inside: avoid; page-break-inside: avoid;
  }
  .aw-print-sheet:last-child { break-after: auto; page-break-after: auto; }
  .ProseMirror.aw-print-body {
    position: relative !important; left: auto !important; top: auto !important;
    width: auto !important; max-width: var(--cw) !important; height: auto !important;
    margin: 0 auto !important; overflow: visible !important;
  }
  .aw-print-pagenum {
    position: static !important; margin-top: 10px !important; bottom: auto !important;
  }
  /* E8: on paper the chunk starts at the top of the printable area (the
     browser supplies the page margin), so the rule and the watermark measure
     themselves from the text column's own corner. The rule keeps the distance
     but never leaves the @page margin. */
  .aw-print-decor__watermark {
    /* Il corpo del foglio è centrato nella larghezza stampabile: anche la
       decorazione si centra sullo stesso asse. */
    left: calc(50% - var(--decor-wm-w) / 2) !important;
    top: 0 !important;
  }
  .aw-print-decor__border {
    left: calc(50% - var(--decor-paper-w) / 2) !important;
    top: var(--decor-paper-top) !important;
    width: var(--decor-paper-w) !important;
    height: var(--decor-paper-h) !important;
  }
}
`;

/** Full style text for the preview window (screen + print layers). */
/* The preview window gets its screen/print dressing from src/styles/11-print-sheet.css;
   only the paper context is injected here (see plan law CS-L5). */
export const PRINT_CSS_ALL = `${PRINT_BASE_CSS}${PRINT_PRINT_CSS}`;
