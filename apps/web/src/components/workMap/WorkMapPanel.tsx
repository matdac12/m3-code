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
import { SECTION_COLOR, WorkRow } from "./WorkMapDetails";
import { WorkMapRow } from "./WorkMapRow";
import {
  arrangeWorkCards,
  branchSection,
  buildWorkCards,
  findFileClashes,
  listTracerThreads,
  supervisingTracer,
  threadShellKey,
  threadsToTrace,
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
  "reviewing",
  "uncommitted",
  "unreviewed",
  "unmerged",
  "unknown",
  "merged",
  "done",
  "idle",
];

/** Where each of a tracer's workers stands, beside the tracer's chat. */
export function WorkMapPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const nowMinute = useNowMinute();
  const now = `${nowMinute}:00.000Z`;
  const { threads: projectThreads, rootOf } = useTracerProject(threadRef);
  const connected = useConnectedEnvironmentIds();
  const known = useThreadLaunchers(NO_THREADS, connected);
  const traced = threadsToTrace(projectThreads, known, now);
  const launchers = useThreadLaunchers(traced, connected);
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
      traced.some((thread) => launchers[threadShellKey(thread)] === undefined);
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

  const branches = arrangeWorkCards(cards);
  const ownSection = (card: WorkCard) => workSection(card, gitByKey[card.key]);
  const headSections = new Map(
    branches.map((branch) => [branch.head, branchSection(branch, ownSection)]),
  );
  const sectionOf = (card: WorkCard) => headSections.get(card) ?? ownSection(card);
  const shown = countSections(cards.map(sectionOf));
  const clashes = findFileClashes(cards, (card) => gitByKey[card.key]);
  const renderRow = (card: WorkCard, summary?: ReactNode) => (
    <WorkMapRow
      key={card.key}
      card={card}
      section={sectionOf(card)}
      git={gitByKey[card.key]}
      mainBranch={rootStatus?.refName ?? null}
      nowMs={Date.parse(now)}
      triggerFor={triggerFor}
      summary={summary}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-col gap-1.5 border-b border-border/40 px-3 pt-2 pb-3">
        {shown.length === 0 ? null : (
          <>
            <div aria-hidden className="mb-0.5 flex h-1.5 gap-0.5">
              {shown.flatMap(([section, count]) =>
                Array.from({ length: count }, (_, index) => (
                  <span
                    key={`${section}:${index}`}
                    className={cn("min-w-px flex-1 rounded-full", SECTION_COLOR[section])}
                  />
                )),
              )}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {shown.map(([section, count]) => (
                <SectionCount key={section} section={section} count={count} />
              ))}
            </div>
          </>
        )}
        {rootStatus?.hasUpstream && rootStatus.refName !== null && rootStatus.aheadCount > 0 ? (
          <UnpushedNote branch={rootStatus.refName} count={rootStatus.aheadCount} />
        ) : null}
      </header>
      <ScrollArea scrollFade className="min-h-0 flex-1">
        <div className="flex flex-col gap-3 px-3 pt-2 pb-6">
          {clashes.length > 0 ? <ClashNotice clashes={clashes} /> : null}
          <ul className="-mx-2 my-0 flex list-none flex-col gap-0.5 p-0">
            {branches.flatMap(({ head, workers }) =>
              workers.length === 0
                ? [renderRow(head)]
                : [
                    renderRow(
                      head,
                      <SectionCounts sections={countSections(workers.map(sectionOf))} />,
                    ),
                    <li key={`${head.key}:workers`} className="ms-3 border-s border-border ps-1">
                      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                        {workers.map((worker) => renderRow(worker))}
                      </ul>
                    </li>,
                  ],
            )}
          </ul>
          {wrappedUp.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-medium text-muted-foreground">
                <T>Wrapped up today</T>
              </h3>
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
            </section>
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

const countSections = (sections: readonly WorkSection[]) =>
  SECTIONS.flatMap((section) => {
    const count = sections.filter((candidate) => candidate === section).length;
    return count === 0 ? [] : [[section, count] as const];
  });

function useCountLabel(): (section: WorkSection, count: number) => string {
  const gt = useGT();
  return (section, count) => {
    const labels: Record<WorkSection, string> = {
      blocked: gt`${plural(
        { count },
        { one: part`${{ count }} needs you`, other: part`${{ count }} need you` },
      )}`,
      stopped: gt`${{ count }} stopped early`,
      working: gt`${{ count }} working`,
      reviewing: gt`${{ count }} in review`,
      uncommitted: gt`${{ count }} not committed`,
      unreviewed: gt`${{ count }} to review`,
      unmerged: gt`${{ count }} to merge`,
      merged: gt`${{ count }} merged`,
      unknown: gt`${{ count }} not checked`,
      done: gt`${{ count }} done`,
      idle: gt`${{ count }} not started`,
    };
    return labels[section];
  };
}

function SectionCount(props: { readonly section: WorkSection; readonly count: number }) {
  const labelOf = useCountLabel();
  return (
    <span className="flex items-center gap-1.5 text-xs tabular-nums">
      <span
        aria-hidden
        className={cn("size-1.5 shrink-0 rounded-full", SECTION_COLOR[props.section])}
      />
      {labelOf(props.section, props.count)}
    </span>
  );
}

function SectionCounts(props: { readonly sections: ReturnType<typeof countSections> }) {
  const labelOf = useCountLabel();
  return props.sections.map(([section, count]) => labelOf(section, count)).join(" · ");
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
