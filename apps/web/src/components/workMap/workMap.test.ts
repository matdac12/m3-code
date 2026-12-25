import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  activityBars,
  buildWorkCards,
  findFileClashes,
  listTracerThreads,
  supervisingTracer,
  threadShellKey,
  deriveWorkFacts,
  threadWorkState,
  type WorkGitFacts,
  workSection,
  workSteps,
} from "./workMap";

const NOW = "2026-05-04T12:00:00.000Z";
const minutesAgo = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();

const shell = (id: string, extra: object = {}) =>
  ({
    environmentId: EnvironmentId.make("local"),
    projectId: ProjectId.make("bakery"),
    id: ThreadId.make(id),
    title: id,
    worktreePath: `/work/${id}`,
    createdAt: minutesAgo(60),
    settledOverride: null,
    settledAt: null,
    snoozedUntil: null,
    latestRun: { status: "completed", completedAt: minutesAgo(5) },
    runtime: null,
    pendingBackgroundTasks: [],
    ...extra,
  }) as unknown as EnvironmentThreadShell;

const working = { runtime: { status: "running", activeRunId: "run" } };
const git = (files: readonly string[], extra: Partial<WorkGitFacts> = {}): WorkGitFacts => ({
  target: "main",
  commits: 1,
  moreCommits: false,
  dirty: false,
  files: files.map((path) => ({ path, additions: 1, deletions: 0 })),
  ...extra,
});
const keys = (threads: readonly EnvironmentThreadShell[]) => threads.map((thread) => thread.id);

describe("listTracerThreads", () => {
  it("gives the lead its whole project and a tracer under it only what it started", () => {
    const lead = shell("lead");
    const epic = shell("epic");
    const worker = shell("worker");
    const review = shell("review");
    const input = {
      leadKey: threadShellKey(lead),
      projectThreads: [lead, epic, worker, review, shell("other")],
      launchers: {
        [threadShellKey(worker)]: threadShellKey(epic),
        [threadShellKey(review)]: threadShellKey(worker),
      },
    };
    expect(keys(listTracerThreads({ ...input, tracerKey: threadShellKey(lead) }))).toEqual([
      "epic",
      "worker",
      "review",
      "other",
    ]);
    expect(keys(listTracerThreads({ ...input, tracerKey: threadShellKey(epic) }))).toEqual([
      "worker",
      "review",
    ]);
  });
});

describe("buildWorkCards", () => {
  it("folds a review into the worker whose worktree it reads, and shows it as busy", () => {
    const worker = shell("worker");
    const review = shell("review", {
      worktreePath: worker.worktreePath,
      createdAt: minutesAgo(3),
      ...working,
    });
    const { cards } = buildWorkCards({ threads: [review, worker], launchers: {}, now: NOW });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      thread: worker,
      helpers: [review],
      state: "working",
      source: review,
    });
  });

  it("keeps threads in the main checkout apart and lists only today's settled ones", () => {
    const { cards, wrappedUp } = buildWorkCards({
      threads: [
        shell("a", { worktreePath: null }),
        shell("b", { worktreePath: null }),
        shell("today", { settledOverride: "settled", settledAt: minutesAgo(1) }),
        shell("last-week", { settledOverride: "settled", settledAt: minutesAgo(7 * 24 * 60) }),
      ],
      launchers: {},
      now: NOW,
    });
    expect(cards.map((card) => card.thread.id)).toEqual(["a", "b"]);
    expect(keys(wrappedUp)).toEqual(["today"]);
  });
});

describe("findFileClashes", () => {
  it("names the workers on one file, but not a tracer and the worker it merged", () => {
    const epic = shell("epic");
    const first = shell("first");
    const second = shell("second");
    const { cards } = buildWorkCards({
      threads: [epic, first, second],
      launchers: { [threadShellKey(first)]: threadShellKey(epic) },
      now: NOW,
    });
    const files: Record<string, WorkGitFacts> = {
      epic: git(["src/cart.ts", "pnpm-lock.yaml"]),
      first: git(["src/cart.ts", "src/pay.ts", "pnpm-lock.yaml"]),
      second: git(["src/pay.ts", "pnpm-lock.yaml"]),
    };
    const clashes = findFileClashes(cards, (card) => files[card.thread.id]);
    expect(clashes.map(({ path, cards: on }) => [path, on.map((card) => card.thread.id)])).toEqual([
      ["src/pay.ts", ["first", "second"]],
    ]);
  });
});

describe("threadWorkState", () => {
  it("keeps a failure after the user opened it, and never calls a cut-off run finished", () => {
    const run = (status: string) => ({
      latestRun: { status, completedAt: minutesAgo(5) },
      lastVisitedAt: minutesAgo(1),
    });
    expect(threadWorkState(shell("a", { ...run("failed"), runtime: { status: "failed" } }))).toBe(
      "stopped",
    );
    expect(threadWorkState(shell("a", run("interrupted")))).toBe("stopped");
    expect(threadWorkState(shell("a", run("completed")))).toBe("finished");
    expect(threadWorkState(shell("a", { latestRun: null }))).toBe("idle");
  });
});

describe("workSection", () => {
  it("lists a finished branch as done only when git says nothing is left on it", () => {
    const card = buildWorkCards({ threads: [shell("a")], launchers: {}, now: NOW }).cards[0]!;
    expect(workSection(card, git(["a.ts"]))).toBe("unmerged");
    expect(workSection(card, git(["a.ts"], { dirty: true }))).toBe("uncommitted");
    expect(workSection(card, git([], { commits: 0 }))).toBe("done");
    expect(workSection(card, "checking")).toBe("unknown");
    expect(workSection(card, "unavailable")).toBe("unknown");
    expect(workSection(card, undefined)).toBe("done");
  });
});

describe("supervisingTracer", () => {
  it("compares a worker with the epic it merges into, past the threads in between", () => {
    const epic = shell("epic", { title: "TRACER epic" });
    const worker = shell("worker");
    const review = shell("review");
    const threads = [epic, worker, review];
    const { cards } = buildWorkCards({
      threads,
      launchers: {
        [threadShellKey(worker)]: threadShellKey(epic),
        [threadShellKey(review)]: threadShellKey(worker),
      },
      now: NOW,
    });
    const byKey = new Map(threads.map((thread) => [threadShellKey(thread), thread]));
    expect(cards.map((card) => supervisingTracer(card, byKey)?.id ?? null)).toEqual([
      null,
      "epic",
      "epic",
    ]);
  });
});

describe("workSteps", () => {
  const stateOf = (input: Partial<Parameters<typeof workSteps>[0]>) =>
    Object.fromEntries(
      workSteps({ state: "finished", changedFiles: true, git: git(["a.ts"]), ...input }).map(
        (step) => [step.stage, step.state],
      ),
    );

  it("marks a commit it finished without, and claims no merge", () => {
    expect(stateOf({})).toMatchObject({ commit: "done", report: "done", merge: "ahead" });
    expect(stateOf({ git: git([], { commits: 0, dirty: true }) })).toMatchObject({
      commit: "missing",
      merge: "ahead",
    });
    const settledGit = { started: "done", changes: "done", report: "done" };
    expect(stateOf({ git: git([], { commits: 0 }) })).toEqual(settledGit);
    expect(stateOf({ git: "unavailable" })).toEqual(settledGit);
  });
});

describe("activityBars", () => {
  const at = (minutes: number) => DateTime.makeUnsafe(Date.parse(minutesAgo(minutes)));
  const command = (from: number, to: number | null, extra: object = {}) => ({
    type: "command_execution",
    status: to === null ? "running" : "completed",
    runId: "run",
    startedAt: at(from),
    completedAt: to === null ? null : at(to),
    ...extra,
  });
  const levels = (items: readonly object[]) =>
    activityBars(items as unknown as Parameters<typeof activityBars>[0], Date.parse(NOW)).map(
      (bar) => bar.level,
    );

  it("fills every bar a running command covers and ignores the hours before", () => {
    const bars = levels([command(300, 290), command(5, null)]);
    expect(bars).toHaveLength(30);
    expect(bars.slice(0, 26)).toEqual(Array(26).fill(0));
    expect(bars.slice(26)).toEqual([1, 1, 1, 1]);
  });

  it("covers a folded turn up to the item after it", () => {
    const bars = levels([command(20, 20, { deferredWork: { itemCount: 90 } }), command(10, 10)]);
    expect(bars.filter((level) => level > 0)).toHaveLength(6);
    const idleAfter = levels([
      command(50, 50, { deferredWork: { itemCount: 90 } }),
      command(1, 1, { runId: "next" }),
    ]);
    expect(idleAfter.filter((level) => level > 0)).toHaveLength(2);
  });

  it("shows no step from an earlier turn as live", () => {
    const facts = (items: readonly object[]) =>
      deriveWorkFacts(
        { messages: [], checkpoints: [], turnItems: items } as unknown as Parameters<
          typeof deriveWorkFacts
        >[0],
        "next",
      ).step;
    expect(facts([command(50, 49)])).toBeNull();
    expect(facts([command(50, 49), command(3, null, { runId: "next" })])).toMatchObject({
      running: true,
      at: minutesAgo(3),
    });
  });
});
