/**
 * F1.5 print-preview window mode.
 *
 * The sibling window loads the SAME app page flagged with ?view=print-preview
 * (and recognizes itself by its window label, so it stays a preview even if
 * the print panel reloads it). main.ts branches here BEFORE booting the
 * editor: the editor process is never duplicated.
 */
import { readTextFile, exists, BaseDirectory } from "@tauri-apps/plugin-fs";
import { listen, emit } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PREVIEW_FILE, PREVIEW_LABEL } from "./editor/print-preview";
import { PRINT_CSS_ALL } from "./editor/print-pages";

const SHELL_CSS = `
html.aw-pv, html.aw-pv body { height: 100%; margin: 0; }
html.aw-pv body { background: #e9e9ec; font: 13px/1.4 Inter, system-ui, "Segoe UI", sans-serif; color: #23232a; }
html.aw-pv #aw-pv-root { position: fixed; inset: 0; display: flex; flex-direction: column; }
html.aw-pv .pv-bar { display: flex; align-items: center; gap: 10px; padding: 8px 14px; background: #fff; border-bottom: 1px solid #d9d9de; flex: 0 0 auto; }
html.aw-pv .pv-title { font-weight: 600; margin-right: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
html.aw-pv .pv-btn { appearance: none; border: 1px solid #d9d9de; background: #fff; color: #23232a; border-radius: 6px; padding: 6px 14px; font: 600 13px Inter, system-ui, sans-serif; cursor: pointer; }
html.aw-pv .pv-btn:hover { background: #f2f2f5; }
html.aw-pv .pv-btn--primary { background: #2f6fed; border-color: #2f6fed; color: #fff; }
html.aw-pv .pv-btn--primary:hover { background: #265cd0; }
html.aw-pv .pv-select { border: 1px solid #d9d9de; border-radius: 6px; padding: 5px 8px; background: #fff; font: 13px Inter, system-ui, sans-serif; }
html.aw-pv .pv-meta { color: #6b6b73; font-variant-numeric: tabular-nums; }
html.aw-pv .pv-stage { flex: 1 1 auto; overflow: auto; }
html.aw-pv .pv-empty { padding: 40px; text-align: center; color: #77777f; }
@media print {
  html.aw-pv .pv-bar { display: none !important; }
  html.aw-pv, html.aw-pv body { background: #fff !important; }
  html.aw-pv #aw-pv-root { position: static !important; display: block !important; }
  html.aw-pv .pv-stage { overflow: visible !important; padding: 0 !important; }
}
`;

/** La collocazione di un elemento libero nel file dell'anteprima. */
interface FreePlacement {
  pos: number;
  anchorPos: number;
  yOff: number;
}

/** Il payload di `aurawrite-print/preview.json` scritto dall'editor. */
interface PreviewPayload {
  title?: string;
  body?: string;
  autoPrint?: boolean;
  freePlacement?: FreePlacement[];
}

/** Legge il file dell'anteprima (null se manca, se non si legge o se non e' JSON). */
async function readPreviewPayload(): Promise<PreviewPayload | null> {
  let payload: PreviewPayload | null = null;
  try {
    if (await exists(PREVIEW_FILE, { baseDir: BaseDirectory.AppData })) {
      payload = JSON.parse(await readTextFile(PREVIEW_FILE, { baseDir: BaseDirectory.AppData }));
    }
  } catch (e) {
    console.error("[print-preview] read failed:", e);
  }
  return payload;
}

/** Gli elementi del guscio dell'anteprima che `showPreview` riempie. */
interface PreviewElements {
  stage: HTMLElement;
  titleEl: HTMLElement;
  metaEl: HTMLElement;
  zoomSel: HTMLSelectElement;
  doc: HTMLElement;
}

/** Rende nel guscio il payload appena letto: titolo, meta, corpo, collocazione, zoom. */
function showPreview(
  elements: PreviewElements,
  payload: PreviewPayload & { body: string },
  autoIfAsked: boolean,
  run: number,
): void {
  const { stage, titleEl, metaEl, zoomSel, doc } = elements;
  titleEl.textContent = `Print preview - ${payload.title || "Document"}`;
  // If the user's print panel still has headers/footers on, the top-right
  // slot shows THIS title: keep it meaningful, never "undefined".
  document.title = `Print preview - ${payload.title || "Document"}`;
  metaEl.textContent = pageCountLabel(payload.body);
  stage.innerHTML = "";
  doc.className = "aw-print-visible";
  doc.innerHTML = payload.body;
  doc.style.zoom = "";
  stage.appendChild(doc);
  placeFreeElements(payload);
  // I caratteri possono arrivare dopo: la stessa collocazione si rifa' quando
  // l'impaginazione del foglio e' certa.
  if (document.fonts?.ready) {
    document.fonts.ready.then(() => { if (run === loadRun) placeFreeElements(payload); }).catch(() => undefined);
  }
  window.requestAnimationFrame(() => { if (run === loadRun) placeFreeElements(payload); });
  zoomSel.value = "1";
  applyDocZoom(doc, zoomSel);
  document.documentElement.removeAttribute("data-aw-preview");
  if (autoIfAsked && payload.autoPrint) {
    window.setTimeout(() => triggerWindowPrint(), 250);
  }
}

/** Chiude la finestra dell'anteprima (l'esito della chiusura si ignora). */
function closePreviewWindow(): void {
  void getCurrentWindow().close().catch(() => undefined);
}

/** Apre il pannello di stampa della finestra: focus, poi print (errore loggato). */
function triggerWindowPrint(): void {
  try {
    window.focus();
    window.print();
  } catch (e) {
    console.error("[print-preview] print failed:", e);
  }
}

/** Applica allo zoom del documento il valore scelto nel select (valore vuoto → 1). */
function applyDocZoom(doc: HTMLElement, zoomSel: HTMLSelectElement): void {
  doc.style.zoom = String(Number(zoomSel.value || "1"));
}

/** Il markup interno del guscio dell'anteprima (dentro `#aw-pv-root`). */
function previewShellHtml(): string {
  return `
    <header class="pv-bar">
      <span class="pv-title" id="pv-title">Print preview</span>
      <span class="pv-meta" id="pv-meta"></span>
      <label for="pv-zoom">Zoom</label>
      <select class="pv-select" id="pv-zoom">
        <option value="0.5">50%</option>
        <option value="0.75">75%</option>
        <option value="1" selected>100%</option>
        <option value="1.25">125%</option>
        <option value="1.5">150%</option>
      </select>
      <button class="pv-btn pv-btn--primary" id="pv-print">Print</button>
      <button class="pv-btn pv-btn--close" id="pv-close" title="Close preview (Escape)" aria-label="Close preview"><svg class="segno-chiudi" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" /><path d="m15 9-6 6" /><path d="m9 9 6 6" /></svg></button>
    </header>
    <div class="pv-stage" id="pv-stage"><div class="pv-empty">Preparing preview…</div></div>
  `;
}

/** L'altezza della pagina e il bordo alto dell'area di testo del foglio. */
function sheetMetrics(sheet: HTMLElement): { pageHeight: number; textTop: number } {
  const fromVar = parseFloat(getComputedStyle(sheet).getPropertyValue("--sheet-h"));
  const pageHeight = Number.isFinite(fromVar) && fromVar > 0 ? fromVar : sheet.offsetHeight;
  const body = sheet.querySelector(".ProseMirror.aw-print-body");
  const textTop = body instanceof HTMLElement ? body.offsetTop : 0;
  return { pageHeight, textTop };
}

/** Lo strato degli elementi liberi di un foglio, creato se non c'è. */
function freeLayerOf(sheet: HTMLElement): HTMLElement | null {
  const body = sheet.querySelector(".ProseMirror.aw-print-body");
  if (!(body instanceof HTMLElement)) return null;
  const existing = body.querySelector(".aw-print-free-layer");
  if (existing instanceof HTMLElement) return existing;
  const layer = document.createElement("div");
  layer.className = "aw-print-free-layer";
  body.appendChild(layer);
  return layer;
}

/** Una copia dell'elemento per un altro foglio, alla sua altezza. */
function continuedCopy(wrap: HTMLElement, top: number): HTMLElement {
  const clone = wrap.cloneNode(true) as HTMLElement;
  clone.dataset.awFreeCont = "1";
  clone.style.top = `${Math.round(top)}px`;
  return clone;
}

/** Il foglio di stampa adiacente (`next` o `previous`), o null se non c'è. */
function adjacentSheet(sheet: HTMLElement, dir: "next" | "previous"): HTMLElement | null {
  const el = dir === "next" ? sheet.nextElementSibling : sheet.previousElementSibling;
  return el instanceof HTMLElement && el.classList.contains("aw-print-sheet") ? el : null;
}

/**
 * L'elemento che scavalca il bordo del foglio continua sul foglio vicino.
 *
 * Il foglio taglia ai suoi bordi: in coordinate del testo il bordo alto è
 * `-textTop` e il bordo basso `pageHeight - textTop` (il margine sotto il testo
 * fa parte della pagina, quindi un elemento può entrarci e venire tagliato più
 * in basso). Un elemento che scavalla il basso ricompare in cima al foglio dopo,
 * spostato di un'altezza di pagina in su; uno che scavalla l'alto ricompare in
 * fondo al foglio prima, spostato di un'altezza di pagina in giù. Così le due
 * parti si ricongiungono al taglio, e il foglio vicino, che ha già il suo
 * `overflow: hidden`, mostra solo il pezzo che gli spetta.
 * Le copie si rifanno da capo a ogni giro (questa funzione gira più volte:
 * subito, dopo i caratteri, al frame successivo).
 */
function continueOnOtherSheets(wrap: HTMLElement, sheet: HTMLElement): void {
  const height = wrap.offsetHeight;
  if (height <= 0) return;
  const startTop = parseFloat(wrap.style.top) || 0;
  const { pageHeight, textTop } = sheetMetrics(sheet);
  const bottomEdge = pageHeight - textTop;
  let top = startTop;
  let current = sheet;
  while (top + height > bottomEdge + 0.5) {
    const next = adjacentSheet(current, "next");
    if (!next) break;
    const layer = freeLayerOf(next);
    if (!layer) break;
    top -= pageHeight;
    layer.appendChild(continuedCopy(wrap, top));
    current = next;
  }
  top = startTop;
  current = sheet;
  while (top < -textTop - 0.5) {
    const prev = adjacentSheet(current, "previous");
    if (!prev) break;
    const layer = freeLayerOf(prev);
    if (!layer) break;
    top += pageHeight;
    layer.appendChild(continuedCopy(wrap, top));
    current = prev;
  }
}

/**
 * Mettere ogni elemento libero alla stessa altezza che ha nell'editor: il bordo
 * alto si prende dal paragrafo a cui e' appeso, che qui e' disegnato dal
 * navigatore, piu' lo spostamento chiesto. E' la stessa regola dell'editor
 * (`free-style.ts`: ancora disegnata + spostamento), quindi il foglio
 * ricostruisce la pagina di AuraWrite invece di calcolarla per conto suo.
 */
function placeFreeElements(payload: { freePlacement?: FreePlacement[] }): void {
  // Le copie di continuazione si ricostruiscono da zero a ogni giro.
  document.querySelectorAll(".aw-print-free[data-aw-free-cont]").forEach((old) => old.remove());
  for (const p of payload.freePlacement ?? []) {
    const wrap = document.querySelector(`.aw-print-free[data-aw-free-pos="${p.pos}"]:not([data-aw-free-cont])`);
    if (!(wrap instanceof HTMLElement)) continue;
    // L'ancora vale solo se sta DENTRO il foglio dell'elemento. Un elemento
    // libero puo' essere segnato su una pagina e appendersi a un paragrafo della
    // pagina prima (misurato nel documento lungo: una copia su tre faceva cosi',
    // e l'immagine finiva 1200 pixel piu' in basso). Fuori dal foglio non c'e'
    // una posizione da copiare: si lascia il numero gia' scritto.
    const foglio = wrap.closest(".aw-print-sheet");
    if (!(foglio instanceof HTMLElement)) continue;
    const anchor = foglio.querySelector(`[data-aw-pos="${p.anchorPos}"]`);
    if (anchor instanceof HTMLElement) wrap.style.top = `${Math.round(anchor.offsetTop + p.yOff)}px`;
    continueOnOtherSheets(wrap, foglio);
  }
}

function previewLabel(): string {
  try {
    return (getCurrentWindow() as unknown as { label?: string }).label || PREVIEW_LABEL;
  } catch {
    return PREVIEW_LABEL;
  }
}

/** True when this window is the print-preview surface (query OR label). */
export function isPrintPreviewSurface(): boolean {
  if (new URLSearchParams(window.location.search).get("view") === "print-preview") return true;
  const meta = (window as unknown as {
    __TAURI_INTERNALS__?: { metadata?: { windows?: string[]; currentWindow?: { label?: string } } };
  }).__TAURI_INTERNALS__;
  const label = meta?.metadata?.currentWindow?.label;
  return label === PREVIEW_LABEL;
}

/** «1 page» / «N pages» dal numero di fogli presenti nel corpo dell'anteprima. */
function pageCountLabel(body: string): string {
  const n = body.split('class="aw-print-sheet"').length - 1;
  return n === 1 ? "1 page" : `${n} pages`;
}

/** Numero di giro di `load()`: le callback differite del giro vecchio non toccano il documento nuovo. */
let loadRun = 0;

export async function startPrintPreviewWindow(): Promise<void> {
  document.documentElement.classList.add("aw-pv");
  document.body.innerHTML = "";
  document.title = "Print preview";

  const style = document.createElement("style");
  style.id = "aw-print-css";
  style.textContent = `${SHELL_CSS}${PRINT_CSS_ALL}`;
  document.head.appendChild(style);

  const root = document.createElement("div");
  root.id = "aw-pv-root";
  root.innerHTML = previewShellHtml();
  document.body.appendChild(root);

  const elements: PreviewElements = {
    stage: root.querySelector("#pv-stage") as HTMLElement,
    titleEl: root.querySelector("#pv-title") as HTMLElement,
    metaEl: root.querySelector("#pv-meta") as HTMLElement,
    zoomSel: root.querySelector("#pv-zoom") as HTMLSelectElement,
    doc: document.createElement("div"),
  };
  elements.doc.id = "aw-print-doc";
  const printBtn = root.querySelector("#pv-print") as HTMLButtonElement;
  const closeBtn = root.querySelector("#pv-close") as HTMLButtonElement;

  async function load(autoIfAsked: boolean): Promise<void> {
    const run = ++loadRun;
    const payload = await readPreviewPayload();
    if (!payload || !payload.body) {
      elements.stage.innerHTML = '<div class="pv-empty">Nothing to preview yet.</div>';
      document.documentElement.removeAttribute("data-aw-preview");
      return;
    }
    showPreview(elements, payload as PreviewPayload & { body: string }, autoIfAsked, run);
  }

  printBtn.addEventListener("click", triggerWindowPrint);
  closeBtn.addEventListener("click", closePreviewWindow);
  elements.zoomSel.addEventListener("change", () => applyDocZoom(elements.doc, elements.zoomSel));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closePreviewWindow();
    if (e.key === "p" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      triggerWindowPrint();
    }
  });
  // The print panel can reload this webview; tell the editor we are alive so
  // it can rebuild the document (it holds the state, we do not).
  window.addEventListener("afterprint", () => {
    void emit("aw:print-closed", {}).catch(() => undefined);
  });
  void listen("aw:print-refresh", (ev) => {
    const p = ev.payload as { autoPrint?: boolean } | undefined;
    void load(p?.autoPrint !== false);
  }).catch(() => undefined);

  await load(true);
}

export const PRINT_PREVIEW_LABEL = PREVIEW_LABEL;
export { previewLabel };
