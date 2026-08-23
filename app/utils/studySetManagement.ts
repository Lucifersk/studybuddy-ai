import type { DashboardLecture, DashboardStudySet } from "../services/dashboardTypes";

export type DashboardLibraryItem = DashboardStudySet | DashboardLecture;
export type StudySetSourceFilter = "all" | "pdf" | "manual" | "lecture";
export type StudySetSort = "updated" | "newest" | "oldest" | "name-asc" | "name-desc";

export function filterAndSortStudySets(
  sets: DashboardLibraryItem[],
  query: string,
  sourceFilter: StudySetSourceFilter,
  sort: StudySetSort,
) {
  const search = query.trim().toLocaleLowerCase();
  const filtered = sets.filter((set) => {
    if (sourceFilter !== "all" && set.sourceType !== sourceFilter) return false;
    if (!search) return true;
    return set.title.toLocaleLowerCase().includes(search)
      || Boolean(set.sourceFileName?.toLocaleLowerCase().includes(search));
  });

  return filtered.toSorted((left, right) => {
    if (sort === "newest") return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime() || left.id.localeCompare(right.id);
    if (sort === "oldest") return new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime() || left.id.localeCompare(right.id);
    if (sort === "name-asc") return left.title.localeCompare(right.title, undefined, { sensitivity: "base" }) || left.id.localeCompare(right.id);
    if (sort === "name-desc") return right.title.localeCompare(left.title, undefined, { sensitivity: "base" }) || left.id.localeCompare(right.id);
    return new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime() || left.id.localeCompare(right.id);
  });
}
