/**
 * Che cosa è acceso nella barra, letto dalla selezione.
 *
 * Perché esiste: i marchi e i blocchi in cui il cursore sta sono fatti del documento, e la
 * barra non li diceva. `btn-bold` dispatchava il grassetto e non dichiarava mai niente, quindi
 * lo stesso pulsante era identico dentro una parola in grassetto e fuori.
 *
 * Un lettore solo, una passata per ogni aggiornamento dell'editor: `syncTextState` è chiamata
 * da `syncSecondaryToolbar` (`toolbar.ts`), cioè dal plugin `imageToolbarSync` di `editor.ts`,
 * che gira a ogni transazione **e** a ogni `view.updateState` (l'apertura di un documento passa
 * da lì). Non c'è nessun ascoltatore nuovo e nessun evento nuovo.
 *
 * Si scrive solo quando il valore cambia: muovere il cursore dentro la stessa parola in
 * grassetto non tocca niente. La regola di lettura è dichiarata sotto, e non è un'opinione.
 */
import type { EditorView } from "prosemirror-view";
import type { MarkType, Node as PMNode, NodeType, ResolvedPos } from "prosemirror-model";
import { setPressed } from "../ui/pressed";

/** L'ultimo valore scritto per ogni controllo: è la guardia contro le scritture inutili. */
const lastWritten = new Map<string, boolean>();

/** I marchi: il fatto è per carattere, quindi conta la selezione intera (vedi `coversMark`). */
const MARK_CONTROLS: ReadonlyArray<readonly [string, string]> = [
  ["btn-bold", "strong"],
  ["btn-italic", "em"],
  ["btn-underline", "underline"],
  ["btn-strikethrough", "strikethrough"],
  // La voce del menu Decorations preme lo stesso marchio del pulsante: due controlli, un fatto.
  ["btn-strikethrough-decor", "strikethrough"],
  ["btn-highlight-toggle", "highlight"],
];

/** I blocchi: il fatto è il nodo che contiene il cursore, come lo legge il loro stesso click. */
const BLOCK_CONTROLS: ReadonlyArray<readonly [string, string]> = [
  ["btn-bullet-list", "bullet_list"],
  ["btn-ordered-list", "ordered_list"],
  ["btn-blockquote", "blockquote"],
  ["btn-blockquote-decor", "blockquote"],
  ["btn-code-block", "code_block"],
  ["btn-code-block-decor", "code_block"],
];

function recordWritten(id: string, on: boolean): boolean {
  if (lastWritten.get(id) === on) return false;
  lastWritten.set(id, on);
  return true;
}

function declare(id: string, on: boolean): void {
  if (!recordWritten(id, on)) return;
  setPressed(document.getElementById(id), on);
}

/**
 * Il marchio è su TUTTA la selezione?
 *
 * Con una selezione mista — metà grassetto — il pulsante resta spento (deciso il 2026-12-13):
 * un pulsante acceso che significa «alcuni» non dice il fatto. Il click, dal canto suo, porta
 * il marchio su tutto, quindi dopo il click lo stato è uno e il pulsante lo dice.
 *
 * A cursore vuoto valgono i marchi che la prossima battuta porterà: quelli memorizzati se ci
 * sono, altrimenti quelli della posizione.
 */
/**
 * Il marchio è su tutto il testo fra `from` e `to`?
 *
 * È la stessa regola in due posti, e deve restarlo: la legge lo stato dei comandi (`coversMark`,
 * qui sotto) e la usa il click che accende e spegne (`toggleMarkWithStored`, `toolbar.ts`). Un
 * pulsante che dice «spento» deve anche accendere: su una selezione mista il marchio si mette su
 * tutto. È il contrario di `toggleMark` di ProseMirror, che toglie appena il marchio c'è da
 * qualche parte — e che quindi, con un pulsante spento, non accendeva niente.
 */
export function markEverywhere(
  doc: PMNode,
  from: number,
  to: number,
  type: MarkType,
): boolean {
  let sawText = false;
  let all = true;
  doc.nodesBetween(from, to, (node) => {
    if (!node.isText) return true;
    sawText = true;
    if (!type.isInSet(node.marks)) all = false;
    return true;
  });
  return sawText && all;
}

function hasMarkAtCaret(state: EditorView["state"], type: MarkType): boolean {
  const { $from } = state.selection;
  const marks = state.storedMarks ?? $from.marks();
  return marks.some((mark) => mark.type === type);
}

function coversMark(view: EditorView, name: string): boolean {
  const { state } = view;
  const type = state.schema.marks[name];
  if (!type) return false;
  const { empty, from, to } = state.selection;
  if (empty) {
    return hasMarkAtCaret(state, type);
  }
  return markEverywhere(state.doc, from, to, type);
}

function hasAncestor($from: ResolvedPos, type: NodeType): boolean {
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type === type) return true;
  }
  return false;
}

/** Il blocco è uno degli antenati del cursore? Lo stesso controllo che fa `handleToggleBlockquote`. */
function insideNode(view: EditorView, name: string): boolean {
  const type = view.state.schema.nodes[name];
  if (!type) return false;
  return hasAncestor(view.state.selection.$from, type);
}

function syncMarkControls(view: EditorView): void {
  for (const [id, mark] of MARK_CONTROLS) declare(id, coversMark(view, mark));
}

function syncBlockControls(view: EditorView): void {
  for (const [id, node] of BLOCK_CONTROLS) declare(id, insideNode(view, node));
}

/** Dichiara i dieci controlli dei marchi e dei blocchi. Idempotente, e a costo di una lettura. */
export function syncTextState(view: EditorView): void {
  syncMarkControls(view);
  syncBlockControls(view);
}