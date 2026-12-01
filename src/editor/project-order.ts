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
  { value: "date-desc", label: "Data (più recenti prima)" },
  { value: "date-asc", label: "Data (più vecchi prima)" },
  { value: "alpha", label: "A → Z" },
  { value: "manual", label: "Manuale" },
];

const STORAGE_KEY = "aurawrite-project-sort";

export function getProjectSortMode(): ProjectSortMode {
  const saved = localStorage.getItem(STORAGE_KEY);
  const found = PROJECT_SORT_OPTIONS.find((o) => o.value === saved);
  return found ? found.value : "date-desc";
}

export function setProjectSortMode(mode: ProjectSortMode): void {
  localStorage.setItem(STORAGE_KEY, mode);
}

/** A copy in the chosen order; manual leaves the database order untouched. */
export function sortProjects(list: Project[], mode: ProjectSortMode): Project[] {
  const copy = [...list];
  switch (mode) {
    case "date-desc":
      return copy.sort((a, b) => b.updated_at - a.updated_at);
    case "date-asc":
      return copy.sort((a, b) => a.updated_at - b.updated_at);
    case "alpha":
      // Italian comparison: accents count as their letter, case is ignored.
      return copy.sort((a, b) => a.name.localeCompare(b.name, "it", { sensitivity: "base" }));
    case "manual":
    default:
      return copy;
  }
}