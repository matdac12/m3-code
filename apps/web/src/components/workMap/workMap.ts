import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { classifyToolActivity } from "@t3tools/shared/toolActivity";
import * as DateTime from "effect/DateTime";

import { isCaptainThread, launcherKeys, type Launchers } from "../sidebar/captainFolders";
import { firstTextLine } from "../sidebar/useThreadAsk";

type Shell = EnvironmentThreadShell;

export const threadShellKey = (thread: Shell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export type WorkState = "blocked" | "stopped" | "working" | "finished" | "idle";
/** What a card counts as. Git splits the finished ones. */
export type WorkSection =
  | Exclude<WorkState, "finished">
  | "reviewing"
  | "uncommitted"
  | "unreviewed"
  | "unmerged"
  | "merged"
  | "unknown"
  | "done";

export interface WorkCard {
  readonly key: string;
  readonly thread: Shell;
  /** Its reviews, and later threads in the same worktree. Their files are the card's. */
  readonly helpers: readonly Shell[];
  /** When a review of it last ended, also one that is settled by now. */
  readonly reviewedAt: string | null;
  /** It went back to work after its first review began, so to what that review found. */
  readonly fixRound: boolean;
  readonly state: WorkState;
  /** The thread the state comes from: the worker, or the helper that is busy or blocked. */
  readonly source: Shell;
  /** Keys of every thread above it, so a tracer does not clash with its own workers. */
  readonly ancestors: readonly string[];
}

/** Unlike a sidebar row, a failure stays one after the user has opened the thread. */
export function threadWorkState(thread: Shell): WorkState {
  switch (resolveThreadListStatus(thread)) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return "blocked";
    case "failed":
    case "limited":
      return "stopped";
    case "ready":
      if (thread.latestRun === null) return "idle";
      return thread.latestRun.status === "completed" ? "finished" : "stopped";
    default:
      return "working";
  }
}

const STATE_URGENCY: Record<WorkState, number> = {
  blocked: 0,
  stopped: 1,
  working: 2,
  finished: 3,
  idle: 4,
};

/**
 * The threads this tracer launched, or that a thread below it did, in any project. What a tracer
 * of another project launched stays on that tracer's own map.
 */
export function listTracerThreads(input: {
  readonly tracerKey: string;
  readonly threadByKey: ReadonlyMap<string, Shell>;
  readonly launchers: Launchers;
  readonly projectOf: (thread: Shell) => string | undefined;
}): readonly Shell[] {
  const { tracerKey, threadByKey, launchers, projectOf } = input;
  const tracer = threadByKey.get(tracerKey);
  if (tracer === undefined) return [];
  const leadsElsewhere = (key: string) => {
    const thread = threadByKey.get(key);
    return (
      thread !== undefined && isCaptainThread(thread) && projectOf(thread) !== projectOf(tracer)
    );
  };
  return [...threadByKey].flatMap(([key, thread]) => {
    const above = launcherKeys(key, launchers);
    const depth = above.indexOf(tracerKey);
    return depth === -1 || above.slice(0, depth).some(leadsElsewhere) ? [] : [thread];
  });
}

/**
 * The threads whose launcher the map needs: open ones and today's finished ones. Each launcher
 * costs a read of the thread, and there can be hundreds of old ones.
 */
export function threadsToTrace(threads: readonly Shell[], now: string): readonly Shell[] {
  return threads.filter(
    (thread) => thread.settledOverride !== "settled" || settledToday(thread, now),
  );
}

const settledToday = (thread: Shell, now: string) =>
  thread.settledOverride === "settled" &&
  Date.parse(thread.settledAt ?? "") >= new Date(now).setHours(0, 0, 0, 0);

const REVIEW_TITLE = /^(?:.*? · )?(?:\S+ )?review\b(?! fix)/i;
const ISSUE_ID = /\b[A-Z][A-Z0-9]*-\d+\b/g;

export const isReview = (thread: Pick<Shell, "title">) => REVIEW_TITLE.test(thread.title);

const issuesOf = (title: string) => new Set(title.match(ISSUE_ID));
const wordsOf = (title: string) =>
  new Set(
    title
      .replace(ISSUE_ID, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]{3,}/gu)
      ?.filter((word) => word !== "review" && word !== "second"),
  );

/**
 * The worker a review is about, by title: a tracer runs reviews in the main checkout, so nothing
 * else ties them. They share an issue, or most of the review's words when it names none.
 */
function reviewedWorker(review: Shell, workers: readonly Shell[]): Shell | undefined {
  const issues = issuesOf(review.title);
  const words = wordsOf(review.title);
  const startedMs = Date.parse(review.createdAt);
  let best: Shell | undefined;
  let bestShared = -1;
  for (const worker of workers) {
    const settledMs = worker.settledOverride === "settled" ? Date.parse(worker.settledAt!) : null;
    if (Date.parse(worker.createdAt) > startedMs) continue;
    if (settledMs !== null && settledMs <= startedMs) continue;
    const shared = [...wordsOf(worker.title)].filter((word) => words.has(word)).length;
    const fits =
      issues.size > 0
        ? [...issuesOf(worker.title)].some((issue) => issues.has(issue))
        : shared > 0 && shared >= words.size * 0.6;
    if (fits && shared >= bestShared) {
      best = worker;
      bestShared = shared;
    }
  }
  return best;
}

export function buildWorkCards(input: {
  readonly threads: readonly Shell[];
  readonly launchers: Launchers;
  readonly now: string;
}): { readonly cards: readonly WorkCard[]; readonly wrappedUp: readonly Shell[] } {
  const byAge = input.threads.toSorted(
    (left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt),
  );
  const workers = byAge.filter((thread) => !isReview(thread));
  const subjectOf = new Map(
    byAge.flatMap((thread) => {
      const worker = isReview(thread) ? reviewedWorker(thread, workers) : undefined;
      return worker === undefined ? [] : [[thread, worker] as const];
    }),
  );
  const isOpen = (thread: Shell) =>
    thread.settledOverride !== "settled" && !effectiveSnoozed(thread, { now: input.now });
  const wrappedUp = input.threads
    .filter((thread) => settledToday(thread, input.now) && !subjectOf.has(thread))
    .toSorted((left, right) => Date.parse(right.settledAt!) - Date.parse(left.settledAt!));
  const groupKey = (thread: Shell): string => {
    const subject = subjectOf.get(thread);
    if (subject !== undefined && isOpen(subject)) return groupKey(subject);
    return thread.worktreePath === null
      ? threadShellKey(thread)
      : `${thread.environmentId}:${thread.worktreePath}`;
  };
  const groups = new Map<string, Shell[]>();
  for (const thread of byAge.filter(isOpen)) {
    const key = groupKey(thread);
    groups.set(key, [...(groups.get(key) ?? []), thread]);
  }
  const cards = [...groups.values()].map((threads): WorkCard => {
    const thread = threads[0]!;
    const key = threadShellKey(thread);
    const source = threads.reduce((top, next) =>
      STATE_URGENCY[threadWorkState(next)] < STATE_URGENCY[threadWorkState(top)] ? next : top,
    );
    const reviews = byAge.filter(
      (review) =>
        review !== thread &&
        isReview(review) &&
        (threads.includes(review) || subjectOf.get(review) === thread),
    );
    const reviewEnds = reviews.flatMap(({ latestRun }) =>
      latestRun?.status === "completed" && latestRun.completedAt ? [latestRun.completedAt] : [],
    );
    const ranAt = thread.latestRun?.startedAt ?? thread.latestRun?.requestedAt;
    return {
      key,
      thread,
      helpers: threads.slice(1),
      reviewedAt:
        reviewEnds.toSorted((left, right) => Date.parse(right) - Date.parse(left))[0] ?? null,
      fixRound:
        reviews[0] !== undefined &&
        ranAt != null &&
        Date.parse(ranAt) > Date.parse(reviews[0].createdAt),
      state: threadWorkState(source),
      source,
      ancestors: launcherKeys(key, input.launchers),
    };
  });
  return { cards, wrappedUp };
}

export interface WorkBranch {
  readonly head: WorkCard;
  /** What the head started, and what those started in turn. */
  readonly workers: readonly WorkCard[];
}

/** The cards as the sidebar nests them, but always the oldest first, so a row keeps its place. */
export function arrangeWorkCards(cards: readonly WorkCard[]): readonly WorkBranch[] {
  const cardByKey = new Map(
    cards.flatMap((card) =>
      [card.thread, ...card.helpers].map((thread) => [threadShellKey(thread), card] as const),
    ),
  );
  const topOf = (card: WorkCard) =>
    card.ancestors.map((key) => cardByKey.get(key)).findLast((above) => above && above !== card) ??
    card;
  const heads = cards.filter((card) => topOf(card) === card);
  return heads.map((head) => ({
    head,
    workers: cards.filter((card) => card !== head && topOf(card) === head),
  }));
}

export interface WorkGitFacts {
  /** The branch it is compared with: the one its tracer merges into. */
  readonly target: string;
  /** Commits that `target` does not have. */
  readonly commits: number;
  /** The server lists no more than these. */
  readonly moreCommits: boolean;
  readonly dirty: boolean;
  /** When the last commit of a branch was made that `target` has all of. */
  readonly landedCommitAt: string | null;
  /** Everything that differs from `target`, uncommitted edits included. */
  readonly files: ReadonlyArray<{
    readonly path: string;
    readonly additions: number;
    readonly deletions: number;
  }>;
}

export type WorkGit = WorkGitFacts | "checking" | "unavailable";

export const gitFacts = (git: WorkGit | undefined): WorkGitFacts | null =>
  typeof git === "object" ? git : null;

/** Undefined git means the thread has no worktree of its own. */
export function workSection(card: WorkCard, git: WorkGit | undefined): WorkSection {
  if (card.state === "working" && isReview(card.source)) return "reviewing";
  if (card.state !== "finished") return card.state;
  if (git === undefined) return "done";
  const facts = gitFacts(git);
  if (facts === null) return "unknown";
  if (facts.dirty) return "uncommitted";
  if (facts.commits === 0) {
    // A branch starts at a commit older than its worker, so a younger one is the worker's own.
    const landedMs = Date.parse(facts.landedCommitAt ?? "");
    return landedMs > Date.parse(card.thread.createdAt) ? "merged" : "done";
  }
  const reviewedMs = Date.parse(card.reviewedAt ?? "");
  return reviewedMs >= Date.parse(card.thread.latestRun?.completedAt ?? "")
    ? "unmerged"
    : "unreviewed";
}

/** A tracer rests between its workers' reports. That is not the end of its work. */
export function branchSection(
  { head, workers }: WorkBranch,
  sectionOf: (card: WorkCard) => WorkSection,
): WorkSection {
  const section = sectionOf(head);
  const busy = workers.some((worker) => worker.state === "working" || worker.state === "blocked");
  return head.state === "finished" && busy ? "working" : section;
}

export type WorkStatus = WorkSection | "fixing" | "finishing" | "fixed" | "rechecking";

/** An agent that edits nothing for this long, with all of it committed, is running its last checks. */
const FINISHING_MS = 5 * 60_000;

/** The word a row shows: its section, told apart by the round of review and the last edit. */
export function workStatus(input: {
  readonly card: WorkCard;
  readonly section: WorkSection;
  readonly git: WorkGit | undefined;
  readonly lastEditAt: string | null;
  readonly nowMs: number;
}): WorkStatus {
  const { card, section, lastEditAt } = input;
  if (section === "reviewing") return card.fixRound ? "rechecking" : section;
  if (section === "unreviewed") return card.fixRound ? "fixed" : section;
  if (section !== "working" || card.source !== card.thread) return section;
  if (card.fixRound) return "fixing";
  const git = gitFacts(input.git);
  const committed = git !== null && git.commits > 0 && !git.dirty;
  return committed && lastEditAt !== null && input.nowMs - Date.parse(lastEditAt) >= FINISHING_MS
    ? "finishing"
    : section;
}

/** Nine in ten workers and reviews end sooner than this. */
const LONG_WORK_MINUTES = 90;
const LONG_REVIEW_MINUTES = 20;

export function takesLong(section: WorkSection, since: string | null, nowMs: number): boolean {
  if (since === null || (section !== "working" && section !== "reviewing")) return false;
  const limit = section === "reviewing" ? LONG_REVIEW_MINUTES : LONG_WORK_MINUTES;
  return nowMs - Date.parse(since) >= limit * 60_000;
}

/**
 * The tracer whose checkout a worker's branch merges into. Null for the project's main checkout,
 * which the lead works in.
 */
export function supervisingTracer(
  card: WorkCard,
  threadByKey: ReadonlyMap<string, Shell>,
): Shell | null {
  for (const key of card.ancestors) {
    const thread = threadByKey.get(key);
    if (thread && isCaptainThread(thread)) {
      return thread.worktreePath === null || thread.settledOverride === "settled" ? null : thread;
    }
  }
  return null;
}

/** The checkout a worker's branch merges into, or null when that is on another machine. */
export function mergeCheckout(
  card: WorkCard,
  options: {
    readonly threadByKey: ReadonlyMap<string, Shell>;
    readonly projectOf: (thread: Shell) => string | undefined;
    /** The main checkout of the thread's project, on the thread's machine. */
    readonly rootOf: (thread: Shell) => string | null;
  },
): string | null {
  const { threadByKey, projectOf, rootOf } = options;
  const over = supervisingTracer(card, threadByKey);
  // A tracer of another project has a checkout of another repository.
  if (over === null || projectOf(over) !== projectOf(card.thread)) return rootOf(card.thread);
  return over.environmentId === card.thread.environmentId ? over.worktreePath : null;
}

// Merges regenerate lockfiles, so two workers touching one is no surprise.
const GENERATED_FILE =
  /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|go\.sum|[^/]*[-.]lock(?:\.ya?ml|b)?)$/i;

export interface FileClash {
  readonly key: string;
  readonly path: string;
  readonly cards: readonly WorkCard[];
}

/** Files that several worktrees of one machine changed and did not merge, the most contested first. */
export function findFileClashes(
  cards: readonly WorkCard[],
  gitOf: (card: WorkCard) => WorkGit | undefined,
): readonly FileClash[] {
  const byPath = new Map<string, { key: string; path: string; cards: WorkCard[] }>();
  for (const card of cards) {
    const section = workSection(card, gitOf(card));
    if (section === "done" || section === "merged") continue;
    for (const { path } of gitFacts(gitOf(card))?.files ?? []) {
      if (GENERATED_FILE.test(path)) continue;
      const key = `${card.thread.environmentId}:${card.thread.projectId}:${path}`;
      const clash = byPath.get(key) ?? { key, path, cards: [] };
      clash.cards.push(card);
      byPath.set(key, clash);
    }
  }
  return [...byPath.values()]
    .map((clash) => ({
      ...clash,
      // A tracer's branch holds what its workers merged into it.
      cards: clash.cards.filter(
        (card) => !clash.cards.some((other) => other.ancestors.includes(card.key)),
      ),
    }))
    .filter((clash) => clash.cards.length > 1)
    .toSorted((left, right) => right.cards.length - left.cards.length);
}

export type ActivityTone = "edit" | "command" | "read";

export interface ActivityBar {
  /** 0 is silence, 3 is busy. */
  readonly level: 0 | 1 | 2 | 3;
  readonly tone: ActivityTone;
}

const BAR_MS = 2 * 60_000;
const BAR_COUNT = 30;
export const ACTIVITY_WINDOW_MS = BAR_MS * BAR_COUNT;

type TurnItem = ThreadStructure["turnItems"][number];

const itemTone = (item: TurnItem): ActivityTone | null => {
  switch (item.type) {
    case "file_change":
      return "edit";
    case "command_execution":
      return "command";
    case "dynamic_tool": {
      const action = classifyToolActivity({
        itemType: "dynamic_tool_call",
        data: { toolName: item.toolName ?? undefined, input: item.input },
      });
      return action === "file_change" ? "edit" : action === "command" ? "command" : "read";
    }
    case "reasoning":
    case "assistant_message":
    case "file_search":
    case "web_search":
    case "subagent":
      return "read";
    default:
      return null;
  }
};

const TONE_RANK: Record<ActivityTone, number> = { read: 0, command: 1, edit: 2 };

/**
 * The last hour in two-minute bars, the same hour on every card so they read side by side. A long
 * command fills every bar it ran through.
 */
export function activityBars(items: readonly TurnItem[], nowMs: number): readonly ActivityBar[] {
  const start = (Math.floor(nowMs / BAR_MS) + 1) * BAR_MS - ACTIVITY_WINDOW_MS;
  const counts = Array.from({ length: BAR_COUNT }, () => ({
    count: 0,
    tone: "read" as ActivityTone,
  }));
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (item.startedAt === null) continue;
    // A long turn arrives folded into its first item. That says when it worked, not on what.
    const following = item.deferredWork ? items[index + 1] : undefined;
    const foldedTo = following?.runId === item.runId ? following?.startedAt : undefined;
    const end = foldedTo ?? item.completedAt;
    const to = end
      ? DateTime.toEpochMillis(end)
      : item.status === "running"
        ? nowMs
        : DateTime.toEpochMillis(item.startedAt);
    if (to < start) continue;
    const tone = foldedTo ? "read" : itemTone(item);
    if (tone === null) continue;
    const from = DateTime.toEpochMillis(item.startedAt);
    const first = Math.max(0, Math.floor((from - start) / BAR_MS));
    const last = Math.min(BAR_COUNT - 1, Math.floor((to - start) / BAR_MS));
    for (let bar = first; bar <= last; bar += 1) {
      const entry = counts[bar]!;
      entry.count += 1;
      if (TONE_RANK[tone] > TONE_RANK[entry.tone]) entry.tone = tone;
    }
  }
  return counts.map(({ count, tone }) => ({
    level: count === 0 ? 0 : count < 3 ? 1 : count < 7 ? 2 : 3,
    tone,
  }));
}

export interface WorkUpdate {
  readonly id: string;
  readonly text: string;
  readonly at: string;
}

export interface WorkFacts {
  /** The worker's own words, the newest first. */
  readonly updates: readonly WorkUpdate[];
  /** The newest step of the live turn. */
  readonly step: {
    readonly item: TurnItem;
    readonly running: boolean;
    /** When it started, or ended if it is over. */
    readonly at: string;
  } | null;
  readonly lastEditAt: string | null;
}

const MAX_UPDATES = 5;

export function deriveWorkFacts(
  projection: Pick<ThreadStructure, "messages" | "turnItems">,
  activeRunId: string | null,
): WorkFacts {
  const updates: WorkUpdate[] = [];
  for (let index = projection.messages.length - 1; index >= 0; index -= 1) {
    if (updates.length === MAX_UPDATES) break;
    const message = projection.messages[index]!;
    if (message.role !== "assistant" || message.streaming) continue;
    const text = firstTextLine(message.text);
    if (text === null) continue;
    updates.push({ id: message.id, text, at: DateTime.formatIso(message.createdAt) });
  }
  return {
    updates,
    step: activeRunId === null ? null : liveStep(projection.turnItems, activeRunId),
    lastEditAt: lastEditAt(projection.turnItems),
  };
}

function lastEditAt(items: readonly TurnItem[]): string | null {
  const edit = items.findLast((item) => item.startedAt !== null && itemTone(item) === "edit");
  const at = edit?.completedAt ?? edit?.startedAt;
  return at ? DateTime.formatIso(at) : null;
}

function liveStep(items: readonly TurnItem[], activeRunId: string): WorkFacts["step"] {
  let latest: WorkFacts["step"] = null;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (item.runId !== null && item.runId !== activeRunId) break;
    if (
      item.runId === null ||
      item.startedAt === null ||
      item.type === "assistant_message" ||
      item.type === "reasoning" ||
      itemTone(item) === null
    ) {
      continue;
    }
    if (item.status === "running") {
      return { item, running: true, at: DateTime.formatIso(item.startedAt) };
    }
    latest ??= {
      item,
      running: false,
      at: DateTime.formatIso(item.completedAt ?? item.startedAt),
    };
  }
  return latest;
}

export type WorkStage = "work" | "review" | "fixes" | "recheck" | "merged";

export interface WorkStep {
  readonly stage: WorkStage;
  /** `missing`: it finished without committing. */
  readonly state: "done" | "now" | "missing" | "ahead";
}

/** The way of a branch into its target. Fixes and a recheck join it once they happen. */
export function workSteps(card: WorkCard, section: WorkSection): readonly WorkStep[] {
  if (section === "done" || section === "unknown" || section === "idle") return [];
  const stages: readonly WorkStage[] = card.fixRound
    ? ["work", "review", "fixes", "recheck", "merged"]
    : section === "merged" && card.reviewedAt === null
      ? ["work", "merged"]
      : ["work", "review", "merged"];
  if (section === "merged") return stages.map((stage) => ({ stage, state: "done" }));
  // A review follows the work or the fixes, so either round takes the stages before the last.
  const mergeAt = stages.length - 1;
  const busy = card.state !== "finished";
  const reviewing = busy ? isReview(card.source) : section === "unreviewed";
  const current = section === "unmerged" ? mergeAt : reviewing ? mergeAt - 1 : mergeAt - 2;
  const currentState = busy ? "now" : section === "uncommitted" ? "missing" : "ahead";
  return stages.map((stage, index) => ({
    stage,
    state: index < current ? "done" : index === current ? currentState : "ahead",
  }));
}
