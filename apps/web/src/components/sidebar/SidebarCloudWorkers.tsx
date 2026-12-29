import { ProviderDriverKind } from "@t3tools/contracts";
import { T, useGT } from "gt-react";

import { EyeOffIcon } from "~/classicIcons";
import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { CloudWorker, CloudWorkerStatus } from "./cloudWorkers";
import { hideCloudWorker } from "./hiddenCloudWorkers";
import { SidebarCaptainConnector } from "./SidebarCaptainDetail";
import { SidebarRowLead } from "./SidebarRowLead";
import { TopStatusIcon } from "./TopStatusIcon";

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
        icon: "blocked" as const,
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

/** Workers that run on claude.ai. They are not threads here, so a row only opens its session or hides. */
export function SidebarCloudWorkers(props: {
  workers: readonly CloudWorker[];
  /** Hangs off the captain above, instead of standing in the project. */
  connected: boolean;
  navigationParent: string;
}) {
  // Rows are named for their worker, not their place, so focus stays with it when the list reorders.
  // Two projects can use the same worker id under one captain; the session link tells them apart.
  const seen = new Map<string, number>();
  const rows = props.workers.map((worker) => {
    const name = `${worker.id}:${worker.url ?? worker.title}`;
    const repeat = seen.get(name) ?? 0;
    seen.set(name, repeat + 1);
    return { worker, key: `${name}:${repeat}` };
  });
  return (
    <li
      data-testid="sidebar-cloud-workers"
      className={cn("relative list-none", props.connected && "ps-7")}
    >
      {props.connected ? <SidebarCaptainConnector depth={1} last outerRail={false} /> : null}
      <div
        className={cn(
          "flex h-9 items-center pe-2 text-xs font-medium text-sidebar-muted-foreground",
          props.connected ? "ps-2" : "ps-3",
        )}
      >
        <span className="truncate">
          <T>Cloud workers</T>
        </span>
      </div>
      <ul className="flex flex-col gap-px">
        {rows.map(({ worker, key }) => (
          <CloudWorkerRow
            key={key}
            worker={worker}
            connected={props.connected}
            rowId={`${props.navigationParent}:cloud:${key}`}
            navigationParent={props.navigationParent}
          />
        ))}
      </ul>
    </li>
  );
}

const CLAUDE = { driverKind: ProviderDriverKind.make("claudeAgent"), displayName: "Claude" };

function CloudWorkerRow(props: {
  worker: CloudWorker;
  connected: boolean;
  rowId: string;
  navigationParent: string;
}) {
  const { title, summary, url } = props.worker;
  const gt = useGT();
  const status = cloudWorkerStatus(gt, props.worker.status);
  const className = cn(
    "flex w-full flex-col rounded-md py-1.5 pe-2.5 text-sidebar-foreground",
    props.connected ? "ps-1.5" : "ps-2.5",
  );
  return (
    <li className="group/cloud-row relative list-none">
      <SharedTooltipTrigger
        side="right"
        label={
          <span className="flex max-w-72 flex-col gap-1 wrap-anywhere">
            <span className="font-medium">{title}</span>
            <span>{status.label}</span>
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
                "outline-none group-any-hover/cloud-row:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              )}
            />
          )
        }
      >
        <span className="flex w-full min-w-0 items-center gap-2.5">
          <SidebarRowLead machine="cloud" provider={CLAUDE} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
          <span className="inline-flex shrink-0 items-center transition-opacity group-any-hover/cloud-row:opacity-0 group-has-[button:focus-visible]/cloud-row:opacity-0">
            <TopStatusIcon icon={status.icon} className={cn("size-3.5", status.className)} />
            <span className="sr-only">{status.label}</span>
          </span>
        </span>
        {summary ? (
          <span className="ms-11 line-clamp-2 text-xs wrap-anywhere text-secondary-label">
            {summary}
          </span>
        ) : null}
      </SharedTooltipTrigger>
      <SharedTooltipTrigger
        side="right"
        label={<T>Hide from sidebar</T>}
        render={
          <button
            type="button"
            aria-label={gt`Hide ${{ title }} from sidebar`}
            onClick={() => void hideCloudWorker(props.worker)}
            className="pointer-events-none absolute end-0.75 top-0.5 flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none transition-opacity hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring group-any-hover/cloud-row:pointer-events-auto group-any-hover/cloud-row:opacity-100"
          />
        }
      >
        <EyeOffIcon className="size-3.5" />
      </SharedTooltipTrigger>
    </li>
  );
}
