// ============================================================================
// Project list drag — the manual order of the "Select a project" list
// ============================================================================
// Only alive in the Manual sort mode: the order is stored in `order_index` and
// the database hands the list back in that order. A gesture that starts in
// another mode would be undone by the next render, so the list never accepts a
// drag unless it is drawn in Manual.

import Sortable from "sortablejs";
import { updateProjectsOrder, getProjects } from "../database/db";
import { setProjects } from "./project-state";
import { setProjectSortMode } from "./project-order";
import { renderProjectsList } from "./project-render";

/** The order the drag left in the list: the rows with an id, numbered from zero. */
function projectOrderOf(listEl: HTMLElement): [string, number][] {
  return Array.from(listEl.querySelectorAll<HTMLElement>(".project-item"))
    .filter((el) => !!el.dataset.id)
    .map((el, i) => [el.dataset.id!, i] as [string, number]);
}

/** Saves the dragged order, reads the list back, and redraws it in Manual order either way. */
async function saveProjectOrder(listEl: HTMLElement): Promise<void> {
  const order = projectOrderOf(listEl);

  if (order.length === 0) return;
  try {
    await updateProjectsOrder(order);
    setProjects(await getProjects());
  } catch (e) {
    console.error("[projects] saving the manual order failed:", e);
  }
  // Redraw from the model either way: on success the new order, on failure
  // the stored one — never a row left where the database does not have it.
  setProjectSortMode("manual");
  renderProjectsList();
}

export function initProjectListSortable(listEl: HTMLElement): void {
  new Sortable(listEl, {
    animation: 200,
    draggable: ".project-item",
    handle: ".drag-handle-project",
    ghostClass: "sortable-ghost",
    chosenClass: "sortable-chosen",
    dragClass: "sortable-drag",
    forceFallback: true,
    onEnd: () => saveProjectOrder(listEl),
  });
}