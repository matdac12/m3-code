import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";

import { environmentThreadShells } from "../../state/threads";
import { listsOwnSidebarRow } from "../Sidebar.logic";
import { isCaptainThread } from "../sidebar/captainFolders";

export type WaitingKind = "blocked" | "reply" | "failed";

export interface WaitingThread {
  readonly key: string;
  readonly ref: ScopedThreadRef;
  readonly kind: WaitingKind;
  /** When it started waiting. */
  readonly since: string;
}

/**
 * Why a thread waits on the user, or null. Workers report to their tracer, so a finished one is not
 * waiting; a tracer reports to the user, so its unread reply is.
 */
export function waitingKind(
  thread: Parameters<typeof resolveThreadListRowStatus>[0] & { readonly title: string },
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
    case "waiting":
      return isCaptainThread(thread) && hasUnseenCompletion(thread) ? "reply" : null;
    default:
      return null;
  }
}

/** The threads that wait on the user in every project, the longest wait first. */
export function listWaitingThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  now: string,
): ReadonlyArray<WaitingThread> {
  return threads
    .flatMap((thread): WaitingThread[] => {
      if (
        thread.archivedAt !== null ||
        thread.settledOverride === "settled" ||
        effectiveSnoozed(thread, { now }) ||
        !listsOwnSidebarRow(thread)
      ) {
        return [];
      }
      const kind = waitingKind(thread);
      if (kind === null) return [];
      const ref = scopeThreadRef(thread.environmentId, thread.id);
      const request = thread.source.pendingRuntimeRequest;
      const since =
        (kind === "blocked" ? thread.pendingUserInputAt : null) ??
        (kind === "blocked" && request ? DateTime.formatIso(request.createdAt) : null) ??
        thread.latestRun?.completedAt ??
        (kind === "failed" ? thread.runtime?.updatedAt : null) ??
        thread.latestRun?.requestedAt ??
        thread.updatedAt;
      // The row status keeps some failures after a visit, which would make "Mark as read" do nothing.
      if (
        kind === "failed" &&
        thread.lastVisitedAt &&
        Date.parse(thread.lastVisitedAt) >= Date.parse(since)
      ) {
        return [];
      }
      return [{ key: scopedThreadKey(ref), ref, kind, since }];
    })
    .toSorted((left, right) => Date.parse(left.since) - Date.parse(right.since));
}

/** Reads live shells, which change on every streamed tick, so an unchanged list keeps its value. */
export const waitingThreadsAtom = (() => {
  let previous: ReadonlyArray<WaitingThread> = [];
  return Atom.make((get) => {
    const listed = filterVisibleThreadListThreads(
      get(environmentThreadShells.visibleThreadShellsAtom),
      { delegatedUnderParent: get(environmentThreadShells.delegatedUnderParentAtom) },
    );
    const next = listWaitingThreads(listed, new Date().toISOString());
    const unchanged =
      next.length === previous.length &&
      next.every((item, index) => {
        const old = previous[index]!;
        return old.key === item.key && old.kind === item.kind && old.since === item.since;
      });
    if (!unchanged) previous = next;
    return previous;
  }).pipe(Atom.withLabel("web-waiting-threads"));
})();
