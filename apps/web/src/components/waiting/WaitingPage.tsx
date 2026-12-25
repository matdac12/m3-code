import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";
import { useState, type ReactNode } from "react";

import { InboxIcon } from "~/classicIcons";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { PageEmptyState } from "../PageEmptyState";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { WaitingCard } from "./WaitingCard";
import { type WaitingKind, type WaitingThread, waitingThreadsAtom } from "./waitingThreads";

export function WaitingPage() {
  const gt = useGT();
  const waiting = useAtomValue(waitingThreadsAtom);
  // A tracer can start working again while the user types to it. Its card stays until they finish.
  const [writing, setWriting] = useState<WaitingThread | null>(null);
  const threads =
    writing === null || waiting.some((item) => item.key === writing.key)
      ? waiting
      : [...waiting, writing];
  const section = (kind: WaitingKind, title: ReactNode) => {
    const items = threads.filter((item) => item.kind === kind);
    return items.length === 0 ? null : (
      <section className="flex flex-col gap-2">
        <h2 className="text-sm text-muted-foreground">{title}</h2>
        {items.map((item) => (
          <WaitingCard
            key={item.key}
            item={item}
            onWriting={(isWriting) =>
              setWriting((current) =>
                isWriting ? item : current?.key === item.key ? null : current,
              )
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
        <div className="min-h-0 flex-1 overflow-y-auto">
          {threads.length === 0 ? (
            <div className="flex min-h-full items-center px-5 py-12">
              <PageEmptyState
                icon={<InboxIcon />}
                title={<T>Nothing is waiting on you</T>}
                description={
                  <T>Questions, approvals, failures and new tracer replies show up here.</T>
                }
              />
            </div>
          ) : (
            <WorkspacePageContainer>
              {section("blocked", <T>Blocked until you answer</T>)}
              {section("reply", <T>Your tracers replied</T>)}
              {section("failed", <T>Failed</T>)}
            </WorkspacePageContainer>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
