import type { ScopedThreadRef } from "@t3tools/contracts";
import { ChevronDownIcon } from "~/classicIcons";
import { useGT } from "gt-react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { useQuietThreadProjection } from "../../state/entities";
import type { CaptainCount } from "./captainFolders";
import { firstTextLine } from "./useThreadAsk";

export interface SidebarCaptain {
  /** Leads the whole project, not a branch under its tracer. */
  readonly leads: boolean;
  /** Empty unless the captain is folded: open, its rows show their own statuses. */
  readonly counts: readonly CaptainCount[];
  readonly folded: boolean;
  /** Null when no thread lists under this captain. */
  readonly onToggle: (() => void) | null;
}

/**
 * The captain's latest finished message and its threads' statuses. Shell rows carry no message
 * bodies, so this reads the captain's own detail, and only while the row is on screen.
 */
export function SidebarCaptainDetail(props: {
  threadRef: ScopedThreadRef;
  live: boolean;
  counts: readonly CaptainCount[];
}) {
  const projection = useQuietThreadProjection(props.live ? props.threadRef : null)?.projection;
  const reply = projection?.messages.findLast(
    (message) =>
      message.role === "assistant" && !message.streaming && firstTextLine(message.text) !== null,
  );
  const line = firstTextLine(reply?.text);
  return (
    <>
      {line === null ? null : (
        <span
          data-testid="sidebar-captain-line"
          className="mt-0.5 block h-4 truncate text-xs text-secondary-label"
          dir={textDirection(line)}
        >
          {line}
        </span>
      )}
      {props.counts.length > 0 ? (
        <span
          data-testid="sidebar-captain-counts"
          className="mt-0.5 flex h-4 min-w-0 gap-2.5 overflow-hidden text-xs font-medium whitespace-nowrap tabular-nums"
        >
          {props.counts.map((count) => (
            <span key={count.label} className={count.className}>
              {count.count} {count.label}
            </span>
          ))}
        </span>
      ) : null}
    </>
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

/** The line from a captain to a row under it. It ends where the row's surface starts. */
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
          className="pointer-events-none absolute start-4 -top-px bottom-0 w-px bg-sidebar-foreground opacity-20"
        />
      ) : null}
      {/* One opacity group, so the rail and the branch do not add up where they meet. */}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute -top-px bottom-0 w-3 text-sidebar-foreground opacity-20",
          props.depth === 1 ? "start-4" : "start-10",
        )}
      >
        {props.last ? null : <span className="absolute inset-y-0 start-0 w-px bg-current" />}
        <span className="absolute start-0 top-0 h-[calc(--spacing(4.5)+1px)] w-full rounded-es border-s border-b border-current" />
      </span>
    </>
  );
}
