import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import { listWaitingThreads } from "./waitingThreads";

const now = "2026-12-25T12:00:00.000Z";
const at = (minutesAgo: number) => new Date(Date.parse(now) - minutesAgo * 60_000).toISOString();
const ended = (minutesAgo: number, status: "completed" | "failed" = "completed") => ({
  lastVisitedAt: at(minutesAgo + 5),
  latestRun: {
    runId: RunId.make(`run-${minutesAgo}`),
    status,
    requestedAt: at(minutesAgo + 1),
    startedAt: at(minutesAgo + 1),
    completedAt: at(minutesAgo),
    assistantMessageId: null,
  },
});
const thread = (title: string, extra: Parameters<typeof makeThreadFixture>[0] = {}) =>
  makeThreadFixture({
    environmentId: EnvironmentId.make("local"),
    id: ThreadId.make(title),
    title,
    ...extra,
  });
const list = (threads: ReturnType<typeof thread>[]) =>
  listWaitingThreads(threads, now).map((item) => `${item.kind}: ${item.ref.threadId}`);

describe("threads waiting on the user", () => {
  it("lists questions and unread tracer replies, but not finished workers", () => {
    expect(
      list([
        thread("TRACER", ended(2)),
        thread("worker", ended(3)),
        thread("asks", { hasPendingUserInput: true, pendingUserInputAt: at(1) }),
        thread("approves", { hasPendingApprovals: true, pendingUserInputAt: at(9) }),
        thread("TRACER read", { ...ended(4), lastVisitedAt: at(1) }),
        thread("idle"),
      ]),
    ).toEqual(["blocked: approves", "reply: TRACER", "blocked: asks"]);
  });

  it("drops a usage limit once it is marked as read", () => {
    const limited = (lastVisitedAt: string) =>
      thread("limited", {
        ...ended(5, "failed"),
        lastVisitedAt,
        runtime: {
          threadId: ThreadId.make("limited"),
          status: "failed",
          activeRunId: null,
          lastErrorClass: "usage_limit",
          updatedAt: at(5),
        } as never,
      });
    expect(list([limited(at(8))])).toEqual(["failed: limited"]);
    expect(list([limited(at(1))])).toEqual([]);
  });

  it("leaves out settled, archived and snoozed threads", () => {
    const asks = { hasPendingUserInput: true, pendingUserInputAt: at(1) } as const;
    expect(
      list([
        thread("settled", { ...asks, settledOverride: "settled" }),
        thread("archived", { ...asks, archivedAt: at(1) }),
        thread("TRACER snoozed", {
          ...ended(30),
          snoozedUntil: "2026-12-25T18:00:00.000Z",
          snoozedAt: at(10),
        }),
      ]),
    ).toEqual([]);
  });
});
