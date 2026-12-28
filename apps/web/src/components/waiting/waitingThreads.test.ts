import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import { listWaitingThreads, withoutSubtracerReports } from "./waitingThreads";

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
const launchedByAgent = (title: string, extra: Parameters<typeof thread>[1] = {}) => {
  const launched = thread(title, extra);
  return { ...launched, source: { ...launched.source, createdBy: "agent" as const } };
};
const list = (threads: ReturnType<typeof thread>[]) =>
  listWaitingThreads(threads, now).map((item) => `${item.kind}: ${item.ref.threadId}`);

describe("threads waiting on the user", () => {
  it("lists questions and unread tracer replies, but not finished workers", () => {
    expect(
      list([
        thread("TRACER", ended(2)),
        launchedByAgent("worker", ended(3)),
        thread("asks", { hasPendingUserInput: true, pendingUserInputAt: at(1) }),
        thread("approves", { hasPendingApprovals: true, pendingUserInputAt: at(9) }),
        thread("TRACER read", { ...ended(4), lastVisitedAt: at(1) }),
        thread("idle"),
      ]),
    ).toEqual(["blocked: approves", "reply: TRACER", "blocked: asks"]);
  });

  it("lists a reply in a thread the user started or wrote to last", () => {
    const wrote = { latestUserMessageAt: at(9), latestUserAuthoredMessageAt: at(9) };
    const relayed = { latestUserMessageAt: at(8), latestUserAuthoredMessageAt: at(9) };
    expect(
      list([
        thread("started", ended(5)),
        thread("started and read", { ...ended(5), lastVisitedAt: at(1) }),
        launchedByAgent("answered", { ...ended(4), ...wrote }),
        launchedByAgent("relayed", { ...ended(3), ...relayed }),
        // An older server does not say who wrote, and a worker must not show up for that.
        launchedByAgent("unknown author", { ...ended(2), latestUserMessageAt: at(9) }),
      ]),
    ).toEqual(["talk: started", "talk: answered"]);
  });

  it("hides a sub-tracer's report while its tracer is open, unless the user wrote last", () => {
    const wrote = { latestUserMessageAt: at(4), latestUserAuthoredMessageAt: at(4) };
    const reported = { latestUserMessageAt: at(4), latestUserAuthoredMessageAt: at(9) };
    const waiting = listWaitingThreads(
      [
        thread("TRACER", { ...ended(1), ...reported }),
        thread("TRACER report", { ...ended(2), ...reported }),
        thread("TRACER answer", { ...ended(3), ...wrote }),
        thread("TRACER asks", {
          ...reported,
          hasPendingUserInput: true,
          pendingUserInputAt: at(5),
        }),
      ],
      now,
    );
    const keyOf = (title: string) => waiting.find((item) => item.ref.threadId === title)!.key;
    const main = keyOf("TRACER");
    const launchers = {
      [main]: null,
      ...Object.fromEntries(["report", "answer", "asks"].map((t) => [keyOf(`TRACER ${t}`), main])),
    };
    const shown = (openTracers: string[]) =>
      withoutSubtracerReports(waiting, launchers, openTracers).map((item) => item.ref.threadId);
    expect(shown([main])).toEqual(["TRACER asks", "TRACER answer", "TRACER"]);
    expect(shown([])).toContain("TRACER report");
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

  it("dates a failure by the run that failed, so an earlier visit does not hide it", () => {
    const crashed = thread("crashed", {
      ...ended(30),
      lastVisitedAt: at(20),
      runtime: {
        threadId: ThreadId.make("crashed"),
        status: "failed",
        activeRunId: null,
        updatedAt: at(5),
      } as never,
    });
    expect(listWaitingThreads([crashed], now)).toMatchObject([{ kind: "failed", since: at(5) }]);
  });

  it("lists a worker's plan until it is decided on, even after a visit", () => {
    const planned = {
      ...ended(5),
      runtime: null,
      lastVisitedAt: at(1),
      interactionMode: "plan",
    } as const;
    expect(
      list([
        thread("planned", { ...planned, hasActionableProposedPlan: true }),
        thread("decided", { ...planned, hasActionableProposedPlan: false }),
      ]),
    ).toEqual(["blocked: planned"]);
  });

  it("lists a snoozed question again once its time has passed", () => {
    const snoozed = (until: string) =>
      thread("snoozed", {
        hasPendingUserInput: true,
        pendingUserInputAt: at(20),
        snoozedUntil: until,
        snoozedAt: at(10),
      });
    expect(list([snoozed(at(-1))])).toEqual([]);
    expect(list([snoozed(at(1))])).toEqual(["blocked: snoozed"]);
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
