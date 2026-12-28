import { T, useGT } from "gt-react";

import { CloudIcon } from "~/classicIcons";
import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { CloudWorker, CloudWorkerStatus } from "./cloudWorkers";
import { SidebarCaptainConnector } from "./SidebarCaptainDetail";
import { TopStatusIcon } from "./SidebarThreadRow";

export function cloudWorkerStatus(gt: ReturnType<typeof useGT>, status: CloudWorkerStatus) {
  switch (status) {
    case "running":
      return {
        label: gt({ context: "cloud worker status" })`Running`,
        icon: "working" as const,
        className: "text-info-foreground",
      };
    case "blocked":
      return {
        label: gt({ context: "cloud worker status: it cannot go on" })`Blocked`,
        icon: "failed" as const,
        className: "text-warning-foreground",
      };
    case "done":
      return {
        label: gt({ context: "cloud worker status" })`Done`,
        icon: "done" as const,
        className: "text-success-foreground",
      };
  }
}

/** Workers that run on claude.ai. They are not threads here, so a row only opens its session. */
export function SidebarCloudWorkers(props: {
  workers: readonly CloudWorker[];
  /** Hangs off the captain above, instead of standing in the project. */
  connected: boolean;
  navigationParent: string;
}) {
  return (
    <li data-testid="sidebar-cloud-workers" className="relative list-none ps-7">
      {props.connected ? <SidebarCaptainConnector depth={1} last outerRail={false} /> : null}
      <div className="flex h-9 items-center gap-1.5 px-2 text-xs font-medium text-sidebar-muted-foreground">
        <CloudIcon aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">
          <T>Cloud workers</T>
        </span>
      </div>
      <ul className="flex flex-col gap-px">
        {props.workers.map((worker, index) => (
          <CloudWorkerRow
            // Two projects can use the same worker id under one captain.
            // oxlint-disable-next-line react/no-array-index-key -- rows hold no state
            key={`${index}:${worker.id}`}
            worker={worker}
            rowId={`${props.navigationParent}:cloud:${index}`}
            navigationParent={props.navigationParent}
          />
        ))}
      </ul>
    </li>
  );
}

function CloudWorkerRow(props: { worker: CloudWorker; rowId: string; navigationParent: string }) {
  const { title, summary, url } = props.worker;
  const status = cloudWorkerStatus(useGT(), props.worker.status);
  const className = "flex w-full flex-col rounded-md py-1.5 ps-2 pe-2.5 text-sidebar-foreground";
  return (
    <li className="list-none">
      <SharedTooltipTrigger
        side="right"
        label={
          <span className="flex max-w-72 flex-col gap-1 wrap-anywhere">
            <span className="font-medium">{title}</span>
            {summary ? <span>{summary}</span> : null}
          </span>
        }
        render={
          url === null ? (
            <div className={className} />
          ) : (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              data-sidebar-row={props.rowId}
              data-sidebar-parent={props.navigationParent}
              className={cn(
                className,
                "outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              )}
            />
          )
        }
      >
        <span className="flex w-full min-w-0 items-center gap-2.5">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 text-xs font-medium",
              status.className,
            )}
          >
            <TopStatusIcon icon={status.icon} className="size-3" />
            {status.label}
          </span>
        </span>
        {summary ? (
          <span className="line-clamp-2 text-xs wrap-anywhere text-secondary-label">{summary}</span>
        ) : null}
      </SharedTooltipTrigger>
    </li>
  );
}
