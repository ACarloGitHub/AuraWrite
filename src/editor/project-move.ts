// ============================================================================
// Moving a project in the manual order — the half that writes.
//
// `resolveProjectMove` (project-order.ts) decides WHAT moves and where; this file
// writes what the drag of the project list already wrote (`project-list-dnd.ts`):
// `updateProjectsOrder`, the list read back from the database, the order put on
// Manual (a hand-written order cannot be seen under Date or A → Z) and the list
// redrawn.
// ============================================================================

import { getProjects, updateProjectsOrder } from "../database/db";
import type { Project } from "../types/database";
import { projects, setProjects } from "./project-state";
import { setProjectSortMode, resolveProjectMove } from "./project-order";
import { renderProjectsList } from "./project-render";

/** The [id, order] pairs with the moved project at `index`, the rest by order_index. */
function manualOrders(list: readonly Project[], moved: Project, index: number): [string, number][] {
  const rest = list
    .filter((project) => project.id !== moved.id)
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  rest.splice(index, 0, moved);
  return rest.map((project, i) => [project.id, i]);
}

/** Write the manual order and read the projects back; false when the database refuses. */
async function writeManualOrder(orders: [string, number][]): Promise<boolean> {
  try {
    await updateProjectsOrder(orders);
    setProjects(await getProjects());
    return true;
  } catch (e) {
    console.error("[projects] saving the manual order failed:", e);
    return false;
  }
}

/** Put the list on Manual and redraw it, so the written order is on screen. */
function showManualOrder(): void {
  setProjectSortMode("manual");
  renderProjectsList();
}

/** Resolve the name and move the project in the manual order. */
export async function moveProject(name: string, position: number): Promise<{ ok: boolean; text: string }> {
  const resolved = resolveProjectMove(projects, name, position);
  if (!resolved.ok) return { ok: false, text: resolved.reason };
  const { move } = resolved;
  const moved = projects.find((project) => project.id === move.id);
  if (!moved) return { ok: false, text: `No project is named "${name}".` };
  const orders = manualOrders(projects, moved, move.index);
  if (!(await writeManualOrder(orders))) {
    return { ok: false, text: `"${name}" was not moved: the database refused the change.` };
  }
  // Come il trascinamento: senza l'ordine Manuale la posizione scritta non si
  // vedrebbe nella lista.
  showManualOrder();
  return {
    ok: true,
    text: `Moved "${name}" to position ${move.index + 1} of ${move.of} in the Manual order.`,
  };
}
