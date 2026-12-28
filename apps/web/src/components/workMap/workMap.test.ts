import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  activityBars,
  arrangeWorkCards,
  buildWorkCards,
  findFileClashes,
  listTracerThreads,
  mergeCheckout,
  supervisingTracer,
  threadShellKey,
  threadsToTrace,
  deriveWorkFacts,
  threadWorkState,
  type WorkGitFacts,
  workSection,
  workStatus,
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
  landedCommitAt: null,
  files: files.map((path) => ({ path, additions: 1, deletions: 0 })),
  ...extra,
});
const keys = (threads: readonly EnvironmentThreadShell[]) => threads.map((thread) => thread.id);

describe("threadsToTrace", () => {
  it("skips threads that finished before today", () => {
    const settled = (minutes: number) => ({
      settledOverride: "settled",
      settledAt: minutesAgo(minutes),
    });
    const old = shell("old", settled(7 * 24 * 60));
    const threads = [shell("worker"), shell("today", settled(1)), old];
    expect(keys(threadsToTrace(threads, NOW))).toEqual(["worker", "today"]);
  });
});

describe("listTracerThreads", () => {
  it("gives a tracer what it started in any project, but not what a tracer elsewhere did", () => {
    const florist = { projectId: ProjectId.make("florist") };
    const lead = shell("lead");
    const epic = shell("epic", { title: "TRACER epic" });
    const worker = shell("worker");
    const review = shell("review", florist);
    const far = shell("far", { title: "TRACER far", ...florist });
    const farWorker = shell("far-worker", florist);
    const input = {
      threadByKey: new Map(
        [lead, epic, worker, review, far, farWorker, shell("other")].map((thread) => [
          threadShellKey(thread),
          thread,
        ]),
      ),
      projectOf: (thread: EnvironmentThreadShell) => thread.projectId,
      launchers: {
        [threadShellKey(epic)]: threadShellKey(lead),
        [threadShellKey(worker)]: threadShellKey(epic),
        [threadShellKey(review)]: threadShellKey(worker),
        [threadShellKey(far)]: threadShellKey(lead),
        [threadShellKey(farWorker)]: threadShellKey(far),
      },
    };
    expect(keys(listTracerThreads({ ...input, tracerKey: threadShellKey(lead) }))).toEqual([
      "epic",
      "worker",
      "review",
      "far",
    ]);
    expect(keys(listTracerThreads({ ...input, tracerKey: threadShellKey(epic) }))).toEqual([
      "worker",
      "review",
    ]);
    expect(keys(listTracerThreads({ ...input, tracerKey: threadShellKey(far) }))).toEqual([
      "far-worker",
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

  it("folds a review in the main checkout into the worker its title names", () => {
    const main = { worktreePath: null };
    const { cards } = buildWorkCards({
      threads: [
        shell("menu", { title: "BAK-1 · Menu page" }),
        shell("hours", { title: "BAK-2 · Opening hours" }),
        shell("form", { title: "BAK-3 · Review form" }),
        shell("r1", { ...main, title: "BAK-1 · Second review (fixes)", createdAt: minutesAgo(9) }),
        shell("r2", { ...main, title: "Review: opening hours", createdAt: minutesAgo(8) }),
        shell("r3", { ...main, title: "BAK-9 · Review", createdAt: minutesAgo(7) }),
        shell("app", { title: "BAK-4 app · Orders" }),
        shell("server", { title: "BAK-4 server · Orders" }),
        shell("r4", { ...main, title: "Review BAK-4 app orders", createdAt: minutesAgo(6) }),
      ],
      launchers: {},
      now: NOW,
    });
    expect(cards.map((card) => [card.thread.id, ...keys(card.helpers)])).toEqual([
      ["menu", "r1"],
      ["hours", "r2"],
      ["form"],
      ["app", "r4"],
      ["server"],
      ["r3"],
    ]);
  });

  it("nests workers under the tracer that started them and keeps the oldest first", () => {
    const threads = ["epic", "own", "ticket", "deeper"].map((id, index) =>
      shell(id, { createdAt: minutesAgo(60 - index), ...(id === "own" ? working : {}) }),
    );
    const [epic, , ticket, deeper] = threads.map(threadShellKey);
    const { cards } = buildWorkCards({
      threads: threads.toReversed(),
      launchers: { [epic!]: "lead", [ticket!]: epic!, [deeper!]: ticket! },
      now: NOW,
    });
    expect(
      arrangeWorkCards(cards).map(({ head, workers }) => [
        head.thread.id,
        ...workers.map((worker) => worker.thread.id),
      ]),
    ).toEqual([["epic", "ticket", "deeper"], ["own"]]);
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
    expect(workSection(card, git(["a.ts"]))).toBe("unreviewed");
    expect(workSection(card, git(["a.ts"], { dirty: true }))).toBe("uncommitted");
    expect(workSection(card, git([], { commits: 0 }))).toBe("done");
    // The commit the branch started from is older than the worker, its own is younger.
    const landed = (minutes: number) =>
      workSection(card, git([], { commits: 0, landedCommitAt: minutesAgo(minutes) }));
    expect(landed(90)).toBe("done");
    expect(landed(20)).toBe("merged");
    expect(workSection(card, "checking")).toBe("unknown");
    expect(workSection(card, "unavailable")).toBe("unknown");
    expect(workSection(card, undefined)).toBe("done");
  });
});

describe("workStatus", () => {
  const statusOf = (
    worker: object,
    review: object | null,
    options: { git?: WorkGitFacts; lastEditAt?: string } = {},
  ) => {
    const facts = options.git ?? git(["a.ts"]);
    const card = buildWorkCards({
      threads: [
        shell("w", { title: "BAK-1 · Menu", ...worker }),
        ...(review === null
          ? []
          : [shell("r", { title: "BAK-1 · Review", createdAt: minutesAgo(30), ...review })]),
      ],
      launchers: {},
      now: NOW,
    }).cards[0]!;
    return workStatus({
      card,
      section: workSection(card, facts),
      git: facts,
      lastEditAt: options.lastEditAt ?? null,
      nowMs: Date.parse(NOW),
    });
  };
  const ran = (from: number, to: number) => ({
    latestRun: { status: "completed", startedAt: minutesAgo(from), completedAt: minutesAgo(to) },
  });
  const settled = { settledOverride: "settled", settledAt: minutesAgo(9) };

  it("follows a branch through its review, the fixes and the recheck", () => {
    const busy = { ...working, latestRun: { status: "running", startedAt: minutesAgo(8) } };
    const reviewed = { ...ran(30, 10), ...settled };
    expect(statusOf(ran(50, 31), null)).toBe("unreviewed");
    expect(statusOf(ran(50, 31), working)).toBe("reviewing");
    expect(statusOf(ran(50, 31), ran(30, 10))).toBe("unmerged");
    expect(statusOf(busy, reviewed)).toBe("fixing");
    expect(statusOf(ran(8, 5), reviewed)).toBe("fixed");
    expect(statusOf(ran(8, 5), working)).toBe("rechecking");
    expect(statusOf(ran(8, 5), ran(4, 1))).toBe("unmerged");
  });

  it("calls a worker finishing only with all of it committed and no recent edit", () => {
    expect(statusOf(working, null, { lastEditAt: minutesAgo(6) })).toBe("finishing");
    expect(statusOf(working, null, { lastEditAt: minutesAgo(2) })).toBe("working");
    const dirty = git(["a.ts"], { dirty: true });
    expect(statusOf(working, null, { lastEditAt: minutesAgo(6), git: dirty })).toBe("working");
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

describe("mergeCheckout", () => {
  it("compares a worker with its own project on its own machine, not with the tracer's", () => {
    const tracer = shell("tracer", { title: "TRACER" });
    const remote = { environmentId: EnvironmentId.make("remote") };
    const threads = [
      tracer,
      shell("near"),
      shell("far", { ...remote, projectId: ProjectId.make("florist") }),
      shell("same-repo", remote),
    ];
    const { cards } = buildWorkCards({
      threads: threads.slice(1),
      launchers: Object.fromEntries(
        threads.slice(1).map((thread) => [threadShellKey(thread), threadShellKey(tracer)]),
      ),
      now: NOW,
    });
    const checkouts = cards.map((card) =>
      mergeCheckout(card, {
        threadByKey: new Map(threads.map((thread) => [threadShellKey(thread), thread])),
        projectOf: (thread) => thread.projectId,
        rootOf: (thread) => `/${thread.environmentId}/${thread.projectId}`,
      }),
    );
    expect(checkouts).toEqual(["/work/tracer", "/remote/florist", null]);
  });
});

describe("workSteps", () => {
  const stepsOf = (worker: object, review: object | null, facts = git(["a.ts"])) => {
    const threads = [shell("w", { title: "BAK-1 · Menu", ...worker })];
    if (review !== null) {
      threads.push(shell("r", { title: "BAK-1 · Review", createdAt: minutesAgo(30), ...review }));
    }
    const card = buildWorkCards({ threads, launchers: {}, now: NOW }).cards[0]!;
    return workSteps(card, workSection(card, facts)).map(({ stage, state }) => `${stage} ${state}`);
  };
  const ran = (from: number, to: number) => ({
    latestRun: { status: "completed", startedAt: minutesAgo(from), completedAt: minutesAgo(to) },
  });
  const merged = git([], { commits: 0, landedCommitAt: minutesAgo(20) });

  it("adds the fix round only once it happens, and claims no review that never ran", () => {
    expect(stepsOf(working, null)).toEqual(["work now", "review ahead", "merged ahead"]);
    expect(stepsOf(ran(50, 31), working)).toEqual(["work done", "review now", "merged ahead"]);
    expect(stepsOf(ran(8, 5), working)).toEqual([
      "work done",
      "review done",
      "fixes done",
      "recheck now",
      "merged ahead",
    ]);
    expect(stepsOf(ran(50, 31), null, merged)).toEqual(["work done", "merged done"]);
    const dirty = git(["a.ts"], { dirty: true });
    expect(stepsOf(ran(50, 31), null, dirty)[0]).toBe("work missing");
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
