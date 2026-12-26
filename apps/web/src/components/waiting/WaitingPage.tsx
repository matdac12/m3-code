import { useAtomValue } from "@effect/atom-react";
import { part, plural, T, useGT, Var } from "gt-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { InboxIcon } from "~/classicIcons";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useEnvironments } from "~/state/environments";
import { PageEmptyState } from "../PageEmptyState";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { useWaitingThreads } from "./useWaitingThreads";
import { WaitingCard } from "./WaitingCard";
import {
  byLongestWait,
  machineCoverageAtom,
  type WaitingKind,
  type WaitingThread,
} from "./waitingThreads";

const cardKey = (item: WaitingThread) => `${item.kind}:${item.key}`;

export function WaitingPage() {
  const gt = useGT();
  const waiting = useWaitingThreads();
  const { checked, behind } = useAtomValue(machineCoverageAtom);
  const multipleMachines = useEnvironments().environments.length > 1;
  // A tracer can start working or ask something while the user types to it. The reply they write
  // keeps its card until it is sent or cleared.
  const [writing, setWriting] = useState<ReadonlyMap<string, WaitingThread>>(new Map());
  const listed = new Set(waiting.map(cardKey));
  const threads = [
    ...waiting,
    ...[...writing.values()].filter((item) => !listed.has(cardKey(item))),
  ].toSorted(byLongestWait);
  const blocked = new Set(waiting.flatMap((item) => (item.kind === "blocked" ? [item.key] : [])));
  const listRef = useFocusAfterRemoval(threads.map(cardKey).join(" "));
  const section = (kind: WaitingKind, title: ReactNode) => {
    const items = threads.filter((item) => item.kind === kind);
    return items.length === 0 ? null : (
      <section className="flex flex-col gap-2">
        <h2 className="flex items-baseline gap-1.5 text-sm text-muted-foreground">
          {title}
          <span className="text-xs tabular-nums">{items.length}</span>
        </h2>
        {items.map((item) => (
          <WaitingCard
            key={item.key}
            item={item}
            showMachine={multipleMachines}
            blocked={blocked.has(item.key)}
            onWriting={(isWriting) =>
              setWriting((current) => {
                if (!isWriting && !current.has(item.key)) return current;
                const next = new Map(current);
                if (isWriting) next.set(item.key, item);
                else next.delete(item.key);
                return next;
              })
            }
          />
        ))}
      </section>
    );
  };
  return (
    <SidebarInset
      {...workspaceAreaProps("waiting", 1, gt`Waiting on you`)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt`Waiting on you`} className="flex-1">
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T>Waiting on you</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <p role="status" className="sr-only">
          {gt`${plural(
            { count: waiting.length },
            {
              one: part`${{ count: waiting.length }} thread is waiting on you`,
              other: part`${{ count: waiting.length }} threads are waiting on you`,
            },
          )}`}
        </p>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
          {threads.length === 0 ? (
            <div className="flex min-h-full items-center px-5 py-12">
              <PageEmptyState
                icon={<InboxIcon />}
                title={
                  !checked ? (
                    <T>Checking your machines…</T>
                  ) : behind.length > 0 ? (
                    <T>Nothing is waiting on the machines in reach</T>
                  ) : (
                    <T>Nothing is waiting on you</T>
                  )
                }
                description={
                  checked && behind.length > 0 ? (
                    <BehindNote machines={behind} />
                  ) : (
                    <T>Questions, approvals, failures and new tracer replies show up here.</T>
                  )
                }
              />
            </div>
          ) : (
            <WorkspacePageContainer>
              {checked && behind.length > 0 ? (
                <p className="text-xs text-warning-foreground">
                  <BehindNote machines={behind} />
                </p>
              ) : null}
              {section("blocked", <T>Waiting for your answer</T>)}
              {section("reply", <T>Your tracers replied</T>)}
              {section("talk", <T>Threads you are talking with</T>)}
              {section("failed", <T>Failed</T>)}
            </WorkspacePageContainer>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}

function BehindNote({ machines }: { readonly machines: readonly string[] }) {
  return (
    <T>
      Not connected to <Var>{machines.join(", ")}</Var>. Something there may be waiting too.
    </T>
  );
}

/** Moves focus to the card that takes the place of a cleared one, so the keyboard keeps its spot. */
function useFocusAfterRemoval(cards: string) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const focusedIndex = useRef(-1);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus is lost in the DOM only once the card that held it is removed
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null || cards === "") return;
    const all = () => [...list.querySelectorAll<HTMLElement>("[data-testid=waiting-card]")];
    if (focusedIndex.current >= 0 && list.ownerDocument.activeElement === list.ownerDocument.body) {
      all()
        .at(Math.min(focusedIndex.current, all().length - 1))
        ?.focus({ preventScroll: true });
    }
    const remember = () => {
      const active = list.ownerDocument.activeElement;
      focusedIndex.current = all().findIndex((card) => card.contains(active));
    };
    const forget = (event: PointerEvent) => {
      if (event.target instanceof Node && !list.contains(event.target)) focusedIndex.current = -1;
    };
    remember();
    const { ownerDocument } = list;
    list.addEventListener("focusin", remember);
    ownerDocument.addEventListener("pointerdown", forget);
    return () => {
      list.removeEventListener("focusin", remember);
      ownerDocument.removeEventListener("pointerdown", forget);
    };
  }, [cards]);
  return listRef;
}
