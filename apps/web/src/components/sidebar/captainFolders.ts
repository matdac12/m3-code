import type { EnvironmentId } from "@t3tools/contracts";

/**
 * Captain cards: in project folders, a thread titled "TRACER…" leads its project and the project's
 * other threads list under it.
 */
export function isCaptainThread(thread: { readonly title: string }): boolean {
  return /^\s*tracer\b/i.test(thread.title);
}

/**
 * Takes captains out of Pinned so they list once, in their project. A captain whose project has no
 * folder here stays pinned, or it would not be listed at all.
 */
export function liftPinnedCaptains<
  T extends {
    readonly title: string;
    readonly environmentId: EnvironmentId;
    readonly projectId: string;
  },
>(
  pinned: readonly T[],
  folders: ReadonlyArray<{
    readonly memberProjectRefs: ReadonlyArray<{
      readonly environmentId: EnvironmentId;
      readonly projectId: string;
    }>;
  }>,
): { readonly captains: readonly T[]; readonly pinned: readonly T[] } {
  const lifts = (thread: T) =>
    isCaptainThread(thread) &&
    folders.some((folder) =>
      folder.memberProjectRefs.some(
        (ref) => ref.environmentId === thread.environmentId && ref.projectId === thread.projectId,
      ),
    );
  return { captains: pinned.filter(lifts), pinned: pinned.filter((thread) => !lifts(thread)) };
}

/** Rows that need the user, then new results, then busy rows, then the rest. */
export function captainMemberRank(icon: string | null): number {
  switch (icon) {
    case "approval":
    case "input":
    case "action":
    case "request":
    case "failed":
      return 0;
    case "done":
    case "woke":
      return 1;
    case null:
      return 3;
    default:
      return 2;
  }
}

/**
 * The order of a folder with a captain: the main captain, the project's threads by rank, then any
 * other captains. The main one is pinned, else the oldest, so a subtracer it launches cannot take
 * its place. Null when the project has no captain, so its folder stays as it is.
 */
export function arrangeCaptainFolder<
  T extends {
    readonly title: string;
    readonly createdAt: string;
    readonly pinnedAt?: string | null | undefined;
  },
>(
  threads: readonly T[],
  rankOf: (thread: T) => number,
): { readonly lead: T; readonly members: readonly T[]; readonly others: readonly T[] } | null {
  const captains = threads
    .filter(isCaptainThread)
    .toSorted(
      (left, right) =>
        Number(right.pinnedAt != null) - Number(left.pinnedAt != null) ||
        Date.parse(left.createdAt) - Date.parse(right.createdAt),
    );
  const lead = captains[0];
  if (lead === undefined) return null;
  return {
    lead,
    members: threads
      .filter((thread) => !isCaptainThread(thread))
      .toSorted((left, right) => rankOf(left) - rankOf(right)),
    others: captains.slice(1),
  };
}

export interface CaptainCount {
  readonly label: string;
  readonly className: string;
  readonly count: number;
}

/** Counts the members' own status labels. Members without a label are not counted. */
export function countCaptainStatuses(
  statuses: ReadonlyArray<{ readonly label: string; readonly className: string } | null>,
): readonly CaptainCount[] {
  const counts = new Map<string, CaptainCount>();
  for (const status of statuses) {
    if (status === null) continue;
    const count = (counts.get(status.label)?.count ?? 0) + 1;
    counts.set(status.label, { label: status.label, className: status.className, count });
  }
  return [...counts.values()];
}
