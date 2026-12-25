import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { commandProgramName } from "@t3tools/client-runtime/work-log/command-label";
import { resolveT3McpToolPresentation } from "@t3tools/shared/t3McpToolPresentationCopy";
import { collectToolFilePaths } from "@t3tools/shared/toolActivity";
import { useNavigate } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { part, plural, T, useGT, useMessages, Var } from "gt-react";
import type { ReactNode } from "react";

import { CheckIcon, FileDiffIcon } from "~/classicIcons";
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
export type WorkerTrigger = ReturnType<ReturnType<typeof useSideThreadTrigger>>;

export const SECTION_COLOR: Record<WorkSection, string> = {
  blocked: "bg-warning",
  reviewing: "bg-info/60",
  stopped: "bg-destructive",
  working: "bg-info",
  uncommitted: "bg-warning/60",
  unreviewed: "bg-success/70",
  unmerged: "bg-success",
  merged: "bg-success/45",
  unknown: "bg-foreground/35",
  done: "bg-foreground/35",
  idle: "bg-foreground/20",
};

const ACTIVITY_TONE_CLASS: Record<ActivityTone, string> = {
  edit: "bg-diff-addition",
  command: "bg-info",
  read: "bg-foreground/35",
};

const BAR_HEIGHT = ["h-px", "h-1.5", "h-3", "h-5"] as const;

const NO_FACTS: WorkFacts = { updates: [], step: null, lastEditAt: null };

/** Longer than most commands and thoughts take, so worth a look. */
export const QUIET_MINUTES = 10;

const refOf = (thread: Shell) => scopeThreadRef(thread.environmentId, thread.id);

export function useWorker(thread: Shell, enabled = true) {
  const projection: ThreadStructure | null =
    useQuietThreadProjection(enabled ? refOf(thread) : null)?.projection ?? null;
  const activeRunId = thread.runtime?.activeRunId ?? null;
  return {
    projection,
    facts: projection === null ? NO_FACTS : deriveWorkFacts(projection, activeRunId),
  };
}

/** What a row unfolds: its updates, milestones, last hour, reviews and changes. */
export function WorkMapDetails(props: {
  readonly id: string;
  readonly card: WorkCard;
  readonly section: WorkSection;
  readonly worker: ReturnType<typeof useWorker>;
  readonly git: WorkGit | undefined;
  readonly mainBranch: string | null;
  readonly nowMs: number;
  readonly triggerFor: (thread: Shell) => WorkerTrigger;
}) {
  const { card, nowMs } = props;
  const { projection, facts } = props.worker;
  const { thread } = card;
  const working = threadWorkState(thread) === "working";
  const steps = props.git === undefined ? [] : workSteps(card, props.section);
  const git = gitFacts(props.git);
  const todo = working ? findLatestTaskList(projection)?.steps : undefined;
  const bars = working && projection !== null ? activityBars(projection.turnItems, nowMs) : [];
  return (
    <div id={props.id} className="relative z-1 flex min-w-0 flex-col gap-2.5 py-1.5 ps-3.5">
      {facts.updates.length === 0 ? null : (
        <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
          {facts.updates.map((update, index) => (
            <li
              key={update.id}
              className={cn("flex gap-2 text-xs", index > 0 && "text-muted-foreground")}
            >
              <span className="w-8 shrink-0 text-2xs leading-4 text-muted-foreground tabular-nums">
                <RelativeTimeLabel timestamp={update.at} />
              </span>
              <span className="min-w-0 wrap-anywhere" dir={textDirection(update.text)}>
                {update.text}
              </span>
            </li>
          ))}
        </ol>
      )}
      {working ? <NowLine thread={thread} facts={facts} nowMs={nowMs} /> : null}
      {todo?.some((step) => step.status !== "completed") ? <TodoLine steps={todo} /> : null}
      {steps.length === 0 ? null : <StepTrack steps={steps} />}
      {bars.some((bar) => bar.level > 0) ? (
        <div className="flex flex-col gap-1">
          <ActivityStrip bars={bars} />
          <ActivityLegend />
        </div>
      ) : null}
      {card.helpers.length === 0 ? null : (
        <ul className="-mx-2 my-0 flex list-none flex-col p-0">
          {card.helpers.map((helper) => (
            <li key={helper.id}>
              <HelperRow thread={helper} trigger={props.triggerFor(helper)} />
            </li>
          ))}
        </ul>
      )}
      <footer className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-muted-foreground">
        {git === null ? null : (
          <GitLine git={git} working={working} mainBranch={props.mainBranch} />
        )}
        <span className="-my-1 ms-auto flex items-center">
          {git !== null && (git.files.length > 0 || git.commits > 0) ? (
            <ChangesButton thread={thread} target={git.target} />
          ) : null}
          <Button size="micro" variant="ghost-muted" {...props.triggerFor(thread)}>
            <T>Open thread</T>
          </Button>
        </span>
      </footer>
    </div>
  );
}

export function stateSince(thread: Shell, state: WorkState): string | null {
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

/** What a busy thread is doing this minute, or the last thing it did while it thinks. */
export function NowLine(props: {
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
export function useHeldLabel(thread: Shell): string | null {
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

export function useItemLabel(item: NonNullable<WorkFacts["step"]>["item"] | null): string | null {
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
  now: "bg-info",
  missing: "bg-warning",
  ahead: "bg-foreground/12",
};

function StepTrack({ steps }: { readonly steps: readonly WorkStep[] }) {
  const gt = useGT();
  const labels: Record<WorkStage, string> = {
    work: gt({ context: "stage of an agent's task: it does the work" })`Work`,
    review: gt({ context: "stage of an agent's task: another agent reviews it" })`Review`,
    fixes: gt({ context: "stage of an agent's task: it fixes what the review found" })`Fixes`,
    recheck: gt({ context: "stage of an agent's task: the fixes are reviewed" })`Recheck`,
    merged: gt({ context: "stage of an agent's task: its branch is merged" })`Merged`,
  };
  return (
    <ol className="m-0 flex list-none gap-1 p-0">
      {steps.map(({ stage, state }) => (
        <li
          key={stage}
          aria-current={state === "now" ? "step" : undefined}
          className="flex min-w-0 flex-1 flex-col gap-1"
        >
          <span aria-hidden className={cn("h-1 rounded-full", STEP_BAR_CLASS[state])} />
          <span
            className={cn(
              "flex items-center gap-0.5 text-2xs",
              state === "done"
                ? "text-foreground"
                : state === "now"
                  ? "font-medium text-info-foreground"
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
                <T>Uncommitted changes</T>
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

function ActivityLegend() {
  const entries = [
    ["edit", <T key="edit">Editing</T>],
    [
      "command",
      <T key="command" context="legend: an agent running shell commands">
        Commands
      </T>,
    ],
    ["read", <T key="read">Reading, other</T>],
  ] as const;
  return (
    <div className="flex items-center gap-2 text-3xs text-muted-foreground">
      <span>
        <T>Last hour</T>
      </span>
      {entries.map(([tone, label]) => (
        <span key={tone} className="flex items-center gap-1">
          <span aria-hidden className={cn("size-1.5 rounded-xs", ACTIVITY_TONE_CLASS[tone])} />
          {label}
        </span>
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
function HelperRow({
  thread,
  trigger,
}: {
  readonly thread: Shell;
  readonly trigger: WorkerTrigger;
}) {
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

export function WorkRow(props: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly detail?: ReactNode;
  readonly time: ReactNode;
  readonly trigger: WorkerTrigger;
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
