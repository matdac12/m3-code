import { deadlineStore } from "@t3tools/client-runtime/clock";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Equal from "effect/Equal";
import { Atom } from "effect/reactivity";

import { environmentCatalog } from "../../connection/catalog";
import { allEnvironmentShellsBootstrappedAtom, environmentShell } from "../../state/shell";
import { environmentThreadShells } from "../../state/threads";
import { listsOwnSidebarRow } from "../Sidebar.logic";
import { isCaptainThread } from "../sidebar/captainFolders";

export type WaitingKind = "blocked" | "reply" | "talk" | "failed";

export interface WaitingThread {
  readonly key: string;
  readonly ref: ScopedThreadRef;
  readonly kind: WaitingKind;
  /** When it started waiting, by its server's clock. */
  readonly since: string;
  /** The run a reply comes from. */
  readonly runId: string | null;
  /** The user wrote the last message to it, so what it says next is meant for them. */
  readonly userWroteLast: boolean;
}

export const planIsReady = (
  thread: Pick<EnvironmentThreadShell, "interactionMode" | "hasActionableProposedPlan">,
) => thread.interactionMode === "plan" && thread.hasActionableProposedPlan;

/** The user started it or wrote its last message. False when an older server does not say who wrote. */
const talksWithUser = (
  thread: Pick<
    EnvironmentThreadShell,
    "source" | "latestUserMessageAt" | "latestUserAuthoredMessageAt"
  >,
) =>
  thread.source.createdBy === "user" ||
  (thread.latestUserAuthoredMessageAt !== undefined && userWroteLast(thread));

/**
 * Why a thread waits on the user, or null. Workers report to their tracer, so a finished one is not
 * waiting. A tracer reports to the user and a conversation answers them, so their unread replies are.
 * A plan waits until it is decided on.
 */
export function waitingKind(
  thread: Parameters<typeof resolveThreadListRowStatus>[0] &
    Parameters<typeof talksWithUser>[0] &
    Pick<EnvironmentThreadShell, "title" | "interactionMode" | "hasActionableProposedPlan">,
): WaitingKind | null {
  switch (resolveThreadListRowStatus(thread)) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return "blocked";
    case "failed":
    case "limited":
      return "failed";
    case "ready":
      if (planIsReady(thread)) return "blocked";
      return unreadReplyKind(thread);
    case "waiting":
      return unreadReplyKind(thread);
    default:
      return null;
  }
}

function unreadReplyKind(thread: Parameters<typeof waitingKind>[0]): WaitingKind | null {
  if (!hasUnseenCompletion(thread)) return null;
  if (isCaptainThread(thread)) return "reply";
  return talksWithUser(thread) ? "talk" : null;
}

function waitingSince(
  thread: EnvironmentThreadShell,
  kind: WaitingKind,
  childAskedAt: string | undefined,
): string {
  const run = thread.latestRun;
  switch (kind) {
    case "blocked": {
      const request = thread.source.pendingRuntimeRequest;
      return (
        thread.pendingUserInputAt ??
        (request ? DateTime.formatIso(request.createdAt) : null) ??
        childAskedAt ??
        run?.completedAt ??
        run?.requestedAt ??
        thread.updatedAt
      );
    }
    case "failed":
      // A session can fail after its last run ended well, so only a failed run dates the failure.
      return (
        (run?.status === "failed" ? run.completedAt : null) ??
        thread.runtime?.updatedAt ??
        thread.updatedAt
      );
    case "reply":
    case "talk":
      return run?.completedAt ?? thread.updatedAt;
  }
}

/** The threads that wait on the user in every project, the longest wait first. */
export function listWaitingThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  now: string,
  /** When the first subagent under a thread asked. */
  childAskedAt: (thread: EnvironmentThreadShell) => string | undefined = () => undefined,
): ReadonlyArray<WaitingThread> {
  return threads
    .flatMap((thread): WaitingThread[] => {
      if (!canWait(thread) || effectiveSnoozed(thread, { now })) return [];
      const kind = waitingKind(thread);
      if (kind === null) return [];
      const ref = scopeThreadRef(thread.environmentId, thread.id);
      const since = waitingSince(thread, kind, childAskedAt(thread));
      // The row status keeps some failures after a visit, which would make "Mark as read" do nothing.
      if (
        kind === "failed" &&
        thread.lastVisitedAt &&
        Date.parse(thread.lastVisitedAt) >= Date.parse(since)
      ) {
        return [];
      }
      return [
        {
          key: scopedThreadKey(ref),
          ref,
          kind,
          since,
          runId: thread.latestRun?.runId ?? null,
          userWroteLast: userWroteLast(thread),
        },
      ];
    })
    .toSorted(byLongestWait);
}

// Agents write in the user role too. Older servers do not tell them apart, so their replies all count.
const userWroteLast = (
  thread: Pick<EnvironmentThreadShell, "latestUserMessageAt" | "latestUserAuthoredMessageAt">,
) =>
  thread.latestUserAuthoredMessageAt === undefined ||
  (thread.latestUserAuthoredMessageAt !== null &&
    thread.latestUserAuthoredMessageAt === thread.latestUserMessageAt);

/**
 * A tracer that another tracer launched reports to that one, so its reply is not for the user unless
 * they wrote to it. Once its launcher is gone nobody else reads the report, and it lists again.
 */
export function withoutSubtracerReports(
  waiting: ReadonlyArray<WaitingThread>,
  launchers: Readonly<Record<string, string | null>>,
  openTracers: readonly string[],
): ReadonlyArray<WaitingThread> {
  return waiting.filter(
    (item) =>
      item.kind !== "reply" ||
      item.userWroteLast ||
      !openTracers.includes(launchers[item.key] ?? ""),
  );
}

export const canWait = (thread: EnvironmentThreadShell) =>
  thread.archivedAt === null && thread.settledOverride !== "settled" && listsOwnSidebarRow(thread);

export const byLongestWait = (left: WaitingThread, right: WaitingThread) =>
  Date.parse(left.since) - Date.parse(right.since);

/** Updates when a thread changes and when a snooze runs out, and keeps its value otherwise. */
export const waitingThreadsAtom = (() => {
  let previous: ReadonlyArray<WaitingThread> = [];
  return Atom.make((get) => {
    const listed = filterVisibleThreadListThreads(
      get(environmentThreadShells.quietThreadShellsAtom),
      { delegatedUnderParent: get(environmentThreadShells.delegatedUnderParentAtom) },
    );
    const nowMs = Date.now();
    const wakes = listed.flatMap((thread) => {
      const wakeAt = thread.snoozedUntil && canWait(thread) ? Date.parse(thread.snoozedUntil) : 0;
      return wakeAt > nowMs ? [wakeAt] : [];
    });
    if (wakes.length > 0) {
      get.addFinalizer(deadlineStore(Math.min(...wakes)).subscribe(() => get.refreshSelf()));
    }
    const next = listWaitingThreads(listed, new Date(nowMs).toISOString(), (thread) => {
      if (thread.pendingSubagentRequest === null) return undefined;
      const askedAt = get(
        environmentThreadShells.childThreadInputsAtom(
          scopeThreadRef(thread.environmentId, thread.id),
        ),
      ).flatMap((child) => {
        const request = child.source.pendingRuntimeRequest;
        return request ? [DateTime.formatIso(request.createdAt)] : [];
      });
      return askedAt.toSorted()[0];
    });
    const unchanged =
      next.length === previous.length &&
      next.every((item, index) => {
        const old = previous[index]!;
        return (
          old.key === item.key &&
          old.kind === item.kind &&
          old.since === item.since &&
          old.runId === item.runId &&
          old.userWroteLast === item.userWroteLast
        );
      });
    if (!unchanged) previous = next;
    return previous;
  }).pipe(Atom.withLabel("web-waiting-threads"));
})();

export const openTracersAtom = Atom.make((get) =>
  get(environmentThreadShells.quietThreadShellsAtom).flatMap((thread) =>
    isCaptainThread(thread) && canWait(thread)
      ? [scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))]
      : [],
  ),
).pipe(Atom.withEquality(Equal.equals), Atom.withLabel("web-open-tracers"));

export interface MachineCoverage {
  /** False until every machine has sent its threads or turned out to be unreachable. */
  readonly checked: boolean;
  /** Machines whose threads are missing or out of date. */
  readonly behind: readonly string[];
}

/** Whether an empty page really means that nothing waits. */
export const machineCoverageAtom = Atom.make((get): MachineCoverage => {
  const catalog = get(environmentCatalog.catalogValueAtom);
  const behind: string[] = [];
  for (const environmentId of enabledEnvironmentIds(catalog)) {
    const status = get(environmentShell.statusAtom(environmentId));
    if (status === "empty" || status === "cached") {
      behind.push(catalog.entries.get(environmentId)!.target.label);
    }
  }
  return { checked: get(allEnvironmentShellsBootstrappedAtom), behind };
}).pipe(Atom.withEquality(Equal.equals), Atom.withLabel("web-waiting-machine-coverage"));
