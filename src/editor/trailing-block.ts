// ============================================================================
// Trailing block — a document may not end with a table.
//
// A table is isolating: with nothing after it there is no place to put the caret,
// so the user cannot click below it, cannot type past it and cannot add a
// paragraph after it. Both word processors keep an empty paragraph there (and
// EdenText's `trailingNode` does the same, for tables, boxes and columns).
//
// It is added after the fact rather than created with the table, so a document
// that arrives without it is repaired too, and so deleting it puts it back.
// ============================================================================

import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";
import type { NodeType } from "prosemirror-model";

function endsWithTable(state: EditorState): boolean {
  const last = state.doc.lastChild;
  return Boolean(last && last.type.name === "table");
}

function paragraphNodeOf(state: EditorState): NodeType | null {
  return state.schema.nodes.paragraph ?? null;
}

function appendTrailingParagraph(state: EditorState, paragraph: NodeType): Transaction {
  return state.tr.insert(state.doc.content.size, paragraph.create());
}

export function createTrailingBlockPlugin(): Plugin {
  return new Plugin({
    key: new PluginKey("trailingBlock"),
    appendTransaction(transactions, _oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged)) return null;

      if (!endsWithTable(newState)) return null;

      const paragraph = paragraphNodeOf(newState);
      if (!paragraph) return null;

      return appendTrailingParagraph(newState, paragraph);
    },
  });
}
