/**
 * Test hooks — the doors the verification tool walks through.
 *
 * Why these exist: the tool must open a prepared document, show the print
 * preview and read back what the engine calculated, on command, without a hand
 * on the mouse. Those actions already exist in the program, but only as buttons
 * (and one of them, File > Open, behind a system dialog). The hooks call the
 * SAME functions the buttons call; they add no behaviour and change no pixel, so
 * what the tool measures is what a person would see.
 *
 * Where they are reachable from: only from inside the window, i.e. from a script
 * running in this webview. That is the same reach the AI panel already has, and
 * it requires the engine's remote-debugging port, which a normal launch never
 * opens (the tool opens it with an environment variable).
 *
 * One hook per commit, one test per hook — the discipline lives in
 * `wiki/concepts/verification-tools.md`.
 */
import { invoke } from "@tauri-apps/api/core";
import type { EditorView } from "prosemirror-view";
import { NodeSelection } from "prosemirror-state";
import { applyDocumentJson, installDocument } from "./document-loader";
import { parseHTML } from "./editor";
import { fromDocx, toDocx, Packer } from "../formats/docx";
import { toHTML } from "../formats/html";
import { effectiveDocumentLanguage } from "./document-language";
import { freeAnchorState } from "./free-layout-plugin";
import { freeWrapDiagnosis, freeWrapState, pageGeometry } from "./pagination-cassie-plugin";
import { calculatePageBreaks, getPageFormat, setPageFormat, PAGE_FORMATS } from "./pagination-cassie";
import { getMargins } from "./pagination-state";
import { getPageDecor, setPageDecor, type PageDecor } from "./page-decor";
import { describeUiCommands, describeUiExclusions, indicateControl, runUiCommand } from "../ui/commands";
import { executeTool } from "../ai-panel/tools";

/** What a hook answers: the tool never has to guess whether it worked. */
export interface HookResult {
  ok: boolean;
  error?: string;
  [extra: string]: unknown;
}

export interface TestHooks {
  /** Read a stored document (ProseMirror JSON) from `path` and open it. */
  openDocument(path: string): Promise<HookResult>;
  /** Read a DOCX from `path`, convert it with the same importer as File > Open, and open it. */
  openDocx(path: string): Promise<HookResult>;
  /**
   * The numbers as they are right now: the reservation pieces the screen has
   * measured and painted, and the ones the engine books (page breaks and the
   * band of every free element). Read-only.
   */
  measures(ricalcola?: boolean): HookResult;
  /**
   * The page frame as the screen has it: where every divider's text stopped,
   * where the next page's content must start, and how much the divider had to
   * fill. Read-only. One check answers "is every page exactly one page tall?".
   */
  pageFrame(): HookResult;
  /** Change the page format (a4 / a3 / letter) and measure again. */
  pageFormat(id?: string): HookResult;
  /**
   * The sheet's decoration, through the door the Margins panel uses: no patch
   * reads it, a patch changes it (null on a field removes that decoration).
   */
  pageDecor(patch?: Partial<PageDecor>): HookResult;
  /** Export the CURRENT document to DOCX at `path` — the export button's own chain. */
  exportDocx(path: string): Promise<HookResult>;
  /** Export the CURRENT document to HTML at `path` — the export button's own chain. */
  exportHtml(path: string): Promise<HookResult>;
  /**
   * The interface commands, the same table the assistant's `ui_command` tool
   * runs: name, area, what, and whether it takes a value. Read-only.
   */
  uiCommands(): HookResult;
  /** Run one interface command, or write a value into it. */
  uiCommand(name: string, action?: "click" | "set", value?: string): HookResult;
  /** Point at a control for a moment without running it. */
  uiIndicate(name: string): HookResult;
  /**
   * Run the ASSISTANT'S TOOL, not the table behind it: the same `executeTool`
   * the chat calls, with the same arguments, answering with what the model would
   * read. The card and the follow-up prompt both render `String(result.result)`,
   * so the shape of that string is part of the contract — and this is the only
   * door that can see it.
   */
  uiTool(action: string, name?: string, value?: string, extra?: Record<string, unknown>): Promise<HookResult>;
  /**
   * Run the assistant's `editor_edit` tool with the given arguments: the same
   * `executeTool` the chat calls. Needed because inserting an image depends on the
   * asset command and on the importer, which no hook can see from the DOM alone.
   */
  editorTool(args: Record<string, unknown>): Promise<HookResult>;
  /**
   * The element the editor has selected, with its measure: node type, position,
   * width and height. Read-only. Exists because "the attribute changed" and "the
   * picture changed" are two different facts, and only the document can say the
   * first one.
   */
  selectedElement(): HookResult;
  /**
   * The document as ProseMirror has it. Read-only, and the only way a proof can
   * read an attribute that is not on screen: a table's `colwidth` lives in the
   * cells, not in the class of a node, and "the node says so" is the fact a
   * measure has to be checked against.
   */
  documentJson(): HookResult;
}

declare global {
  interface Window {
    __aurawrite_test_hooks?: TestHooks;
  }
}

function documentCounts(view: EditorView): { blocks: number; words: number } {
  return {
    blocks: view.state.doc.childCount,
    words: view.state.doc.textContent.trim().split(/\s+/).filter(Boolean).length,
  };
}

function base64Buffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function screenMeasures(screen: ReturnType<typeof freeWrapState>) {
  return {
    painted: screen.painted,
    republishLeft: screen.republishLeft,
    conta: screen.conta,
    bands: screen.bands.map((b) => ({
      pos: b.pos, insertPos: b.insertPos, marginTop: b.marginTop,
      side: b.side, widthPx: b.widthPx, heightPx: b.heightPx, full: b.full,
      // Su quali pagine dipinte la riserva accorcia davvero: piu' di un
      // numero vuol dire che scavalca un confine di pagina, e che il foglio
      // dopo riceve il suo pezzo invece di ricavarlo da se'.
      pagine: b.pieces.map((p) => p.page),
    })),
  };
}

function engineMeasures(engine: ReturnType<typeof calculatePageBreaks>) {
  return {
    pages: engine.totalPages,
    breaks: engine.breaks.length,
    // Quante volte la regola della pagina ha gia' spostato un'immagine,
    // e se ne ha rifiutata una perche' il movimento tornava a chiedere
    // lo stesso spostamento (oscillazione).
    anchorFix: freeAnchorState(),
    free: engine.freeGeometry.map((g) => ({
      pos: g.pos, page: g.page, top: Math.round(g.top), anchorTop: Math.round(g.anchorTop),
      heightPx: Math.round(g.heightPx), level: g.level,
      band: g.band ? { side: g.band.side, widthPx: g.band.widthPx, y0: Math.round(g.band.y0), y1: Math.round(g.band.y1), insertPos: g.band.insertPos } : null,
    })),
  };
}

function pageFrameReport() {
  const format = getPageFormat();
  const margins = getMargins();
  const rows = pageGeometry();
  // "exact" means: the divider, as it is now, puts the next page's
  // content exactly on the line it must start from. No arithmetic is
  // left to the reader.
  const exact = rows.every(
    (r) => Math.abs(r.top + margins.bottom + r.fill + r.rest - r.wanted) < 1.5,
  );
  return {
    format: {
      id: format.id,
      width: format.widthPx,
      height: format.heightPx,
      header: format.headerPx,
      footer: format.footerPx,
    },
    contentHeight:
      format.heightPx - margins.top - margins.bottom - format.headerPx - format.footerPx,
    margins,
    pages: rows.length + 1,
    frame: rows,
    exact,
  };
}

async function exportDocxTo(view: EditorView, path: string): Promise<{ bytes: number }> {
  // The SAME chain as File > Export Word: toDocx -> Packer -> save_binary_file.
  const docxDoc = await toDocx(view.state.doc);
  const base64 = await Packer.toBase64String(docxDoc);
  await invoke("save_binary_file", { path, base64Content: base64 });
  return { bytes: Math.floor((base64.length * 3) / 4) };
}

async function exportHtmlTo(view: EditorView, path: string): Promise<{ chars: number }> {
  // The SAME chain as File > Export HTML: toHTML -> save_document.
  const html = await toHTML(view.state.doc, { language: effectiveDocumentLanguage() });
  await invoke("save_document", { path, content: html });
  return { chars: html.length };
}

function selectedElementInfo(view: EditorView) {
  const { selection } = view.state;
  const isNode = selection instanceof NodeSelection;
  const node = isNode ? selection.node : selection.$from.parent;
  return {
    isNodeSelection: isNode,
    type: node.type.name,
    pos: isNode ? selection.from : selection.$from.pos,
    attrs: {
      width: node.attrs.width ?? null,
      height: node.attrs.height ?? null,
      aspectLocked: node.attrs.aspectLocked ?? null,
      src: node.attrs.src ?? null,
      // La posizione di un elemento libero: senza, una prova non può dire se
      // box-x ha scritto davvero o solo nel campo.
      free: node.attrs.free ?? null,
      // Il livello di disegno: la prova del comando `depth` lo legge dal nodo.
      zLevel: node.attrs.zLevel ?? null,
    },
  };
}

function toolOutcome(outcome: Awaited<ReturnType<typeof executeTool>>): HookResult {
  return {
    ok: !outcome.error,
    error: outcome.error,
    result: outcome.result,
    isText: typeof outcome.result === "string",
  };
}

function createTestHooks(view: EditorView): TestHooks {
  return {
    async openDocument(path: string): Promise<HookResult> {
      try {
        const text = await invoke<string>("load_document", { path });
        applyDocumentJson(view, text);
        return { ok: true, ...documentCounts(view) };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    async openDocx(path: string): Promise<HookResult> {
      try {
        const b64 = await invoke<string>("load_binary_file", { path });
        const html = await fromDocx(base64Buffer(b64));
        installDocument(view, parseHTML(html));
        return { ok: true, ...documentCounts(view) };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    measures(ricalcola = false): HookResult {
      try {
        const screen = freeWrapState();
        // Su richiesta, la misura si fa ADESSO: e' il modo di distinguere "la
        // misura non trova niente" da "nessuno l'ha piu' chiesta".
        if (ricalcola) {
          window.dispatchEvent(new Event("aurawrite:editor-metrics-changed"));
        }
        const engine = calculatePageBreaks(view.state.doc, getMargins());
        return {
          ok: true,
          diagnosis: freeWrapDiagnosis(view),
          screen: screenMeasures(screen),
          engine: engineMeasures(engine),
        };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    pageFrame(): HookResult {
      try {
        return { ok: true, ...pageFrameReport() };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    pageFormat(id?: string): HookResult {
      try {
        if (id) setPageFormat(id);
        return { ok: true, current: getPageFormat().id, formats: Object.keys(PAGE_FORMATS) };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    pageDecor(patch?: Partial<PageDecor>): HookResult {
      try {
        if (patch) setPageDecor(patch);
        return { ok: true, decor: getPageDecor() };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    async exportDocx(path: string): Promise<HookResult> {
      try {
        return { ok: true, ...(await exportDocxTo(view, path)) };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    async exportHtml(path: string): Promise<HookResult> {
      try {
        return { ok: true, ...(await exportHtmlTo(view, path)) };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    uiCommands(): HookResult {
      try {
        return { ok: true, commands: describeUiCommands(), exclusions: describeUiExclusions() };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    uiCommand(name: string, action: "click" | "set" = "click", value?: string): HookResult {
      const outcome = runUiCommand(name, action, value);
      return outcome.ok ? { ok: true, name, action } : { ok: false, name, action, error: outcome.error };
    },

    uiIndicate(name: string): HookResult {
      const pointed = indicateControl(name);
      return pointed.ok
        ? { ok: true, name, rect: pointed.rect }
        : { ok: false, name, error: pointed.error };
    },

    selectedElement(): HookResult {
      try {
        return { ok: true, ...selectedElementInfo(view) };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    documentJson(): HookResult {
      try {
        return { ok: true, doc: view.state.doc.toJSON() };
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    async editorTool(args: Record<string, unknown>): Promise<HookResult> {
      try {
        const outcome = await executeTool({ name: "editor_edit", arguments: args }, { editorView: view });
        return toolOutcome(outcome);
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },

    async uiTool(action: string, name?: string, value?: string, extra?: Record<string, unknown>): Promise<HookResult> {
      try {
        const args: Record<string, unknown> = { action, ...(extra ?? {}) };
        if (name !== undefined) args.name = name;
        if (value !== undefined) args.value = value;
        const outcome = await executeTool({ name: "ui_command", arguments: args }, { editorView: view });
        return toolOutcome(outcome);
      } catch (e) {
        return { ok: false, error: `${e}` };
      }
    },
  };
}

export function installTestHooks(view: EditorView): void {
  window.__aurawrite_test_hooks = createTestHooks(view);
}
