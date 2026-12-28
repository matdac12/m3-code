import type { EnvironmentId } from "@t3tools/contracts";

/**
 * Captain cards: in project folders, a thread titled "TRACER…" leads its project and the project's
 * other threads list under it.
 */
export function isCaptainThread(thread: { readonly title: string }): boolean {
  return /^\s*tracer\b/i.test(thread.title);
}

/** The captain that leads a project: pinned, else the oldest. */
export function leadCaptain<
  T extends {
    readonly title: string;
    readonly createdAt: string;
    readonly pinnedAt?: string | null | undefined;
  },
>(threads: readonly T[]): T | undefined {
  return threads
    .filter(isCaptainThread)
    .toSorted(
      (left, right) =>
        Number(right.pinnedAt != null) - Number(left.pinnedAt != null) ||
        Date.parse(left.createdAt) - Date.parse(right.createdAt),
    )[0];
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

/** A thread under the captain, with the listed threads it launched itself. */
export interface CaptainBranch<T> {
  readonly head: T;
  readonly workers: readonly T[];
}

/**
 * The tree of a folder with a captain: every other thread hangs off it, and the ones a thread
 * launched hang off that thread. Two levels at most, so deeper launches join the second. The
 * captain is pinned, else the oldest, so a tracer it launches cannot take its place. Null when the
 * project has no captain, so its folder stays as it is.
 */
export function arrangeCaptainFolder<
  T extends {
    readonly title: string;
    readonly createdAt: string;
    readonly pinnedAt?: string | null | undefined;
  },
>(
  threads: readonly T[],
  options: {
    readonly keyOf: (thread: T) => string;
    readonly rankOf: (thread: T) => number;
    /** The key of the thread that launched this one, when known. */
    readonly launcherOf: (thread: T) => string | null | undefined;
  },
): { readonly lead: T; readonly branches: ReadonlyArray<CaptainBranch<T>> } | null {
  const { keyOf, rankOf, launcherOf } = options;
  const lead = leadCaptain(threads);
  if (lead === undefined) return null;
  const members = threads
    .filter((thread) => thread !== lead)
    .toSorted((left, right) => rankOf(left) - rankOf(right));
  const memberByKey = new Map(members.map((thread) => [keyOf(thread), thread]));
  const headOf = (thread: T): T => {
    const seen = new Set([thread]);
    let head = thread;
    for (;;) {
      const launcher = memberByKey.get(launcherOf(head) ?? "");
      if (launcher === undefined) return head;
      // A loop has no top, so its threads hang off the captain instead of vanishing.
      if (seen.has(launcher)) return thread;
      seen.add(launcher);
      head = launcher;
    }
  };
  const workersByHead = new Map<T, T[]>();
  for (const thread of members) {
    const head = headOf(thread);
    const workers = workersByHead.get(head) ?? [];
    if (head !== thread) workers.push(thread);
    workersByHead.set(head, workers);
  }
  const branchRank = ({ head, workers }: CaptainBranch<T>) =>
    workers.some((thread) => rankOf(thread) === 0) ? 0 : rankOf(head);
  return {
    lead,
    branches: members
      .flatMap((head) => {
        const workers = workersByHead.get(head);
        return workers === undefined ? [] : [{ head, workers }];
      })
      .toSorted((left, right) => branchRank(left) - branchRank(right)),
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
  },
): { readonly rows: ReadonlyArray<CaptainFolderRow<T>>; readonly more: readonly T[] } {
  const { folded, limit, isOpen, isRoute, needsUser } = options;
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
      const last = index === listed.length - 1;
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
