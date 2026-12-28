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
import { draftedItems, WaitingItemCard } from "./WaitingItemCard";
import { isWithdrawn, type ListedItem, useWaitingItems } from "./waitingItems";
import type { WaitingItemKind } from "./waitingLists";
import {
  byLongestWait,
  machineCoverageAtom,
  type WaitingKind,
  type WaitingThread,
} from "./waitingThreads";

const cardKey = (item: WaitingThread) => `${item.kind}:${item.key}`;
const itemKey = (item: ListedItem) => item.key;

export function WaitingPage() {
  const gt = useGT();
  const waiting = useWaitingThreads();
  const { checked, behind } = useAtomValue(machineCoverageAtom);
  const multipleMachines = useEnvironments().environments.length > 1;
  const lists = useWaitingItems("page");
  const [keptThreads, onWritingThread] = useKeptWhileWriting(waiting, cardKey);
  const threads = keptThreads.toSorted(byLongestWait);
  const [items, onWritingItem] = useKeptWhileWriting(lists.items, itemKey, draftedItems);
  const blocked = new Set(waiting.flatMap((item) => (item.kind === "blocked" ? [item.key] : [])));
  const listRef = useFocusAfterRemoval(
    [...threads.map(cardKey), ...items.map((item) => `${item.key}:${item.answer !== null}`)].join(
      " ",
    ),
  );
  const count = waiting.length + lists.open;
  const allChecked = checked && lists.checked;
  const notes =
    allChecked && behind.length + lists.unreadable.length > 0 ? (
      <CoverageNotes behind={behind} unreadable={lists.unreadable} />
    ) : null;
  const threadSection = (kind: WaitingKind, title: ReactNode) => (
    <Section title={title}>
      {threads
        .filter((item) => item.kind === kind)
        .map((item) => (
          <WaitingCard
            key={item.key}
            item={item}
            showMachine={multipleMachines}
            blocked={blocked.has(item.key)}
            onWriting={(isWriting) => onWritingThread(item, isWriting)}
          />
        ))}
    </Section>
  );
  const itemSection = (kind: WaitingItemKind, title: ReactNode) => (
    <Section title={title}>
      {items
        .filter(({ item }) => item.kind === kind)
        .map((item) => (
          <WaitingItemCard
            key={item.key}
            listed={item}
            withdrawn={isWithdrawn(lists, item)}
            showMachine={multipleMachines}
            onWriting={(isWriting) => onWritingItem(item, isWriting)}
          />
        ))}
    </Section>
  );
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
            { count },
            {
              one: part`${{ count }} thing is waiting on you`,
              other: part`${{ count }} things are waiting on you`,
            },
          )}`}
        </p>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
          {threads.length + items.length === 0 ? (
            <div className="flex min-h-full items-center px-5 py-12">
              <PageEmptyState
                icon={<InboxIcon />}
                title={
                  !allChecked ? (
                    <T>Checking your machines…</T>
                  ) : behind.length > 0 ? (
                    <T>Nothing is waiting on the machines in reach</T>
                  ) : lists.unreadable.length > 0 ? (
                    <T>Nothing else is waiting on you</T>
                  ) : (
                    <T>Nothing is waiting on you</T>
                  )
                }
                description={
                  notes ?? (
                    <T>
                      Questions, approvals, failures, new replies and what your tracers ask of you
                      show up here.
                    </T>
                  )
                }
              />
            </div>
          ) : (
            <WorkspacePageContainer>
              {notes ? <p className="text-xs text-warning-foreground">{notes}</p> : null}
              {threadSection("blocked", <T>Waiting for your answer</T>)}
              {itemSection("decide", <T>Decide</T>)}
              {itemSection("try", <T>Try now</T>)}
              {itemSection("do", <T>Only you can do</T>)}
              {threadSection("reply", <T>Your tracers replied</T>)}
              {threadSection("talk", <T>Threads you are talking with</T>)}
              {threadSection("failed", <T>Failed</T>)}
            </WorkspacePageContainer>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}

function Section(props: { readonly title: ReactNode; readonly children: readonly ReactNode[] }) {
  return props.children.length === 0 ? null : (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-baseline gap-1.5 text-sm text-muted-foreground">
        {props.title}
        <span className="text-xs tabular-nums">{props.children.length}</span>
      </h2>
      {props.children}
    </section>
  );
}

/**
 * A thread can start working, or a tracer can drop an item, while the user types to it. What they
 * write keeps its card until it is sent or cleared.
 */
function useKeptWhileWriting<Item>(
  items: readonly Item[],
  keyOf: (item: Item) => string,
  drafted: () => ReadonlyMap<string, Item> = () => new Map(),
) {
  const [writing, setWriting] = useState(drafted);
  const listed = new Set(items.map(keyOf));
  const kept = [...writing].flatMap(([key, item]) => (listed.has(key) ? [] : [item]));
  const onWriting = (item: Item, isWriting: boolean) =>
    setWriting((current) => {
      const key = keyOf(item);
      if (isWriting ? current.get(key) === item : !current.has(key)) return current;
      const next = new Map(current);
      if (isWriting) next.set(key, item);
      else next.delete(key);
      return next;
    });
  return [[...items, ...kept], onWriting] as const;
}

function CoverageNotes(props: {
  readonly behind: readonly string[];
  readonly unreadable: readonly string[];
}) {
  return (
    <>
      {props.behind.length > 0 ? (
        <T>
          Not connected to <Var>{props.behind.join(", ")}</Var>. Something there may be waiting too.
        </T>
      ) : null}{" "}
      {props.unreadable.length > 0 ? (
        <T>
          Part of the tracer's list could not be read for <Var>{props.unreadable.join(", ")}</Var>.
        </T>
      ) : null}
    </>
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
