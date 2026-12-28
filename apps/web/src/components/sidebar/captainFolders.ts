import type { EnvironmentId } from "@t3tools/contracts";
import type { TopStatusIconName } from "./TopStatusIcon";

/** Captain cards: in project folders, a thread titled "TRACER…" lists the threads it launched. */
export function isCaptainThread(thread: { readonly title: string }): boolean {
  return /^\s*tracer\b/i.test(thread.title);
}

interface CaptainOrder {
  readonly title: string;
  readonly createdAt: string;
  readonly pinnedAt?: string | null | undefined;
}

/** Pinned captains first, then the oldest. */
const byLead = (left: CaptainOrder, right: CaptainOrder) =>
  Number(right.pinnedAt != null) - Number(left.pinnedAt != null) ||
  Date.parse(left.createdAt) - Date.parse(right.createdAt);

/** The captain that leads a project: pinned, else the oldest. */
export function leadCaptain<T extends CaptainOrder>(threads: readonly T[]): T | undefined {
  return threads.filter(isCaptainThread).toSorted(byLead)[0];
}

/**
 * Takes captains out of Pinned so they list once, in their project. A captain whose project has no
 * folder here stays pinned, or it would not be listed at all.
 */
export function liftPinnedCaptains<T extends ProjectRef & { readonly title: string }>(
  pinned: readonly T[],
  folders: readonly ProjectFolder[],
): { readonly captains: readonly T[]; readonly pinned: readonly T[] } {
  const lifts = (thread: T) =>
    isCaptainThread(thread) && folders.some((folder) => isFromFolderProject(thread, folder));
  return { captains: pinned.filter(lifts), pinned: pinned.filter((thread) => !lifts(thread)) };
}

interface ProjectRef {
  readonly environmentId: EnvironmentId;
  readonly projectId: string;
}

interface ProjectFolder {
  readonly memberProjectRefs: readonly ProjectRef[];
}

/** False for a thread that lists in this folder only because a captain here launched it. */
export const isFromFolderProject = (thread: ProjectRef, folder: ProjectFolder) =>
  folder.memberProjectRefs.some(
    (ref) => ref.environmentId === thread.environmentId && ref.projectId === thread.projectId,
  );

/** Rows that need the user, then new results, then busy rows, then the rest. */
export function captainMemberRank(icon: string | null): number {
  switch (icon) {
    case "approval":
    case "input":
    case "action":
    case "request":
    case "failed":
    case "limited":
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

/** By thread key, the key of the thread that launched it: null when none did, absent when unknown. */
export type Launchers = Readonly<Record<string, string | null>>;

/** The keys of every known thread above this one, the nearest first. */
export function launcherKeys(key: string, launchers: Launchers): readonly string[] {
  const keys: string[] = [];
  for (let next = launchers[key]; next != null && next !== key; next = launchers[next]) {
    if (keys.includes(next)) break;
    keys.push(next);
  }
  return keys;
}

/** A thread under the captain, with the listed threads it launched itself. */
export interface CaptainBranch<T> {
  readonly head: T;
  readonly workers: readonly T[];
}

/**
 * Hangs each thread under the captain that launched it, or that launched a thread above it, in
 * whatever project that is. Two levels at most, so deeper launches join the second. The rest stay
 * at the top: the captains nobody listed launched, then the other threads in their own order.
 */
export function arrangeLaunches<T extends CaptainOrder>(
  threads: readonly T[],
  options: {
    readonly keyOf: (thread: T) => string;
    readonly rankOf: (thread: T) => number;
    readonly launchers: Launchers;
    /** False while the launcher's machine is not connected. */
    readonly canLead: (launcher: T) => boolean;
  },
): {
  readonly tops: readonly T[];
  /** What hangs under each captain at the top. */
  readonly branchesOf: ReadonlyMap<T, ReadonlyArray<CaptainBranch<T>>>;
} {
  const { keyOf, rankOf, launchers, canLead } = options;
  const threadByKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  /** The nearest listed thread above, past the settled and archived ones in between. */
  const aboveOf = (thread: T): T | undefined => {
    // A pin puts a captain at the top, whoever launched it.
    if (isCaptainThread(thread) && thread.pinnedAt != null) return undefined;
    return launcherKeys(keyOf(thread), launchers)
      .map((key) => threadByKey.get(key))
      .find((above) => above !== undefined && canLead(above));
  };
  const placeOf = (thread: T): { readonly lead: T; readonly head: T } | null => {
    const seen = new Set([thread]);
    let place: { readonly lead: T; readonly head: T } | null = null;
    let below = thread;
    for (let above = aboveOf(thread); above !== undefined; above = aboveOf(above)) {
      // A loop has no top, so its threads stay in their projects instead of vanishing.
      if (seen.has(above)) return null;
      seen.add(above);
      if (isCaptainThread(above)) place = { lead: above, head: below };
      below = above;
    }
    return place;
  };
  const places = new Map(threads.map((thread) => [thread, placeOf(thread)]));
  const members = threads
    .filter((thread) => places.get(thread) !== null)
    .toSorted((left, right) => rankOf(left) - rankOf(right));
  const branchRank = ({ head, workers }: CaptainBranch<T>) =>
    workers.some((thread) => rankOf(thread) === 0) ? 0 : rankOf(head);
  const tops = threads.filter((thread) => places.get(thread) === null);
  const captains = tops.filter(isCaptainThread).toSorted(byLead);
  return {
    tops: [...captains, ...tops.filter((thread) => !isCaptainThread(thread))],
    branchesOf: new Map(
      captains.map((captain) => [
        captain,
        members
          .filter((thread) => {
            const place = places.get(thread);
            return place?.lead === captain && place.head === thread;
          })
          .map((head) => ({
            head,
            workers: members.filter(
              (thread) => thread !== head && places.get(thread)?.head === head,
            ),
          }))
          .toSorted((left, right) => branchRank(left) - branchRank(right)),
      ]),
    ),
  };
}

export interface CaptainFolderRow<T> {
  readonly thread: T;
  /** 1 hangs off the captain, 2 off a thread under it. */
  readonly depth: 1 | 2;
  /** Ends its own connector line. */
  readonly last: boolean;
  /** Second level: the captain's line goes on past this row to the next branch. */
  readonly outerRail: boolean;
}

/**
 * The rows listed under a captain. A folded branch still lists the workers that need the user, and
 * the open thread is always listed.
 */
export function listCaptainRows<T>(
  branches: ReadonlyArray<CaptainBranch<T>>,
  options: {
    readonly folded: boolean;
    /** How many branches list before "Show more". */
    readonly limit: number;
    readonly isOpen: (head: T) => boolean;
    readonly isRoute: (thread: T) => boolean;
    readonly needsUser: (thread: T) => boolean;
    /** More hangs off the captain below these rows, so its line goes on past the last one. */
    readonly continues?: boolean;
  },
): { readonly rows: ReadonlyArray<CaptainFolderRow<T>>; readonly more: readonly T[] } {
  const { folded, limit, isOpen, isRoute, needsUser, continues = false } = options;
  if (folded) {
    const route = branches.flatMap(({ head, workers }) => [head, ...workers]).filter(isRoute);
    return {
      rows: route.map((thread) => ({ thread, depth: 1, last: true, outerRail: false })),
      more: [],
    };
  }
  const isListed = ({ head, workers }: CaptainBranch<T>, index: number) =>
    index < limit || isRoute(head) || workers.some(isRoute);
  const listed = branches.filter(isListed);
  return {
    rows: listed.flatMap(({ head, workers }, index): CaptainFolderRow<T>[] => {
      const last = !continues && index === listed.length - 1;
      const shown = isOpen(head)
        ? workers
        : workers.filter((thread) => isRoute(thread) || needsUser(thread));
      return [
        { thread: head, depth: 1, last, outerRail: false },
        ...shown.map((thread, position) => ({
          thread,
          depth: 2 as const,
          last: position === shown.length - 1,
          outerRail: !last,
        })),
      ];
    }),
    more: branches.filter((branch, index) => !isListed(branch, index)).map(({ head }) => head),
  };
}

export interface CaptainCount {
  readonly label: string;
  readonly icon: TopStatusIconName;
  readonly className: string;
  readonly count: number;
}

/** Counts the members' own status labels. Members without a label are not counted. */
export function countCaptainStatuses<T extends { readonly label: string }>(
  statuses: ReadonlyArray<T | null>,
): readonly (T & { readonly count: number })[] {
  const counts = new Map<string, T & { readonly count: number }>();
  for (const status of statuses) {
    if (status === null) continue;
    const count = (counts.get(status.label)?.count ?? 0) + 1;
    counts.set(status.label, { ...status, count });
  }
  return [...counts.values()];
}
