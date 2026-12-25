import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  resolveThreadListStatus,
  waitsOnlyOnUserAction,
} from "@t3tools/client-runtime/state/thread-status";
import { commandProgramName } from "@t3tools/client-runtime/work-log/command-label";
import { resolveT3McpToolPresentation } from "@t3tools/shared/t3McpToolPresentationCopy";
import { collectToolFilePaths } from "@t3tools/shared/toolActivity";
import { useNavigate } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { part, plural, T, useGT, useMessages, Var } from "gt-react";
import { useState, type ReactNode } from "react";

import { CheckIcon, ChevronDownIcon, FileDiffIcon } from "~/classicIcons";
import { useDiffPanelStore } from "~/diffPanelStore";
import type { useSideThreadTrigger } from "~/hooks/useSideThreadTrigger";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { findLatestTaskList } from "~/session-logic";
import { useQuietThreadProjection } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";
import { DiffStatLabel } from "../chat/DiffStatLabel";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { firstTextLine, useThreadAsk } from "../sidebar/useThreadAsk";
import { Button } from "../ui/button";
import {
  activityBars,
  deriveWorkFacts,
  gitFacts,
  threadWorkState,
  workSteps,
  type ActivityBar,
  type ActivityTone,
  type WorkCard,
  type WorkFacts,
  type WorkGit,
  type WorkGitFacts,
  type WorkSection,
  type WorkStage,
  type WorkState,
  type WorkStep,
} from "./workMap";

type Shell = EnvironmentThreadShell;
type Trigger = ReturnType<ReturnType<typeof useSideThreadTrigger>>;

export const SECTION_COLOR: Record<WorkSection, string> = {
  blocked: "bg-warning",
  stopped: "bg-destructive",
  working: "bg-info",
  uncommitted: "bg-warning/60",
  unmerged: "bg-success",
  unknown: "bg-foreground/35",
  done: "bg-success/45",
  idle: "bg-foreground/20",
};

export const ACTIVITY_TONE_CLASS: Record<ActivityTone, string> = {
  edit: "bg-diff-addition",
  command: "bg-info",
  read: "bg-foreground/35",
};

const BAR_HEIGHT = ["h-px", "h-1.5", "h-3", "h-5"] as const;

const NO_FACTS: WorkFacts = { updates: [], step: null, changedFiles: false };

/** Longer than most commands and thoughts take, so worth a look. */
const QUIET_MINUTES = 10;

const refOf = (thread: Shell) => scopeThreadRef(thread.environmentId, thread.id);

function useWorker(thread: Shell, enabled = true) {
  const projection: ThreadStructure | null =
    useQuietThreadProjection(enabled ? refOf(thread) : null)?.projection ?? null;
  const activeRunId = thread.runtime?.activeRunId ?? null;
  return {
    projection,
    facts: projection === null ? NO_FACTS : deriveWorkFacts(projection, activeRunId),
  };
}

export function WorkMapCard(props: {
  readonly card: WorkCard;
  readonly section: WorkSection;
  readonly git: WorkGit | undefined;
  /** The branch in the project's main checkout, which goes without saying. */
  readonly mainBranch: string | null;
  readonly nowMs: number;
  readonly triggerFor: (thread: Shell) => Trigger;
}) {
  const { card, nowMs } = props;
  const { thread, source, state } = card;
  const { projection, facts } = useWorker(thread);
  const [expanded, setExpanded] = useState(false);
  const [latest, ...earlier] = facts.updates;
  const ownState = threadWorkState(thread);
  const working = ownState === "working";
  const git = gitFacts(props.git);
  const todo = working ? findLatestTaskList(projection)?.steps : undefined;
  const bars = working && projection !== null ? activityBars(projection.turnItems, nowMs) : [];
  return (
    <article className="relative flex min-w-0 flex-col gap-2.5 rounded-lg border border-border/60 bg-card/40 p-3 transition-colors hover:border-border">
      <header className="flex min-w-0 items-start gap-2">
        <span
          aria-hidden
          className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", SECTION_COLOR[props.section])}
        />
        <div className="min-w-0 flex-1">
          <h4
            className="min-w-0 text-sm font-medium wrap-anywhere"
            dir={textDirection(thread.title)}
          >
            {/* The title's button covers the card; the controls below sit above it. */}
            <button
              type="button"
              {...props.triggerFor(thread)}
              className="cursor-pointer text-left after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
            >
              {thread.title}
            </button>
          </h4>
          {card.via === null ? null : (
            <p className="truncate text-2xs text-muted-foreground">
              <T>
                started by <Var>{card.via.title}</Var>
              </T>
            </p>
          )}
        </div>
        <span className="shrink-0 pt-0.5 text-2xs text-muted-foreground tabular-nums">
          <RelativeTimeLabel timestamp={stateSince(source, state)} />
        </span>
      </header>
      {state === "blocked" || state === "stopped" ? (
        <AskLine
          source={source}
          state={state}
          helperTrigger={source === thread ? null : props.triggerFor(source)}
        />
      ) : null}
      {latest === undefined ? null : (
        <p className="line-clamp-3 text-sm wrap-anywhere" dir={textDirection(latest.text)}>
          {latest.text}
        </p>
      )}
      {working ? <NowLine thread={thread} facts={facts} nowMs={nowMs} /> : null}
      {todo?.some((step) => step.status !== "completed") ? <TodoLine steps={todo} /> : null}
      <StepTrack
        steps={workSteps({ state: ownState, changedFiles: facts.changedFiles, git: props.git })}
      />
      {bars.some((bar) => bar.level > 0) ? <ActivityStrip bars={bars} /> : null}
      {card.helpers.length === 0 ? null : (
        <ul className="relative z-1 -mx-2 my-0 flex list-none flex-col p-0">
          {card.helpers.map((helper) => (
            <li key={helper.id}>
              <HelperRow thread={helper} trigger={props.triggerFor(helper)} />
            </li>
          ))}
        </ul>
      )}
      {git !== null || earlier.length > 0 ? (
        <footer className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-muted-foreground">
          {git === null ? null : (
            <GitLine git={git} working={working} mainBranch={props.mainBranch} />
          )}
          <span className="relative z-1 -my-1 ms-auto flex items-center">
            {earlier.length > 0 ? (
              <Button
                size="micro"
                variant="ghost-muted"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                <T>Updates</T>
                <ChevronDownIcon className={cn("transition-transform", expanded && "rotate-180")} />
              </Button>
            ) : null}
            {git !== null && (git.files.length > 0 || git.commits > 0) ? (
              <ChangesButton thread={thread} target={git.target} />
            ) : null}
          </span>
        </footer>
      ) : null}
      {expanded && earlier.length > 0 ? (
        <ol className="m-0 flex list-none flex-col gap-1.5 border-t border-border/40 p-0 pt-2">
          {earlier.map((update) => (
            <li key={update.id} className="flex gap-2 text-xs text-muted-foreground">
              <span className="w-8 shrink-0 text-2xs leading-4 tabular-nums">
                <RelativeTimeLabel timestamp={update.at} />
              </span>
              <span className="min-w-0 wrap-anywhere" dir={textDirection(update.text)}>
                {update.text}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </article>
  );
}

function stateSince(thread: Shell, state: WorkState): string | null {
  const run = thread.latestRun;
  const request = thread.source.pendingRuntimeRequest;
  switch (state) {
    case "blocked":
      return request
        ? DateTime.formatIso(request.createdAt)
        : (thread.pendingUserInputAt ?? thread.updatedAt);
    case "working":
      return thread.runtime?.activityStartedAt ?? run?.startedAt ?? run?.requestedAt ?? null;
    case "idle":
      return thread.createdAt;
    default:
      return run?.completedAt ?? null;
  }
}

/** What it asks or why it stopped, in its own words. */
function AskLine(props: {
  readonly source: Shell;
  readonly state: "blocked" | "stopped";
  /** Set when a helper asks: the line then opens the helper, not the card's worker. */
  readonly helperTrigger: Trigger | null;
}) {
  const { source, state, helperTrigger } = props;
  const ask = useThreadAsk({
    threadRef: refOf(source),
    enabled: state === "blocked",
    ownAsk: source.hasPendingApprovals || source.hasPendingUserInput,
    childAsk: source.pendingSubagentRequest != null,
  });
  const asker = ask?.childTitle ?? (helperTrigger === null ? null : source.title);
  const className = cn(
    "rounded-md px-2.5 py-1.5 text-left text-sm wrap-anywhere",
    state === "stopped"
      ? "bg-error-surface text-error-foreground"
      : "bg-warning-surface text-warning-foreground",
  );
  const body = (
    <>
      {asker === null ? null : <span className="block text-2xs opacity-80">{asker}</span>}
      {state === "stopped"
        ? (firstTextLine(source.runtime?.lastError) ?? <T>It stopped before it finished.</T>)
        : (ask?.text ??
          (waitsOnlyOnUserAction(source) ? (
            <T>It waits for something only you can do, such as signing in.</T>
          ) : (
            <T>It is waiting for your answer.</T>
          )))}
    </>
  );
  return helperTrigger === null ? (
    <p className={className}>{body}</p>
  ) : (
    <button
      type="button"
      {...helperTrigger}
      className={cn(
        className,
        "relative z-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      )}
    >
      {body}
    </button>
  );
}

/** What a busy thread is doing this minute, or the last thing it did while it thinks. */
function NowLine(props: {
  readonly thread: Shell;
  readonly facts: WorkFacts;
  readonly nowMs: number;
}) {
  const { step } = props.facts;
  const gt = useGT();
  const held = useHeldLabel(props.thread);
  const label = useItemLabel(step?.item ?? null);
  const minutes = step === null ? 0 : Math.floor((props.nowMs - Date.parse(step.at)) / 60_000);
  const last = held === null && step !== null && !step.running && label !== null;
  return (
    <p className="flex min-w-0 items-baseline gap-1.5 text-xs text-muted-foreground">
      <span className="shrink-0 font-medium text-info-foreground">
        {last ? (
          <T context="the last thing an agent did">Last</T>
        ) : (
          <T context="what an agent is doing at this moment">Now</T>
        )}
      </span>
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{held ?? label ?? gt`Thinking`}</span>
      {held === null && minutes >= QUIET_MINUTES ? (
        <span className="shrink-0 text-warning-foreground tabular-nums">
          {last ? gt`${{ minutes }}m ago` : gt`for ${{ minutes }}m`}
        </span>
      ) : null}
    </p>
  );
}

/** Why a busy thread has no step of its own to show. */
function useHeldLabel(thread: Shell): string | null {
  const gt = useGT();
  switch (resolveThreadListStatus(thread)) {
    case "offline":
      return gt`Its machine is offline`;
    case "connecting":
    case "reconnecting":
      return gt`Reconnecting to its machine`;
    case "waiting":
      return gt`Waiting for something it started`;
    case "preparing":
      return gt`Getting ready`;
    default:
      return null;
  }
}

function useItemLabel(item: NonNullable<WorkFacts["step"]>["item"] | null): string | null {
  const gt = useGT();
  const messages = useMessages();
  switch (item?.type) {
    case "command_execution": {
      if (item.description?.trim()) return item.description.trim();
      const program = commandProgramName(item.input);
      return program === null ? gt`Running a command` : gt`Running ${{ program }}`;
    }
    case "file_change":
      return gt`Editing ${{ file: baseName(item.fileName) }}`;
    case "file_search":
      return gt`Searching the code`;
    case "web_search":
      return gt`Searching the web`;
    case "subagent":
      return item.title?.trim() || gt`Running a subagent`;
    case "dynamic_tool": {
      const known = resolveT3McpToolPresentation(item.toolName, item.input, messages)?.displayName;
      if (known) return known;
      const [path] = collectToolFilePaths({ input: item.input });
      if (path) return gt`Reading ${{ file: baseName(path) }}`;
      return (
        item.title?.trim() || item.toolName?.replace(/^mcp__/, "").replaceAll("_", " ") || null
      );
    }
    default:
      return null;
  }
}

const baseName = (path: string) => path.split(/[\\/]/).at(-1) || path;

function TodoLine(props: {
  readonly steps: ReadonlyArray<{ readonly text: string; readonly status: string }>;
}) {
  const done = props.steps.filter((step) => step.status === "completed").length;
  const current =
    props.steps.find((step) => step.status === "running") ??
    props.steps.find((step) => step.status === "pending");
  return (
    <p className="flex min-w-0 items-baseline gap-1.5 text-xs text-muted-foreground">
      <span className="shrink-0 tabular-nums">
        <T context="position in a checklist">
          Step <Var>{done + 1}</Var> of <Var>{props.steps.length}</Var>
        </T>
      </span>
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{current?.text}</span>
    </p>
  );
}

const STEP_BAR_CLASS: Record<WorkStep["state"], string> = {
  done: "bg-success",
  missing: "bg-warning",
  ahead: "bg-foreground/12",
};

function StepTrack({ steps }: { readonly steps: readonly WorkStep[] }) {
  const gt = useGT();
  const labels: Record<WorkStage, string> = {
    started: gt({ context: "milestone of an agent's work" })`Started`,
    changes: gt({ context: "milestone of an agent's work: it changed files" })`Changes`,
    commit: gt({ context: "milestone of an agent's work: it committed" })`Commit`,
    report: gt({ context: "milestone of an agent's work: it reported back" })`Report`,
    merge: gt({ context: "milestone of an agent's work: its branch is merged" })`Merge`,
  };
  return (
    <ol className="m-0 flex list-none gap-1 p-0">
      {steps.map(({ stage, state }) => (
        <li key={stage} className="flex min-w-0 flex-1 flex-col gap-1">
          <span aria-hidden className={cn("h-1 rounded-full", STEP_BAR_CLASS[state])} />
          <span
            className={cn(
              "flex items-center gap-0.5 text-2xs",
              state === "done"
                ? "text-foreground"
                : state === "missing"
                  ? "text-warning-foreground"
                  : "text-muted-foreground",
            )}
          >
            <span className="truncate">{labels[stage]}</span>
            {state === "done" ? (
              <CheckIcon role="img" aria-label={gt`done`} className="size-2.5 shrink-0" />
            ) : state === "missing" ? (
              <span className="sr-only">
                <T context="a milestone an agent finished without">missing</T>
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

function ActivityStrip({ bars }: { readonly bars: readonly ActivityBar[] }) {
  const gt = useGT();
  const active = bars.filter((bar) => bar.level > 0).length;
  const toned = (tone: ActivityTone) =>
    bars.filter((bar) => bar.level > 0 && bar.tone === tone).length;
  return (
    <div
      role="img"
      aria-label={gt`Activity in ${{ active }} of the last 30 two-minute spans: ${{ edits: toned("edit") }} with edits, ${{ commands: toned("command") }} with commands`}
      className="flex h-5 items-end gap-px"
    >
      {bars.map((bar, index) => (
        <span
          // oxlint-disable-next-line react/no-array-index-key -- a bar is its place in the hour
          key={index}
          className={cn(
            "min-w-0 flex-1 rounded-xs",
            BAR_HEIGHT[bar.level],
            bar.level === 0 ? "bg-foreground/12" : ACTIVITY_TONE_CLASS[bar.tone],
          )}
        />
      ))}
    </div>
  );
}

function GitLine(props: {
  readonly git: WorkGitFacts;
  readonly working: boolean;
  readonly mainBranch: string | null;
}) {
  const { git } = props;
  const gt = useGT();
  const additions = git.files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = git.files.reduce((sum, file) => sum + file.deletions, 0);
  return (
    <>
      {git.files.length > 0 ? (
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          {gt`${plural(
            { count: git.files.length },
            {
              one: part`${{ count: git.files.length }} file`,
              other: part`${{ count: git.files.length }} files`,
            },
          )}`}
          <DiffStatLabel layout="inline" additions={additions} deletions={deletions} />
        </span>
      ) : null}
      {git.commits > 0 ? (
        <span className="tabular-nums">
          {git.moreCommits
            ? gt`${{ count: git.commits }}+ commits`
            : gt`${plural(
                { count: git.commits },
                {
                  one: part`${{ count: git.commits }} commit`,
                  other: part`${{ count: git.commits }} commits`,
                },
              )}`}
        </span>
      ) : null}
      {git.dirty && !props.working ? (
        <span className="text-warning-foreground">
          <T>Uncommitted changes</T>
        </span>
      ) : null}
      {git.target === props.mainBranch ? null : (
        <span className="min-w-0 truncate">
          <T context="the branch an agent's work will be merged into">
            into <Var>{git.target}</Var>
          </T>
        </span>
      )}
    </>
  );
}

function ChangesButton({ thread, target }: { readonly thread: Shell; readonly target: string }) {
  const navigate = useNavigate();
  return (
    <Button
      size="micro"
      variant="ghost-muted"
      onClick={() => {
        const ref = refOf(thread);
        // The comparison this card counted, whatever scope the user reads other diffs in.
        useDiffPanelStore.getState().selectBranchBaseRef(ref, target);
        useRightPanelStore.getState().open(ref, "diff");
        void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
      }}
    >
      <FileDiffIcon />
      <T context="button, shows an agent's file changes">Changes</T>
    </Button>
  );
}

/** A thread at work in a card's worktree, such as a review, with what it is doing. */
function HelperRow({ thread, trigger }: { readonly thread: Shell; readonly trigger: Trigger }) {
  const gt = useGT();
  const state = threadWorkState(thread);
  const working = state === "working";
  const { step } = useWorker(thread, working).facts;
  const held = useHeldLabel(thread);
  const label = useItemLabel(step?.running ? step.item : null);
  const details: Record<WorkState, string> = {
    blocked: gt`Needs you`,
    stopped: gt`Stopped early`,
    working: held ?? label ?? gt`Working`,
    finished: gt`Finished`,
    idle: gt`Not started`,
  };
  return (
    <WorkRow
      icon={
        <span
          className={cn(
            "size-1.5 rounded-full",
            SECTION_COLOR[state === "finished" ? "done" : state],
          )}
        />
      }
      title={thread.title}
      detail={details[state]}
      time={<RelativeTimeLabel timestamp={stateSince(thread, state)} />}
      trigger={trigger}
    />
  );
}

/** A worker with nothing to act on, on one line and without loading its history. */
export function QuietWorkRow(props: {
  readonly card: WorkCard;
  readonly git: WorkGit | undefined;
  readonly trigger: Trigger;
}) {
  const { thread, state } = props.card;
  const message = thread.source.latestVisibleMessage;
  return (
    <WorkRow
      icon={state === "finished" && typeof props.git !== "string" ? <CheckIcon /> : null}
      title={thread.title}
      detail={
        props.git === "checking" ? (
          <T>Checking its branch…</T>
        ) : props.git === "unavailable" ? (
          <T>Its branch can't be compared, so look before you close it</T>
        ) : message?.role === "assistant" ? (
          firstTextLine(message.text)
        ) : null
      }
      time={<RelativeTimeLabel timestamp={stateSince(thread, state)} />}
      trigger={props.trigger}
    />
  );
}

export function WorkRow(props: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly detail?: ReactNode;
  readonly time: ReactNode;
  readonly trigger: Trigger;
  readonly quiet?: boolean;
}) {
  return (
    <button
      type="button"
      {...props.trigger}
      className="flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-md px-2 py-1 text-left hover:bg-fill-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span
        aria-hidden
        className="flex h-5 w-3.5 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-3.5"
      >
        {props.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn("block truncate text-sm", props.quiet && "text-muted-foreground")}
          dir={textDirection(props.title)}
        >
          {props.title}
        </span>
        {props.detail ? (
          <span className="block truncate text-xs text-muted-foreground">{props.detail}</span>
        ) : null}
      </span>
      <span className="shrink-0 text-2xs leading-5 text-muted-foreground tabular-nums">
        {props.time}
      </span>
    </button>
  );
}
