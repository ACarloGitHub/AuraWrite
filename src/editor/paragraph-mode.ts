// ============================================================================
// Paragraph mode — the Paragraph button opens the Paragraph toolbar.
//
// Paragraph is a toolbar of its own, not a section of the object bar. This
// module holds the mode and keeps the Home button's pressed state; the shared
// category engine builds and positions its categories.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { setPressed } from "../ui/pressed";

const TEXT_BLOCKS = ["paragraph", "heading"];
/** The Paragraph button of the first bar: its `aria-pressed` is the mode. */
const PARAGRAPH_BUTTON = "btn-spacing";
let open = false;

function button(): HTMLButtonElement | null {
  return document.getElementById(PARAGRAPH_BUTTON) as HTMLButtonElement | null;
}

export function isParagraphMode(): boolean {
  return open;
}

export function setParagraphMode(value: boolean): void {
  open = value;
  setPressed(button(), value);
}

/** One click on the Paragraph button: the mode flips and the change runs. */
function toggleParagraphMode(onChange: () => void): void {
  setParagraphMode(!open);
  onChange();
}

export function setupParagraphMode(onChange: () => void): void {
  button()?.addEventListener("click", () => toggleParagraphMode(onChange));
  setParagraphMode(false);
}

/** Whether the node is one of the text blocks the Paragraph bar belongs to. */
function isTextBlockName(name: string): boolean {
  return TEXT_BLOCKS.includes(name);
}

/** The DOM element of the block that starts at that position, or null when it is not one. */
function blockElementAt(view: EditorView, pos: number): HTMLElement | null {
  const dom = view.nodeDOM(pos);
  return dom instanceof HTMLElement ? dom : null;
}

/** The DOM block of the caret's paragraph or heading, for the panel anchor. */
export function textBlockAt(view: EditorView): HTMLElement | null {
  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (!isTextBlockName(node.type.name)) continue;
    return blockElementAt(view, $from.before(depth));
  }
  return null;
}

export function hasParagraphTarget(view: EditorView): boolean {
  return textBlockAt(view) !== null;
}