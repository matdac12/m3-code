import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { classifyToolActivity } from "@t3tools/shared/toolActivity";
import * as DateTime from "effect/DateTime";

import { isCaptainThread } from "../sidebar/captainFolders";
import { firstTextLine } from "../sidebar/useThreadAsk";

type Shell = EnvironmentThreadShell;

export const threadShellKey = (thread: Shell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export type WorkState = "blocked" | "stopped" | "working" | "finished" | "idle";
/** Where a card lists. Git splits the finished ones. */
export type WorkSection =
  | Exclude<WorkState, "finished">
  | "uncommitted"
  | "unmerged"
  | "unknown"
  | "done";

export interface WorkCard {
  readonly key: string;
  readonly thread: Shell;
  /** Later threads in the same worktree, such as a review of it. Their files are the card's. */
  readonly helpers: readonly Shell[];
  readonly state: WorkState;
  /** The thread the state comes from: the worker, or the helper that is busy or blocked. */
  readonly source: Shell;
  /** The listed thread that launched it. */
  readonly via: Shell | null;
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

/** The threads this tracer answers for: the whole project for its lead, else what it launched. */
export function listTracerThreads(input: {
  readonly tracerKey: string;
  readonly leadKey: string | null;
  readonly projectThreads: readonly Shell[];
  readonly launchers: Readonly<Record<string, string | null>>;
}): readonly Shell[] {
  const { tracerKey, leadKey, projectThreads, launchers } = input;
  return projectThreads.filter((thread) => {
    const key = threadShellKey(thread);
    if (key === tracerKey) return false;
    return leadKey === tracerKey || ancestorKeys(key, launchers).includes(tracerKey);
  });
}

function ancestorKeys(
  key: string,
  launchers: Readonly<Record<string, string | null>>,
): readonly string[] {
  const keys: string[] = [];
  for (let next = launchers[key]; next != null && next !== key; next = launchers[next]) {
    if (keys.includes(next)) break;
    keys.push(next);
  }
  return keys;
}

export function buildWorkCards(input: {
  readonly threads: readonly Shell[];
  readonly launchers: Readonly<Record<string, string | null>>;
  readonly now: string;
}): { readonly cards: readonly WorkCard[]; readonly wrappedUp: readonly Shell[] } {
  const startOfDay = new Date(input.now).setHours(0, 0, 0, 0);
  const wrappedUp = input.threads
    .filter(
      (thread) =>
        thread.settledOverride === "settled" && Date.parse(thread.settledAt ?? "") >= startOfDay,
    )
    .toSorted((left, right) => Date.parse(right.settledAt!) - Date.parse(left.settledAt!));
  const open = input.threads
    .filter(
      (thread) =>
        thread.settledOverride !== "settled" && !effectiveSnoozed(thread, { now: input.now }),
    )
    .toSorted((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));
  const byKey = new Map(input.threads.map((thread) => [threadShellKey(thread), thread]));
  const groups = new Map<string, Shell[]>();
  for (const thread of open) {
    const key =
      thread.worktreePath === null
        ? threadShellKey(thread)
        : `${thread.environmentId}:${thread.worktreePath}`;
    groups.set(key, [...(groups.get(key) ?? []), thread]);
  }
  const cards = [...groups.values()].map((threads): WorkCard => {
    const thread = threads[0]!;
    const key = threadShellKey(thread);
    const source = threads.reduce((top, next) =>
      STATE_URGENCY[threadWorkState(next)] < STATE_URGENCY[threadWorkState(top)] ? next : top,
    );
    const ancestors = ancestorKeys(key, input.launchers);
    return {
      key,
      thread,
      helpers: threads.slice(1),
      state: threadWorkState(source),
      source,
      via: byKey.get(ancestors[0] ?? "") ?? null,
      ancestors,
    };
  });
  return { cards, wrappedUp };
}

export interface WorkGitFacts {
  /** The branch it is compared with: the one its tracer merges into. */
  readonly target: string;
  /** Commits that `target` does not have. */
  readonly commits: number;
  /** The server lists no more than these. */
  readonly moreCommits: boolean;
  readonly dirty: boolean;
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
  if (card.state !== "finished") return card.state;
  if (git === undefined) return "done";
  const facts = gitFacts(git);
  if (facts === null) return "unknown";
  return facts.dirty ? "uncommitted" : facts.commits > 0 ? "unmerged" : "done";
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
    if (workSection(card, gitOf(card)) === "done") continue;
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
  /** A turn of it changed files, whatever became of them. */
  readonly changedFiles: boolean;
}

const MAX_UPDATES = 5;

export function deriveWorkFacts(
  projection: Pick<ThreadStructure, "messages" | "turnItems" | "checkpoints">,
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
    changedFiles: projection.checkpoints.some((checkpoint) => checkpoint.files.length > 0),
  };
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

export type WorkStage = "started" | "changes" | "commit" | "report" | "merge";

export interface WorkStep {
  readonly stage: WorkStage;
  /** `missing`: it finished without this one. */
  readonly state: "done" | "missing" | "ahead";
}

/**
 * The milestones git and the thread can prove. A branch with nothing left on it gets no merge step:
 * its changes may have been merged or thrown away, and git cannot tell which.
 */
export function workSteps(input: {
  readonly state: WorkState;
  readonly changedFiles: boolean;
  /** Undefined without a worktree. */
  readonly git: WorkGit | undefined;
}): readonly WorkStep[] {
  const git = gitFacts(input.git);
  const finished = input.state === "finished";
  const changed = input.changedFiles || (git !== null && (git.files.length > 0 || git.commits > 0));
  const nothingLeft = finished && git !== null && git.commits === 0 && !git.dirty;
  const step = (stage: WorkStage, done: boolean, missing = false): WorkStep => ({
    stage,
    state: missing ? "missing" : done ? "done" : "ahead",
  });
  const onBranch = git !== null && !nothingLeft;
  return [
    step("started", true),
    ...(changed || onBranch ? [step("changes", changed)] : []),
    ...(onBranch ? [step("commit", git.commits > 0, finished && git.dirty)] : []),
    step("report", finished),
    ...(onBranch ? [step("merge", false)] : []),
  ];
}
