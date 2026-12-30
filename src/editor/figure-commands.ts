// ============================================================================
// Figure commands — Phase 1 (G3, refactor 2026-08-29). Selection lookup for the
// composite figure node (figure itself, caret inside the caption), attribute
// patches, and the explicit conversions to/from the plain image node.
//
// The figure now CARRIES the photo as attrs and holds the caption text as
// content (canonical ProseMirror pattern). The conversions keep the photo
// attrs invariant — converting must never alter the photo's size or ratio.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import { Fragment, Node as PMNode, type NodeType, type Schema } from "prosemirror-model";
import { NodeSelection, TextSelection, type Transaction } from "prosemirror-state";
import { ensureParagraphAfter, getSelectedElement, setNodeAttrs } from "./element-commands";

const FIGURE_NODE = "figure";

export interface SelectedFigureInfo {
  pos: number;
  node: PMNode;
}

/**
 * The figure carries every photo attr except the legacy `caption` attribute
 * and the hidden-caption memory, which only the bare image keeps.
 */
function figureAttrsFromImage(image: PMNode): Record<string, unknown> {
  const attrs: Record<string, unknown> = { ...image.attrs };
  delete attrs.caption;
  delete attrs.captionMemory;
  return attrs;
}

/**
 * The hidden caption left its text on the image: restore it, so show/hide
 * never loses a word.
 */
function captionFragment(schema: Schema, paragraph: NodeType, image: PMNode): Fragment {
  const memory = String(image.attrs.captionMemory ?? "");
  if (memory) {
    let content: Fragment | undefined;
    try {
      content = Fragment.fromJSON(schema, JSON.parse(memory));
    } catch {
      content = undefined;
    }
    if (content && content.size > 0) return content;
  }
  return Fragment.from([paragraph.create()]);
}

/** The figure node; if the schema refuses it, fall back to an empty caption. */
function createFigure(
  figureType: NodeType,
  attrs: Record<string, unknown>,
  content: Fragment,
  paragraph: NodeType,
): PMNode {
  try {
    return figureType.create(attrs, content);
  } catch {
    return figureType.create(attrs, Fragment.from([paragraph.create()]));
  }
}

/** Replaces the node at `pos` with `replacement` and makes sure a paragraph follows. */
function replaceWithParagraphAfter(
  view: EditorView,
  pos: number,
  size: number,
  replacement: PMNode,
): Transaction {
  const tr = view.state.tr.replaceWith(pos, pos + size, replacement);
  return ensureParagraphAfter(tr, pos + replacement.nodeSize, view.state.schema);
}

/**
 * Keep the caption settings and the text on the bare image: hiding a caption
 * is not deleting it, and showing it again must restore both unchanged.
 */
function bareImageAttrs(figure: PMNode): Record<string, unknown> {
  const attrs: Record<string, unknown> = { ...figure.attrs };
  attrs.captionMemory = JSON.stringify(figure.content.toJSON());
  delete attrs.caption;
  return attrs;
}

/**
 * The figure under a NodeSelection, the figure owning the selected inner
 * image, or the figure enclosing the caret (caption editing).
 */
export function getSelectedFigure(view: EditorView): SelectedFigureInfo | null {
  return getSelectedElement(view, [FIGURE_NODE]);
}

/** Patch figure attrs (captionLayout / captionGap / photo style, etc.). */
export function setFigureAttrs(view: EditorView, patch: Record<string, unknown>): boolean {
  const info = getSelectedFigure(view);
  if (!info) return false;
  return setNodeAttrs(view, info.pos, { ...info.node.attrs, ...patch });
}

/**
 * Convert the selected bare image into a figure with its remembered caption
 * text, or an empty editable one. The photo moves into the figure attrs
 * unchanged; the caption is a real paragraph and the caret lands inside it so
 * typing starts immediately. This is the "Show caption" gesture.
 */
export function addCaptionToImage(view: EditorView, focus = true): boolean {
  const { selection } = view.state;
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== "image") {
    return false;
  }
  const image = selection.node;
  const schema = view.state.schema;
  const figureType = schema.nodes[FIGURE_NODE];
  const paragraph = schema.nodes.paragraph;
  if (!figureType || !paragraph) return false;

  const figAttrs = figureAttrsFromImage(image);
  const content = captionFragment(schema, paragraph, image);
  const figure = createFigure(figureType, figAttrs, content, paragraph);

  const pos = selection.from;
  let tr = replaceWithParagraphAfter(view, pos, image.nodeSize, figure);
  // Caret inside the caption (first text position), ready to type.
  const $caret = tr.doc.resolve(pos + 1);
  tr = tr.setSelection(TextSelection.near($caret, 1));
  view.dispatch(tr);
  if (focus) view.focus();
  return true;
}

/**
 * Convert a figure back into a bare image: the caption is hidden, not deleted.
 * The settings stay on the image and the text goes into `captionMemory`, so
 * showing it again restores both. Photo attrs unchanged.
 */
export function removeFigureCaption(view: EditorView): boolean {
  const info = getSelectedFigure(view);
  if (!info) return false;
  const figure = info.node;
  const pos = info.pos;
  const schema = view.state.schema;
  const imageType = schema.nodes.image;
  const paragraph = schema.nodes.paragraph;
  if (!imageType || !paragraph) return false;

  const bareImage = imageType.create(bareImageAttrs(figure));

  let tr = replaceWithParagraphAfter(view, pos, figure.nodeSize, bareImage);
  tr = tr.setSelection(NodeSelection.create(tr.doc, pos));
  view.dispatch(tr);
  view.focus();
  return true;
}
