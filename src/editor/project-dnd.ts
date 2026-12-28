// ============================================================================
// Project DnD - drag & drop for multibranch sections and documents
// ============================================================================
// Phase 3, step 5b of the refactoring plan: the FULL dnd domain lives here.
// Step 5a moved the database-writing side (persistMove + drop visuals);
// step 5b adds the SortableJS engine (initSortable + onStart/onMove/onEnd),
// the floating drag label, the shared instances and the gesture state
// (pendingChild / MAX_DEPTH). Dependencies point one way only:
// dnd -> state/db/render (the render edge follows the same accepted
// static-cycle pattern as panel <-> render: hoisted functions only).

import Sortable from "sortablejs";
import { invoke } from "@tauri-apps/api/core";
import { getSections } from "../database/db";
import type { Section } from "../types/database";
import {
  currentProject,
  expandedSections,
  setSections,
  sectionById,
  childSectionsOf,
  computeDepth,
  subtreeHeight,
  isDescendantOf,
} from "./project-state";
import { renderProjectsList } from "./project-render";
import { moveDocumentTo } from "./document-move";

// Multibranch — drag & drop state
export const MAX_DEPTH = 4;
let pendingChild: string | null = null;

// SortableJS instances — recreated on each render
const sectionInstances: Sortable[] = [];
const docSortables: Map<string, Sortable> = new Map();

export function clearDropIndicators(): void {
  setDropIndicator(null, null);
}

export function flashSection(id: string): void {
  const el = document.querySelector(`.section-item[data-id="${id}"]`) as HTMLElement | null;
  if (!el) return;
  el.classList.add("child-flash");
  setTimeout(() => el.classList.remove("child-flash"), 1000);
}

// Drop indicator — one element at a time, updated ONLY when the target or the
// intent changes. No document-wide scan per pointer movement: the gesture
// walks from target to target and the indicator follows the walk.
let indicatorEl: HTMLElement | null = null;
let indicatorKind: "child" | "blocked" | null = null;

function setDropIndicator(el: HTMLElement | null, kind: "child" | "blocked" | null): void {
  if (indicatorEl === el && indicatorKind === kind) return;
  if (indicatorEl) indicatorEl.classList.remove("drop-as-child", "drop-blocked");
  indicatorEl = el;
  indicatorKind = kind;
  if (el && kind) el.classList.add(kind === "child" ? "drop-as-child" : "drop-blocked");
}

/** The row the database receives for the moved section (snake_case, null for the empty fields). */
function sectionUpdatePayload(section: Section) {
  return {
    id: section.id,
    project_id: section.project_id,
    parent_id: section.parent_id ?? null,
    name: section.name,
    order_index: section.order_index,
    bg_color: section.bg_color ?? null,
    text_color: section.text_color ?? null,
    box_style: section.box_style ?? null,
    section_type: section.section_type ?? null,
    created_at: section.created_at,
    updated_at: section.updated_at,
  };
}

// Persisti lo spostamento di una sezione: aggiorna parent_id + order_index
// della sezione spostata, poi ricompatta gli ordini dei fratelli in origine e
// destinazione. Stesso pattern dei documenti cross-section, senza toccare il
// backend Rust. Tauri v2: snake_case in Rust → camelCase in invoke.
export async function persistMove(
  sectionId: string,
  newParentId: string | null,
  newIndex: number
): Promise<boolean> {
  if (!currentProject) return false;
  const section = sectionById(sectionId);
  if (!section) return false;
  const oldParentId = section.parent_id ?? null;

  // Aggiorna modello locale
  section.parent_id = newParentId ?? undefined;
  section.order_index = newIndex;
  section.updated_at = Date.now();

  // Ricompatta ordini destinazione
  const destSiblings = childSectionsOf(newParentId).filter((s) => s.id !== sectionId);
  destSiblings.splice(newIndex, 0, section);
  for (let i = 0; i < destSiblings.length; i++) destSiblings[i].order_index = i;

  // Ricompatta ordini origine se parent cambiato
  const oldSiblingsChanged = oldParentId !== newParentId;
  const oldSiblings = oldSiblingsChanged ? childSectionsOf(oldParentId) : [];
  for (let i = 0; i < oldSiblings.length; i++) oldSiblings[i].order_index = i;

  try {
    // 1) Aggiorna la sezione spostata (parent_id + order_index).
    // NB: Tauri v2 per strutture annidate (section: Section) usa snake_case
    // di default sul payload JS; solo i parametri primitivi dei command sono
    // auto-convertiti a camelCase.
    await invoke("db_update_section", {
      section: sectionUpdatePayload(section),
    });

    // 2) Ricompatta ordini destinazione
    await invoke("db_update_sections_order", {
      orders: destSiblings.map((s) => [s.id, s.order_index]),
    });

    // 3) Se parent cambiato, ricompatta anche origine
    if (oldSiblingsChanged) {
      await invoke("db_update_sections_order", {
        orders: oldSiblings.map((s) => [s.id, s.order_index]),
      });
    }

    // 4) Ricarica sezioni dal DB
    setSections(await getSections(currentProject.id));
    return true;
  } catch (e) {
    console.error("[multibranch] persistMove failed:", e);
    return false;
  }
}

// The floating drag label is gone: with forceFallback the clone follows the
// pointer on its own, and the clone IS the row (see .sortable-drag in
// 10-project.css) — a black tooltip on top of it was noise, and its global
// mousemove listener ran on every move of every session.

// Gesture state for the indicator: skip all DOM work (walk-up, getBoundingClientRect,
// class writes) until the target or the half-intent actually changes.
let lastRelated: Element | null = null;
let lastTopHalf: boolean | null = null;
let lastMoveResult = true;
let gestureTarget: HTMLElement | null = null;
let gestureHeaderRect: DOMRect | null = null;

function resetGestureTracking(): void {
  lastRelated = null;
  lastTopHalf = null;
  lastMoveResult = true;
  gestureTarget = null;
  gestureHeaderRect = null;
  pendingChild = null;
  setDropIndicator(null, null);
}

/** The .section-item a drag target belongs to, walking up from a descendant (or null). */
function findSectionRow(start: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = start;
  while (cur && cur !== document.body) {
    if (cur.classList && cur.classList.contains("section-item")) return cur;
    cur = cur.parentElement;
  }
  return null;
}

/** What the section drag's onMove needs from the Sortable event. */
interface SectionMoveEvent {
  dragged: HTMLElement;
  related: HTMLElement | null;
}

function handleSectionMove(evt: SectionMoveEvent, originalEvent: Event): boolean {
  const draggedId = evt.dragged.dataset.id!;

  // Same target and same half-intent as the last event: nothing to decide.
  // (evt.related is often a descendant — .item-header, .item-name, button
  // — so the comparison is on the node, and the walk-up to the ancestor
  // .section-item runs only when the node changes.)
  const relatedEl = evt.related as HTMLElement | null;
  if (!relatedEl) {
    resetGestureTracking();
    return true;
  }

  let relatedSectionEl: HTMLElement | null = null;
  const targetChanged = relatedEl !== lastRelated;
  if (targetChanged) {
    lastRelated = relatedEl;
    relatedSectionEl = findSectionRow(relatedEl);
    gestureTarget = relatedSectionEl;
    if (!relatedSectionEl) {
      setDropIndicator(null, null);
      return true;
    }
    // One measure per target: the header rect is read when the target
    // changes and reused while the pointer stays on it.
    const headerEl = relatedSectionEl.querySelector(".item-header") as HTMLElement | null;
    gestureHeaderRect = headerEl ? headerEl.getBoundingClientRect() : null;
  } else {
    relatedSectionEl = gestureTarget;
  }
  if (!relatedSectionEl) return true;
  const relatedId = relatedSectionEl.dataset.id!;

  // 50/50: meta' alta dell'header del target = intento FIGLIO.
  if (!gestureHeaderRect) return true;
  const y = (originalEvent as MouseEvent).clientY;
  const topHalf = y - gestureHeaderRect.top < gestureHeaderRect.height / 2;

  if (!targetChanged && topHalf === lastTopHalf) {
    return lastMoveResult;
  }
  lastTopHalf = topHalf;

  if (!topHalf) {
    setDropIndicator(null, null);
    pendingChild = null;
    lastMoveResult = true;
    return true;
  }

  // Validazioni LIVE (feedback col bordo, non a fine drop)
  const wouldDepth = computeDepth(relatedId) + subtreeHeight(draggedId);
  const cycle =
    draggedId === relatedId || isDescendantOf(draggedId, relatedId);
  if (wouldDepth > MAX_DEPTH || cycle) {
    setDropIndicator(relatedSectionEl, "blocked");
    pendingChild = null;
    lastMoveResult = false;
    return false;
  }
  setDropIndicator(relatedSectionEl, "child");
  pendingChild = relatedId;
  lastMoveResult = false;
  return false;
}

/** What the Sortable end event carries for the drop handlers. */
interface SortableEndEvent {
  item: HTMLElement;
  from: HTMLElement;
  to: HTMLElement;
  oldIndex?: number;
  newIndex?: number;
}

async function handleSectionEnd(evt: SortableEndEvent): Promise<void> {
  const draggedId = evt.item.dataset.id!;
  const pendingChildAtEnd = pendingChild;
  pendingChild = null;
  resetGestureTracking();

  if (pendingChildAtEnd) {
    const parentId = pendingChildAtEnd;
    const ok = await persistMove(draggedId, parentId, 0);
    if (ok) {
      expandedSections.add(parentId);
      renderProjectsList();
      flashSection(parentId);
    } else {
      renderProjectsList();
    }
    return;
  }

  const toEl = evt.to as HTMLElement;
  const parentRaw = toEl.dataset.parent ?? "";
  const newParent: string | null = parentRaw === "" ? null : parentRaw;
  const newIndex = evt.newIndex ?? 0;

  if (
    newParent &&
    (newParent === draggedId || isDescendantOf(draggedId, newParent))
  ) {
    renderProjectsList();
    return;
  }

  const ok = await persistMove(draggedId, newParent, newIndex);
  if (!ok) renderProjectsList();
}

async function handleDocumentEnd(evt: SortableEndEvent): Promise<void> {
  const fromSection = evt.from.closest(".section-item") as HTMLElement;
  const toSection = evt.to.closest(".section-item") as HTMLElement;
  const docEl = evt.item as HTMLElement;
  const docId = docEl.dataset.id!;

  // Un gesto che finisce in una posizione impossibile (fuori da ogni
  // lista, bersaglio che non esiste) NON lascia il documento in sospeso
  // fuori dalla sua sezione: la lista si ricostruisce dal modello e il
  // documento torna subito alla sua posizione iniziale.
  if (!fromSection || !toSection) {
    renderProjectsList();
    return;
  }

  const fromSectionId = fromSection.dataset.id!;
  const toSectionId = toSection.dataset.id!;

  if (fromSectionId === toSectionId && evt.oldIndex === evt.newIndex) {
    renderProjectsList();
    return;
  }

  // Persistenza dentro try/catch: se il DB rifiuta, il gesto è annullato
  // e la lista torna alla verità del modello (documento a casa sua).
  try {
    // Dopo il drop la lista mostra già l'ordine nuovo: l'indice finale del
    // documento nella sezione di arrivo si legge da lì.
    const items = Array.from(toSection.querySelectorAll<HTMLElement>(".document-item"));
    const at = items.findIndex((el) => el.dataset.id === docId);
    await moveDocumentTo(docId, toSectionId, at < 0 ? items.length : at);
  } catch (e) {
    console.error("[dnd] document move failed, snapping back:", e);
  }

  renderProjectsList();
}

function initSectionSortables(projectEl: HTMLElement): void {
  // Distruggi TUTTE le istanze sezione prima di re-inizializzare (evita ghost
  // duplicati e listener leak).
  sectionInstances.forEach((s) => s.destroy());
  sectionInstances.length = 0;
  pendingChild = null;

  // Multibranch — un'istanza Sortable per ogni .section-children
  // (root + ogni sezione espansa con figli). Group condiviso, forceFallback
  // per WebView2, handle:".section-drag-handle" isola il drag.
  projectEl.querySelectorAll<HTMLElement>(".section-children").forEach((listEl) => {
    const inst = new Sortable(listEl, {
      group: { name: "sections", pull: true, put: true },
      // Section-specific handle: prevents the section engine from hijacking
      // drags started on a nested document's handle (same-selector conflict).
      handle: ".section-drag-handle",
      draggable: ".section-item",
      animation: 150,
      forceFallback: true,
      fallbackOnBody: true,
      emptyInsertThreshold: 10,
      ghostClass: "sortable-ghost",
      chosenClass: "sortable-chosen",
      dragClass: "sortable-drag",

      onStart(_evt) {
        resetGestureTracking();
      },

      onMove: (evt, originalEvent) => handleSectionMove(evt, originalEvent),

      onEnd: (evt) => handleSectionEnd(evt),
    });
    sectionInstances.push(inst);
  });
}

function initDocumentSortables(projectEl: HTMLElement): void {
  // Document Sortables — una per ogni sezione
  docSortables.forEach((s) => s.destroy());
  docSortables.clear();

  projectEl.querySelectorAll(".section-item").forEach((el) => {
    const sectionEl = el as HTMLElement;
    const sectionId = sectionEl.dataset.id!;
    const docsList = sectionEl.querySelector(".docs-list") as HTMLElement;
    if (!docsList) return;

    const sortable = new Sortable(docsList, {
      group: {
        name: "documents",
        pull: true,
        put: ["documents"],
      },
      animation: 150,
      draggable: ".document-item",
      handle: ".doc-drag-handle",
      ghostClass: "sortable-ghost",
      chosenClass: "sortable-chosen",
      dragClass: "sortable-drag",
      forceFallback: true,
      onEnd: (evt) => handleDocumentEnd(evt),
    });

    docSortables.set(sectionId, sortable);
  });
}

export function initSortable(): void {
  const projectEl = document.querySelector(".project-item.active") as HTMLElement;
  if (!projectEl) return;

  initSectionSortables(projectEl);
  initDocumentSortables(projectEl);
}
