import { ChevronDownIcon } from "~/classicIcons";
import { useGT } from "gt-react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { CaptainCount } from "./captainFolders";
import { TopStatusIcon } from "./TopStatusIcon";

export interface SidebarCaptain {
  /** Leads the whole project, not a branch under its tracer. */
  readonly leads: boolean;
  /** Empty unless the captain is folded: open, its rows show their own statuses. */
  readonly counts: readonly CaptainCount[];
  readonly folded: boolean;
  /** Null when no thread lists under this captain. */
  readonly onToggle: (() => void) | null;
}

/** How many of a folded captain's threads are in each status. */
export function SidebarCaptainCounts(props: { counts: readonly CaptainCount[] }) {
  return (
    <span
      data-testid="sidebar-captain-counts"
      // Starts under the title, past the machine and provider icons.
      className="mt-0.5 flex h-4 min-w-0 gap-2.5 overflow-hidden ps-11 text-xs whitespace-nowrap tabular-nums"
    >
      {props.counts.map((count) => {
        const label = `${count.count} ${count.label}`;
        return (
          <SharedTooltipTrigger
            key={count.label}
            side="top"
            label={label}
            render={
              <span
                role="img"
                aria-label={label}
                className={cn("inline-flex items-center gap-1 font-medium", count.className)}
              />
            }
          >
            <TopStatusIcon icon={count.icon} className="size-3" />
            {count.count}
          </SharedTooltipTrigger>
        );
      })}
    </span>
  );
}

export function SidebarCaptainToggle(props: { folded: boolean; onToggle: () => void }) {
  const gt = useGT();
  return (
    <button
      type="button"
      aria-expanded={!props.folded}
      aria-label={props.folded ? gt`Show threads` : gt`Hide threads`}
      className="-mr-1 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-sidebar-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        props.onToggle();
      }}
    >
      <ChevronDownIcon
        aria-hidden
        className={cn("size-3 transition-transform", props.folded && "-rotate-90")}
      />
    </button>
  );
}

/**
 * The line from a captain to a row under it. It runs down from the middle of the captain's machine
 * icon and ends where the row's surface starts.
 */
export function SidebarCaptainConnector(props: {
  depth: 1 | 2;
  last: boolean;
  outerRail: boolean;
}) {
  return (
    <>
      {props.outerRail ? (
        <span
          aria-hidden
          className="pointer-events-none absolute start-4.5 -top-px bottom-0 w-px bg-sidebar-foreground opacity-20"
        />
      ) : null}
      {/* One opacity group, so the rail and the branch do not add up where they meet. */}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute -top-px bottom-0 w-2.5 text-sidebar-foreground opacity-20",
          props.depth === 1 ? "start-4.5" : "start-10.5",
        )}
      >
        {props.last ? null : <span className="absolute inset-y-0 start-0 w-px bg-current" />}
        <span className="absolute start-0 top-0 h-[calc(--spacing(4.5)+1px)] w-full rounded-es border-s border-b border-current" />
      </span>
    </>
  );
}
