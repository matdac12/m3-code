import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import { isCompleteTurnItemRow } from "@t3tools/client-runtime/state/threads";
import { turnItemIsWorkspacePreparation } from "@t3tools/client-runtime/state/turn-item-presentation";
import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import type { RunId } from "@t3tools/contracts";
import { type M, msg } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { projectedWorkEntry, workLogEntryIsToolLike } from "../../session-logic";
import { activityMarkKind, type ActivityMarkKind } from "./ActivityMark";
import { workEntryIconName } from "./TimelineWorkEntryRow.logic";
import { stepLabel } from "./turnDetailAnnouncement";

export interface ActivityStep {
  readonly id: string;
  readonly runId: RunId;
  readonly ordinal: number;
  /** Null while the agent waits on a subagent, which the pill words itself. */
  readonly label: string | null;
  readonly command: string | null;
  readonly mark: ActivityMarkKind;
}

/** Long enough to read a step before the next one replaces it. */
const STEP_DWELL_MS = 700;
/** How long the last step stays when nothing newer runs. */
const STEP_GAP_MS = 5_000;

/** The newest thing the run has going that can be named. */
export function runningStep(
  items: ReadonlyArray<ThreadStructureVisibleTurnItem>,
  runId: RunId,
  workspaceRoot: string | undefined,
  m: M,
): ActivityStep | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const row = items[index]!;
    const { item } = row;
    if (item.runId !== runId || item.status !== "running") continue;
    const step = {
      id: item.id,
      runId,
      ordinal: item.ordinal,
      command: null,
      mark: "work" as const,
    };
    if (item.type === "subagent") return { ...step, label: null };
    if (item.type === "reasoning") return { ...step, label: m(msg("Thinking")), mark: "think" };
    if (item.type === "assistant_message")
      return { ...step, label: m(msg("Writing")), mark: "edit" };
    // A task list updates in an instant and has its own line in the panel.
    if (
      item.type === "todo_list" ||
      item.type === "approval_request" ||
      item.type === "user_input_request" ||
      !isCompleteTurnItemRow(row) ||
      turnItemIsWorkspacePreparation(item)
    ) {
      continue;
    }
    const entry = projectedWorkEntry(row, m);
    if (!workLogEntryIsToolLike(entry)) continue;
    const label = stepLabel(entry, workspaceRoot, !!workspaceRoot?.includes("\\"), m);
    if (label === null) continue;
    return {
      ...step,
      label,
      mark: activityMarkKind(workEntryIconName(entry, m)),
      command: item.type === "command_execution" ? commandDisplayText(item.input) : null,
    };
  }
  return null;
}

/**
 * `running`, held long enough to read and across the gap between two steps. A background command
 * keeps running under newer steps, so falling back to an older step counts as a gap too.
 */
export function useSettledStep(
  running: ActivityStep | null,
  runId: RunId | null | undefined,
): ActivityStep | null {
  const [state, setState] = useState({ step: running, at: 0 });
  const shown = state.step?.runId === runId ? state.step : null;
  const same = running?.id === shown?.id;
  // Kept current, so the step reads the same once it is over.
  if (
    same &&
    running &&
    shown &&
    (running.label !== shown.label ||
      running.command !== shown.command ||
      running.mark !== shown.mark)
  ) {
    setState({ ...state, step: running });
  }
  const shownAt = shown === null ? 0 : state.at;
  const gap = shown !== null && (running === null || running.ordinal < shown.ordinal);
  const show = useEffectEvent(() => setState({ step: running, at: performance.now() }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the timer paces steps that change faster than they can be read
  useEffect(() => {
    if (same) return;
    const holdMs = gap ? STEP_GAP_MS : Math.max(0, shownAt + STEP_DWELL_MS - performance.now());
    const timer = window.setTimeout(show, holdMs);
    return () => window.clearTimeout(timer);
  }, [same, gap, shownAt]);
  return same ? running : shown;
}
