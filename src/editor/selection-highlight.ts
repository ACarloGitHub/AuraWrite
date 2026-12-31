import { Plugin, PluginKey } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

export const selectionHighlightPluginKey = new PluginKey("selectionHighlight");

function highlightClass(flash: unknown): string {
  return flash ? "selection-ai flash" : "selection-ai";
}

function highlightDecoration(from: number, to: number, flash: unknown): Decoration {
  return Decoration.inline(from, to, { class: highlightClass(flash) });
}

function selectionSetFor(tr: Transaction, set: DecorationSet, meta: unknown): DecorationSet {
  if (meta === "clear") {
    return DecorationSet.empty;
  }
  if (meta && typeof (meta as { from?: unknown }).from === "number") {
    const { from, to, flash } = meta as { from: number; to: number; flash?: unknown };
    return DecorationSet.create(tr.doc, [highlightDecoration(from, to, flash)]);
  }
  return set.map(tr.mapping, tr.doc);
}

export const selectionHighlightPlugin = new Plugin({
  key: selectionHighlightPluginKey,
  state: {
    init(): DecorationSet {
      return DecorationSet.empty;
    },
    apply(tr, set, _oldState, _newState): DecorationSet {
      return selectionSetFor(tr, set, tr.getMeta(selectionHighlightPluginKey));
    },
  },
  props: {
    decorations(state) {
      return selectionHighlightPluginKey.getState(state) ?? DecorationSet.empty;
    },
  },
});
