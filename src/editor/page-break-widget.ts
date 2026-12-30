import { Decoration, DecorationSet } from "prosemirror-view";
import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

const pageBreakPluginKey = new PluginKey("pageBreakPlugin");

export const pageBreakPlugin = new Plugin({
  key: pageBreakPluginKey,
  props: {
    decorations: (state) => pageBreakDecorations(state),
  },
});

function pageBreakDecorations(state: EditorState): DecorationSet {
  const decorations: Decoration[] = [];

  state.doc.descendants((node, pos) => {
    if (node.type.name === "paragraph" && node.attrs.pageBreakBefore) {
      // Create a widget decoration before the paragraph
      decorations.push(
        Decoration.widget(
          pos,
          (view) => pageBreakWidget(view, pos),
          {
            side: -1,
            key: `pageBreak-${pos}`,
          },
        ),
      );
    }
  });

  return DecorationSet.create(state.doc, decorations);
}

function pageBreakWidget(view: EditorView, pos: number): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "page-break-widget";

  const label = document.createElement("span");
  label.className = "page-break-label";
  label.textContent = "⏎ Page Break";
  wrapper.appendChild(label);

  wrapper.appendChild(pageBreakRemoveButton(view, pos));

  return wrapper;
}

function pageBreakRemoveButton(view: EditorView, pos: number): HTMLButtonElement {
  const removeBtn = document.createElement("button");
  removeBtn.dataset.cmd = "page-break-remove";
  removeBtn.className = "page-break-remove";
  removeBtn.textContent = "×";
  removeBtn.title = "Remove page break";
  removeBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    removePageBreak(view, pos);
  });
  return removeBtn;
}

function removePageBreak(view: EditorView, pos: number): void {
  const { state } = view;
  const node = state.doc.nodeAt(pos);

  if (!node || node.type.name !== "paragraph") return;

  const tr = state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    pageBreakBefore: false,
  });

  view.dispatch(tr);
}
