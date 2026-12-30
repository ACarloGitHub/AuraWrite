// ============================================================================
// Project list order — how the "Select a project" list is sorted
// ============================================================================
// Four modes, one stored choice. Date and alphabetical are decided here, in
// the renderer, and never touch the database; the manual order lives in the
// `order_index` column and arrives already sorted, so `sortProjects` leaves the
// array alone in that mode.

import type { Project } from "../types/database";

export type ProjectSortMode = "date-desc" | "date-asc" | "alpha" | "manual";

export interface ProjectSortOption {
  value: ProjectSortMode;
  label: string;
}

/** The words of the dropdown, in the language of the interface. */
export const PROJECT_SORT_OPTIONS: ProjectSortOption[] = [
  { value: "date-desc", label: "Date (newest first)" },
  { value: "date-asc", label: "Date (oldest first)" },
  { value: "alpha", label: "A → Z" },
  { value: "manual", label: "Manual" },
];

const STORAGE_KEY = "aurawrite-project-sort";

/** The mode the stored value names, or the default when it is missing or unknown. */
function modeFrom(value: string | null): ProjectSortMode {
  const found = PROJECT_SORT_OPTIONS.find((o) => o.value === value);
  return found ? found.value : "date-desc";
}

export function getProjectSortMode(): ProjectSortMode {
  return modeFrom(localStorage.getItem(STORAGE_KEY));
}

export function setProjectSortMode(mode: ProjectSortMode): void {
  localStorage.setItem(STORAGE_KEY, mode);
}

/** Updated time, oldest first, for the date orderings. */
function byUpdatedAt(a: Project, b: Project): number {
  return a.updated_at - b.updated_at;
}

/** Italian alphabetical comparison: accents count as their letter, case is ignored. */
function compareProjectNames(a: Project, b: Project): number {
  return a.name.localeCompare(b.name, "it", { sensitivity: "base" });
}

/** A copy in the chosen order; manual leaves the database order untouched. */
export function sortProjects(list: Project[], mode: ProjectSortMode): Project[] {
  const copy = [...list];
  switch (mode) {
    case "date-desc":
      return copy.sort((a, b) => byUpdatedAt(b, a));
    case "date-asc":
      return copy.sort(byUpdatedAt);
    case "alpha":
      return copy.sort(compareProjectNames);
    case "manual":
    default:
      return copy;
  }
}

// ---------------------------------------------------------------------------
// Moving a project by name (the pure half; project-move.ts writes).
// ---------------------------------------------------------------------------

export interface ProjectMove {
  id: string;
  /** 0-based position in the manual order. */
  index: number;
  /** How many projects there are, it included. */
  of: number;
}

export type ProjectResolution =
  | { ok: true; move: ProjectMove }
  | { ok: false; reason: string };

const sameProjectName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The projects whose name matches `wanted`, trimmed and case ignored. */
function matchingProjects(list: readonly Project[], wanted: string): Project[] {
  return list.filter((project) => sameProjectName(project.name, wanted));
}

/** The refusal when no project or more than one matches, or null when exactly one does. */
function refusalFor(named: readonly Project[], wanted: string): ProjectResolution | null {
  if (named.length === 0) return { ok: false, reason: `No project is named "${wanted}".` };
  if (named.length > 1) {
    return { ok: false, reason: `${named.length} projects are named "${wanted}": cannot tell which one.` };
  }
  return null;
}

/** The other projects by `order_index`, the one with `id` excluded. */
function otherProjects(list: readonly Project[], id: string): Project[] {
  return list
    .filter((other) => other.id !== id)
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
}

/** The 0-based landing index from a 1-based position, clamped to `count` others. */
function landingIndex(position: number, count: number): number {
  const asked = Math.round(Number(position));
  return Number.isFinite(asked) ? Math.max(0, Math.min(count, asked - 1)) : count;
}

/**
 * Find the project `name` refers to and where it goes in the manual order.
 *
 * `position` is 1-based as a person counts; past the end it lands last. Two
 * projects with the same name cannot be told apart by name: the move is refused.
 */
export function resolveProjectMove(
  list: readonly Project[],
  name: string,
  position: number,
): ProjectResolution {
  const wanted = (name ?? "").trim();
  if (!wanted) return { ok: false, reason: "move needs the project's name (the `name` argument)." };
  const named = matchingProjects(list, wanted);
  const refusal = refusalFor(named, wanted);
  if (refusal) return refusal;
  const project = named[0];
  const siblings = otherProjects(list, project.id);
  const index = landingIndex(position, siblings.length);
  return { ok: true, move: { id: project.id, index, of: siblings.length + 1 } };
}