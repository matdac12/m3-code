import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { part, plural, T, useGT, Var } from "gt-react";
import { useState, type ReactNode } from "react";

import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, MapIcon } from "~/classicIcons";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useSideThreadTrigger } from "~/hooks/useSideThreadTrigger";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { openSideThread } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { useDelegatedUnderParent, useQuietThreadShells } from "~/state/entities";
import { useConnectedEnvironmentIds } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { vcsEnvironment } from "~/state/vcs";
import { buildThreadRouteParams } from "~/threadRoutes";
import { PageEmptyState } from "../PageEmptyState";
import { groupSidebarThreadsByProject, listsOwnSidebarRow } from "../Sidebar.logic";
import { arrangeCaptainFolder } from "../sidebar/captainFolders";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { useThreadLaunchers } from "../sidebar/useThreadLaunchers";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import {
  ACTIVITY_TONE_CLASS,
  QuietWorkRow,
  SECTION_COLOR,
  WorkMapCard,
  WorkRow,
} from "./WorkMapCard";
import {
  buildWorkCards,
  findFileClashes,
  listTracerThreads,
  supervisingTracer,
  threadShellKey,
  type FileClash,
  type WorkCard,
  type WorkSection,
  workSection,
} from "./workMap";
import { workGitAtom, type WorkTree } from "./workMapGit";

const NO_THREADS: readonly EnvironmentThreadShell[] = [];
const FOLDED_ROWS = 5;

const SECTIONS: readonly WorkSection[] = [
  "blocked",
  "stopped",
  "working",
  "uncommitted",
  "unmerged",
  "unknown",
  "done",
  "idle",
];

/** Sections with nothing to act on list one line per worker. */
const ROW_SECTIONS: ReadonlySet<WorkSection> = new Set(["unknown", "done", "idle"]);

/** Where each of a tracer's workers stands, beside the tracer's chat. */
export function WorkMapPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const nowMinute = useNowMinute();
  const now = `${nowMinute}:00.000Z`;
  const { threads: projectThreads, rootOf } = useTracerProject(threadRef);
  const launchers = useThreadLaunchers(projectThreads, useConnectedEnvironmentIds());
  const tracerKey = scopedThreadKey(threadRef);
  const threadByKey = new Map(projectThreads.map((thread) => [threadShellKey(thread), thread]));
  const tracer = threadByKey.get(tracerKey);
  const lead = arrangeCaptainFolder(
    projectThreads.filter(
      (thread) => thread.settledOverride !== "settled" && !effectiveSnoozed(thread, { now }),
    ),
    { keyOf: threadShellKey, rankOf: () => 0, launcherOf: () => null },
  )?.lead;
  const leadKey = lead === undefined ? null : threadShellKey(lead);
  const { cards, wrappedUp } = buildWorkCards({
    threads: listTracerThreads({ tracerKey, leadKey, projectThreads, launchers }),
    launchers,
    now,
  });
  const trees = cards.flatMap((card): WorkTree[] => {
    const { key, thread, state } = card;
    if (thread.worktreePath === null) return [];
    const over = supervisingTracer(card, threadByKey);
    return [
      {
        key,
        environmentId: thread.environmentId,
        cwd: thread.worktreePath,
        base:
          over === null
            ? rootOf(thread)
            : over.environmentId === thread.environmentId
              ? over.worktreePath
              : null,
        tick: state === "working" ? nowMinute : null,
      },
    ];
  });
  const gitByKey = useAtomValue(workGitAtom(trees));
  const triggerFor = useOpenWorker(threadRef);
  const root = tracer === undefined ? null : rootOf(tracer);
  const { data: rootStatus } = useEnvironmentQuery(
    root === null
      ? null
      : vcsEnvironment.status({ environmentId: threadRef.environmentId, input: { cwd: root } }),
  );

  if (cards.length === 0 && wrappedUp.length === 0) {
    // Only a tracer under the lead depends on who started what, and that is read once per thread.
    const loading =
      leadKey !== tracerKey &&
      projectThreads.some((thread) => launchers[threadShellKey(thread)] === undefined);
    return (
      <div className="flex h-full items-center px-5 py-12">
        <PageEmptyState
          icon={<MapIcon />}
          title={loading ? <T>Looking for its workers…</T> : <T>No workers yet</T>}
          description={<T>This tracer's threads show up here, with what each one is doing.</T>}
        />
      </div>
    );
  }

  const cardsBySection = new Map(
    SECTIONS.map((section) => [
      section,
      cards.filter((card) => workSection(card, gitByKey[card.key]) === section),
    ]),
  );
  const shown = SECTIONS.filter((section) => cardsBySection.get(section)!.length > 0);
  const clashes = findFileClashes(cards, (card) => gitByKey[card.key]);
  const isUrgent = (section: WorkSection) => section === "blocked" || section === "stopped";
  const renderSection = (section: WorkSection) => {
    const items = cardsBySection.get(section)!;
    return (
      <MapSection
        key={section}
        section={section}
        accessory={section === "working" ? <ActivityLegend /> : null}
      >
        {ROW_SECTIONS.has(section) ? (
          <FoldedRows
            items={items.toReversed()}
            render={(card) => (
              <QuietWorkRow
                key={card.key}
                card={card}
                git={gitByKey[card.key]}
                trigger={triggerFor(card.thread)}
              />
            )}
          />
        ) : (
          <div className="grid grid-cols-1 items-start gap-2 @3xl:grid-cols-2">
            {items.map((card) => (
              <WorkMapCard
                key={card.key}
                card={card}
                section={section}
                git={gitByKey[card.key]}
                mainBranch={rootStatus?.refName ?? null}
                nowMs={Date.parse(now)}
                triggerFor={triggerFor}
              />
            ))}
          </div>
        )}
      </MapSection>
    );
  };

  return (
    <div data-work-map className="@container flex h-full min-h-0 flex-col">
      <header className="flex flex-col gap-1.5 border-b border-border/40 px-3 pt-2 pb-3">
        {shown.length === 0 ? null : (
          <>
            <div aria-hidden className="mb-0.5 flex h-1.5 gap-0.5">
              {shown.flatMap((section) =>
                cardsBySection
                  .get(section)!
                  .map((card) => (
                    <span
                      key={card.key}
                      className={cn("min-w-px flex-1 rounded-full", SECTION_COLOR[section])}
                    />
                  )),
              )}
            </div>
            <div className="-mx-1 flex flex-wrap gap-x-1">
              {shown.map((section) => (
                <SectionCount
                  key={section}
                  section={section}
                  count={cardsBySection.get(section)!.length}
                />
              ))}
            </div>
          </>
        )}
        {rootStatus?.hasUpstream && rootStatus.refName !== null && rootStatus.aheadCount > 0 ? (
          <UnpushedNote branch={rootStatus.refName} count={rootStatus.aheadCount} />
        ) : null}
      </header>
      <ScrollArea scrollFade className="min-h-0 flex-1">
        <div className="flex flex-col gap-5 px-3 pt-3 pb-6">
          {shown.filter(isUrgent).map(renderSection)}
          {clashes.length > 0 ? <ClashNotice clashes={clashes} /> : null}
          {shown.filter((section) => !isUrgent(section)).map(renderSection)}
          {wrappedUp.length > 0 ? (
            <MapSection section="wrapped">
              <FoldedRows
                items={wrappedUp}
                render={(thread) => (
                  <WorkRow
                    key={threadShellKey(thread)}
                    icon={<CheckIcon />}
                    title={thread.title}
                    time={<RelativeTimeLabel timestamp={thread.settledAt} />}
                    trigger={triggerFor(thread)}
                    quiet
                  />
                )}
              />
            </MapSection>
          ) : null}
        </div>
      </ScrollArea>
    </div>
  );
}

/** The threads of the tracer's project as the sidebar groups it, on every machine. */
function useTracerProject(threadRef: ScopedThreadRef) {
  const groups = useSidebarProjectGroups();
  const threads = filterVisibleThreadListThreads(useQuietThreadShells(), {
    delegatedUnderParent: useDelegatedUnderParent(),
  }).filter((thread) => thread.archivedAt === null && listsOwnSidebarRow(thread));
  const folder = groupSidebarThreadsByProject(groups, threads, () => false).find((candidate) =>
    candidate.threads.some(
      (thread) =>
        thread.environmentId === threadRef.environmentId && thread.id === threadRef.threadId,
    ),
  );
  return {
    threads: folder?.threads ?? NO_THREADS,
    rootOf: (thread: EnvironmentThreadShell) =>
      folder?.group.memberProjects.find(
        (project) =>
          project.environmentId === thread.environmentId && project.id === thread.projectId,
      )?.workspaceRoot ?? null,
  };
}

/** Opens a worker as a tab beside the tracer, so the map stays one click away. */
function useOpenWorker(panelRef: ScopedThreadRef) {
  const navigate = useNavigate();
  const trigger = useSideThreadTrigger();
  return (thread: EnvironmentThreadShell) =>
    trigger(
      (intent) =>
        openSideThread({
          threadRef: scopeThreadRef(thread.environmentId, thread.id),
          panelRef,
          intent,
          navigate: (ref) =>
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(ref),
            }),
        }),
      { panel: thread.environmentId === panelRef.environmentId },
    );
}

function useSectionTitle(section: WorkSection | "wrapped"): string {
  const gt = useGT();
  const titles: Record<WorkSection | "wrapped", string> = {
    blocked: gt`Needs you`,
    stopped: gt`Stopped early`,
    working: gt({ context: "heading over agents at work" })`Working`,
    uncommitted: gt`Finished, but not committed`,
    unmerged: gt`Finished, not merged yet`,
    unknown: gt`Finished, branch not checked`,
    done: gt`Finished, nothing left to merge`,
    idle: gt`Not started`,
    wrapped: gt`Wrapped up today`,
  };
  return titles[section];
}

function MapSection(props: {
  readonly section: WorkSection | "wrapped";
  readonly accessory?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section data-section={props.section} className="flex scroll-mt-3 flex-col gap-2">
      <div className="flex min-h-4 items-center justify-between gap-3">
        <h3 className="text-xs font-medium text-muted-foreground">
          {useSectionTitle(props.section)}
        </h3>
        {props.accessory}
      </div>
      {props.children}
    </section>
  );
}

/** A count in the header that jumps to its section. */
function SectionCount({
  section,
  count,
}: {
  readonly section: WorkSection;
  readonly count: number;
}) {
  const gt = useGT();
  const labels: Record<WorkSection, string> = {
    blocked: gt`${plural(
      { count },
      { one: part`${{ count }} needs you`, other: part`${{ count }} need you` },
    )}`,
    stopped: gt`${{ count }} stopped early`,
    working: gt`${{ count }} working`,
    uncommitted: gt`${{ count }} not committed`,
    unmerged: gt`${{ count }} to merge`,
    unknown: gt`${{ count }} not checked`,
    done: gt`${{ count }} done`,
    idle: gt`${{ count }} not started`,
  };
  return (
    <button
      type="button"
      onClick={(event) =>
        event.currentTarget
          .closest("[data-work-map]")
          ?.querySelector(`[data-section="${section}"]`)
          ?.scrollIntoView({ block: "start" })
      }
      className="flex cursor-pointer items-center gap-1.5 rounded-sm px-1 py-0.5 text-xs tabular-nums hover:bg-fill-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", SECTION_COLOR[section])} />
      {labels[section]}
    </button>
  );
}

function FoldedRows<Item>(props: {
  readonly items: readonly Item[];
  readonly render: (item: Item) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const hidden = expanded ? 0 : Math.max(0, props.items.length - FOLDED_ROWS);
  return (
    <div className="-mx-2 flex flex-col">
      {props.items.slice(0, props.items.length - hidden).map(props.render)}
      {hidden > 0 ? (
        <div className="px-0.5 pt-1">
          <Button size="xs" variant="ghost-muted" onClick={() => setExpanded(true)}>
            <T>
              Show <Var>{hidden}</Var> more
            </T>
          </Button>
        </div>
      ) : null}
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

function UnpushedNote({ branch, count }: { readonly branch: string; readonly count: number }) {
  const gt = useGT();
  return (
    <p className="text-xs text-muted-foreground">
      {gt`${plural(
        { count },
        {
          one: part`${{ branch }} has ${{ count }} commit you have not pushed`,
          other: part`${{ branch }} has ${{ count }} commits you have not pushed`,
        },
      )}`}
    </p>
  );
}

/** Worth knowing before a merge, not an alarm: git often merges two edits to one file. */
function ClashNotice({ clashes }: { readonly clashes: readonly FileClash[] }) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const count = clashes.length;
  return (
    <div className="rounded-lg border border-border/60">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <AlertTriangleIcon aria-hidden className="size-3.5 shrink-0 text-warning-foreground" />
        <span className="min-w-0 flex-1">
          {gt`${plural(
            { count },
            {
              one: part`${{ count }} file was changed by more than one worker`,
              other: part`${{ count }} files were changed by more than one worker`,
            },
          )}`}
        </span>
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-180",
          )}
        />
      </button>
      {expanded ? (
        <ul className="m-0 flex list-none flex-col gap-2 border-t border-border/40 px-3 py-2 text-xs">
          {clashes.map((clash) => (
            <li key={clash.key} className="min-w-0">
              <div className="font-mono wrap-anywhere">{clash.path}</div>
              {clash.cards.map((card: WorkCard) => (
                <div key={card.key} className="wrap-anywhere text-muted-foreground">
                  {card.thread.title}
                </div>
              ))}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
