import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { T, useGT } from "gt-react";
import { useId, useState, type ReactNode } from "react";

import { AlertTriangleIcon } from "~/classicIcons";
import { cn } from "~/lib/utils";
import { findLatestTaskList } from "~/session-logic";
import { textDirection } from "~/textDirection";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { firstTextLine } from "../sidebar/useThreadAsk";
import { WaitingAsks } from "../waiting/WaitingAsks";
import {
  NowLine,
  QUIET_MINUTES,
  SECTION_COLOR,
  stateSince,
  useHeldLabel,
  useItemLabel,
  useWorker,
  WorkMapDetails,
  type WorkerTrigger,
} from "./WorkMapDetails";
import {
  isReview,
  takesLong,
  threadWorkState,
  workStatus,
  type WorkCard,
  type WorkGit,
  type WorkSection,
  type WorkStatus,
} from "./workMap";

/** One worker: where it stands and its latest words. The rest unfolds under it. */
export function WorkMapRow(props: {
  readonly card: WorkCard;
  readonly section: WorkSection;
  readonly git: WorkGit | undefined;
  /** The branch in the project's main checkout, which goes without saying. */
  readonly mainBranch: string | null;
  readonly nowMs: number;
  readonly triggerFor: (thread: EnvironmentThreadShell) => WorkerTrigger;
  /** Set for a thread with workers under it: how those stand. */
  readonly summary?: ReactNode;
}) {
  const { card, section, nowMs, summary } = props;
  const { thread } = card;
  const gt = useGT();
  const detailsId = useId();
  const [expanded, setExpanded] = useState(false);
  const active = section === "working" || section === "reviewing" || section === "blocked";
  const worker = useWorker(thread, active || expanded);
  const status = workStatus({
    card,
    section,
    git: props.git,
    lastEditAt: worker.facts.lastEditAt,
    nowMs,
  });
  const statusLabels = useStatusLabels();
  const todo = section === "working" ? (findLatestTaskList(worker.projection)?.steps ?? []) : [];
  const since = stateSince(card.source, card.state);
  const slow = !summary && takesLong(section, since, nowMs);
  const quiet = section === "merged" || section === "done" || section === "idle";
  return (
    <li className="relative flex min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5 hover:bg-fill-hover/50">
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden
          className={cn("size-1.5 shrink-0 rounded-full", SECTION_COLOR[section])}
        />
        <h4 className="min-w-0 flex-1 text-sm" dir={textDirection(thread.title)}>
          {/* The title's button covers the row; the controls below sit above it. */}
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={expanded ? detailsId : undefined}
            onClick={() => setExpanded(!expanded)}
            className={cn(
              "block w-full cursor-pointer truncate text-left after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring",
              quiet ? "text-muted-foreground" : "font-medium",
            )}
          >
            {thread.title}
          </button>
        </h4>
        {todo.length === 0 ? null : (
          <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
            {gt({
              context: "finished steps of an agent's checklist",
            })`${{ done: todo.filter((step) => step.status === "completed").length }} of ${{ total: todo.length }}`}
          </span>
        )}
        <span className={cn("shrink-0 text-2xs font-medium", STATUS_CLASS[status])}>
          {statusLabels[status]}
        </span>
        <span
          className={cn(
            "flex w-9 shrink-0 items-center justify-end gap-0.5 text-2xs tabular-nums",
            slow ? "text-warning-foreground" : "text-muted-foreground",
          )}
        >
          {slow ? (
            <AlertTriangleIcon
              role="img"
              aria-label={gt`Taking longer than usual`}
              className="size-3 shrink-0"
            />
          ) : null}
          <RelativeTimeLabel timestamp={since} />
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-1 ps-3.5">
        {section === "blocked" ? (
          <Asks card={card} />
        ) : summary ? (
          <LineText>{summary}</LineText>
        ) : quiet || (expanded && card.source === thread && card.state !== "stopped") ? null : (
          <LatestLine card={card} section={section} git={props.git} nowMs={nowMs} />
        )}
      </div>
      {expanded ? (
        <WorkMapDetails
          id={detailsId}
          card={card}
          section={section}
          worker={worker}
          git={props.git}
          mainBranch={props.mainBranch}
          nowMs={nowMs}
          triggerFor={props.triggerFor}
        />
      ) : null}
    </li>
  );
}

const STATUS_CLASS: Record<WorkStatus, string> = {
  blocked: "text-warning-foreground",
  stopped: "text-error-foreground",
  working: "text-info-foreground",
  fixing: "text-info-foreground",
  finishing: "text-info-foreground",
  reviewing: "text-info-foreground",
  uncommitted: "text-warning-foreground",
  rechecking: "text-info-foreground",
  unreviewed: "text-foreground",
  fixed: "text-foreground",
  unmerged: "text-success-foreground",
  merged: "text-success-foreground",
  unknown: "text-muted-foreground",
  done: "text-muted-foreground",
  idle: "text-muted-foreground",
};

function useStatusLabels(): Record<WorkStatus, string> {
  const gt = useGT();
  return {
    blocked: gt`Needs you`,
    stopped: gt`Stopped early`,
    working: gt`Working`,
    fixing: gt({ context: "status: an agent works on what a review found" })`Fixing`,
    finishing: gt({ context: "status: an agent runs its last checks" })`Finishing`,
    reviewing: gt({ context: "status: a review of an agent's work is running" })`Reviewing`,
    uncommitted: gt({ context: "status: an agent finished without a commit" })`Not committed`,
    unmerged: gt({ context: "status: an agent's branch waits to be merged" })`To merge`,
    rechecking: gt({
      context: "status: the fixes after a review are being reviewed",
    })`Rechecking`,
    unreviewed: gt({ context: "status: an agent finished, nobody reviewed it yet" })`To review`,
    fixed: gt({ context: "status: an agent fixed what a review found, not rechecked yet" })`Fixed`,
    merged: gt({ context: "status: an agent's branch is in the main one" })`Merged`,
    unknown: gt`Finished`,
    done: gt({ context: "status: nothing is left to do for an agent" })`Done`,
    idle: gt`Not started`,
  };
}

/** What the worker, its review or its subagents ask, answered in place. */
function Asks({ card }: { readonly card: WorkCard }) {
  return [card.thread, ...card.helpers]
    .filter((thread) => threadWorkState(thread) === "blocked")
    .map((thread) => (
      <div key={thread.id} className="relative z-1 flex min-w-0 flex-col gap-1.5 pt-0.5 pb-1">
        {thread === card.thread ? null : (
          <span className="truncate text-2xs text-muted-foreground">{thread.title}</span>
        )}
        <WaitingAsks thread={thread} />
      </div>
    ));
}

function LineText({ children }: { readonly children: ReactNode }) {
  return <p className="truncate text-xs text-muted-foreground">{children}</p>;
}

/** The latest words of whoever is busy on it, or why nothing moves. */
function LatestLine(props: {
  readonly card: WorkCard;
  readonly section: WorkSection;
  readonly git: WorkGit | undefined;
  readonly nowMs: number;
}) {
  const { source, state } = props.card;
  const live = state === "working";
  const gt = useGT();
  const { facts } = useWorker(source, live);
  const held = useHeldLabel(source);
  const doing = useItemLabel(facts.step?.item ?? null);
  if (state === "stopped") {
    return (
      <p className="line-clamp-2 text-xs wrap-anywhere text-error-foreground">
        {firstTextLine(source.runtime?.lastError) ?? <T>It stopped before it finished.</T>}
      </p>
    );
  }
  if (!live) {
    // Before a merge the verdict matters more than the worker's report.
    const review = props.section === "unmerged" ? props.card.helpers.findLast(isReview) : undefined;
    const message = (review ?? source).source.latestVisibleMessage;
    if (props.git === "unavailable") {
      return (
        <LineText>
          <T>Its branch can't be compared, so look before you close it</T>
        </LineText>
      );
    }
    return message?.role === "assistant" ? (
      <LineText>{firstTextLine(message.text)}</LineText>
    ) : null;
  }
  const { step, updates } = facts;
  if (
    held === null &&
    step !== null &&
    props.nowMs - Date.parse(step.at) >= QUIET_MINUTES * 60_000
  ) {
    return <NowLine thread={source} facts={facts} nowMs={props.nowMs} />;
  }
  const runStart = source.latestRun?.startedAt ?? source.latestRun?.requestedAt;
  const update = updates[0];
  const fresh = update !== undefined && !(runStart && update.at < runStart);
  return <LineText>{held ?? (fresh ? update.text : (doing ?? gt`Thinking`))}</LineText>;
}
