export interface ProjectOption {
  id: string;
  name: string;
}

export interface ProjectScopedItem {
  projectId: string | null;
}

export interface ShellTaskItem extends ProjectScopedItem {
  id: string;
  title: string;
}

export interface ShellActivityItem extends ProjectScopedItem {
  id: string;
  text: string;
}

export interface ShellCardItem {
  id: string;
  title: string;
  projectId: string | null;
}

export function normalizeProjectFocus(projectFocus: string | null): string | null {
  if (projectFocus === null) {
    return null;
  }
  const trimmed = projectFocus.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function filterScopedItems<T extends ProjectScopedItem>(
  items: readonly T[],
  projectFocus: string | null,
): readonly T[] {
  const focus = normalizeProjectFocus(projectFocus);
  if (focus === null) {
    return items;
  }
  return items.filter((item) => item.projectId === focus);
}

export function filterTasksByProject(
  tasks: readonly ShellTaskItem[],
  projectFocus: string | null,
): readonly ShellTaskItem[] {
  return filterScopedItems(tasks, projectFocus);
}

export function filterActivityByProject(
  activity: readonly ShellActivityItem[],
  projectFocus: string | null,
): readonly ShellActivityItem[] {
  return filterScopedItems(activity, projectFocus);
}

export function selectVisibleCards(
  cards: readonly ShellCardItem[],
  _projectFocus: string | null,
): readonly ShellCardItem[] {
  return cards;
}

export function shouldShowCardProjectChip(
  card: Pick<ShellCardItem, "projectId">,
): boolean {
  return card.projectId !== null && card.projectId.trim().length > 0;
}

export function resolveProjectName(
  projects: readonly ProjectOption[],
  projectId: string | null,
): string | null {
  if (projectId === null || projectId.length === 0) {
    return null;
  }
  const project = projects.find((option) => option.id === projectId);
  return project === undefined ? null : project.name;
}

export function getCardProjectChipLabel(
  card: ShellCardItem,
  projects: readonly ProjectOption[],
): string | null {
  if (!shouldShowCardProjectChip(card)) {
    return null;
  }
  const projectId = card.projectId as string;
  return resolveProjectName(projects, projectId) ?? projectId;
}

export interface ComposerScope {
  projectId: string | null;
  projectName: string | null;
}

export function resolveComposerScope(
  projects: readonly ProjectOption[],
  projectFocus: string | null,
): ComposerScope {
  const projectId = normalizeProjectFocus(projectFocus);
  if (projectId === null) {
    return { projectId: null, projectName: null };
  }
  return {
    projectId,
    projectName: resolveProjectName(projects, projectId),
  };
}
