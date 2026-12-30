// ============================================================================
// Row height — drag the line under a row, the way a column border is dragged.
//
// The height is a MINIMUM (Word's `w:trHeight` with "at least"): the row grows when
// its cells need more room, and asking for less never squeezes the text. The value
// lives on the row (`rowHeight`, px) so it survives saving, and it is drawn as the
// row's CSS height. EdenText's `tableRowResize` has the same semantics.
// ============================================================================

import type { EditorView } from "prosemirror-view";
import type { Node as PMNode } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";

/** How close to the row's bottom edge the pointer has to be to grab it. */
const EDGE_PX = 5;
/** A row cannot be dragged shorter than this; below it the cells are not usable. */
const MIN_ROW_PX = 18;

interface Drag {
  view: EditorView;
  rowPos: number;
  startY: number;
  startHeight: number;
}

/** La riga `<tr>` più vicina al bersaglio dell'evento, o null. */
function closestRow(target: HTMLElement | null): HTMLTableRowElement | null {
  return (target?.closest("tr") as HTMLTableRowElement | null) ?? null;
}

/** The row node under a `<tr>`, and its position in the document. */
function rowInfo(view: EditorView, row: HTMLTableRowElement): { pos: number; node: PMNode } | null {
  let start: number;
  try {
    start = view.posAtDOM(row, 0);
  } catch {
    return null;
  }
  const $pos = view.state.doc.resolve(start);
  const node = $pos.parent;
  if (!node || node.type.name !== "table_row") return null;
  return { pos: $pos.before(), node };
}

/** Il puntatore è a non più di EDGE_PX dal bordo inferiore della riga. */
function nearBottom(row: HTMLTableRowElement, clientY: number): boolean {
  return Math.abs(clientY - row.getBoundingClientRect().bottom) <= EDGE_PX;
}

/** L'altezza voluta dal trascinamento: arrotondata, mai sotto MIN_ROW_PX. */
function draggedHeight(startHeight: number, startY: number, clientY: number): number {
  return Math.max(MIN_ROW_PX, Math.round(startHeight + (clientY - startY)));
}

/** Scrive `rowHeight` sulla riga a `rowPos`, solo se il valore cambia. */
function applyRowHeight(view: EditorView, rowPos: number, height: number): void {
  const { state } = view;
  const node = state.doc.nodeAt(rowPos);
  if (!node || node.type.name !== "table_row") return;
  if (node.attrs.rowHeight === height) return;
  view.dispatch(state.tr.setNodeMarkup(rowPos, undefined, { ...node.attrs, rowHeight: height }));
}

/** Accende o spegne il cursore del plugin sul DOM della vista. */
function setRowCursor(view: EditorView, wanted: string): void {
  if (view.dom.style.cursor !== wanted) view.dom.style.cursor = wanted;
}

export function createRowHeightPlugin(): Plugin {
  let drag: Drag | null = null;

  const onMove = (event: MouseEvent): void => {
    if (!drag) return;
    event.preventDefault();
    const height = draggedHeight(drag.startHeight, drag.startY, event.clientY);
    applyRowHeight(drag.view, drag.rowPos, height);
  };

  const onUp = (): void => {
    drag = null;
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };

  return new Plugin({
    key: new PluginKey("tableRowHeight"),
    props: {
      handleDOMEvents: {
        mousedown(view: EditorView, event: MouseEvent) {
          const target = event.target as HTMLElement | null;
          const row = closestRow(target);
          if (!row) return false;
          const rect = row.getBoundingClientRect();
          if (!nearBottom(row, event.clientY)) return false;

          const info = rowInfo(view, row);
          if (!info) return false;

          drag = { view, rowPos: info.pos, startY: event.clientY, startHeight: Math.round(rect.height) };
          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
          event.preventDefault();
          return true;
        },

        // The pointer says what the line does, before anything is clicked.
        mousemove(view: EditorView, event: MouseEvent) {
          if (drag) return false;
          const target = event.target as HTMLElement | null;
          const row = closestRow(target);
          const near = !!row && nearBottom(row, event.clientY);
          const wanted = near ? "row-resize" : "";
          setRowCursor(view, wanted);
          return false;
        },
      },
    },
  });
}
