// ============================================================================
// Paragraph mode — the Paragraph button opens the one secondary bar.
//
// A paragraph is not a selected object, but it has a DOM block the panel can
// hang above: this module holds the mode, finds the caret's paragraph/heading
// and keeps the Home button's pressed state. The category engine does the rest.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { setPressed } from "../ui/pressed";

const TEXT_BLOCKS = ["paragraph", "heading"];
let open = false;

function button(): HTMLButtonElement | null {
  return document.getElementById("btn-spacing") as HTMLButtonElement | null;
}

export function isParagraphMode(): boolean {
  return open;
}

export function setParagraphMode(value: boolean): void {
  open = value;
  setPressed(button(), value);
}

export function setupParagraphMode(onChange: () => void): void {
  button()?.addEventListener("click", () => {
    setParagraphMode(!open);
    onChange();
  });
  setParagraphMode(false);
}

/** The DOM block of the caret's paragraph or heading, for the panel anchor. */
export function textBlockAt(view: EditorView): HTMLElement | null {
  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (!TEXT_BLOCKS.includes(node.type.name)) continue;
    const dom = view.nodeDOM($from.before(depth));
    return dom instanceof HTMLElement ? dom : null;
  }
  return null;
}

export function hasParagraphTarget(view: EditorView): boolean {
  return textBlockAt(view) !== null;
}