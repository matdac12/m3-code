import type { ScopedThreadRef } from "@t3tools/contracts";
import { ChevronDownIcon } from "~/classicIcons";
import { useGT } from "gt-react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { useQuietThreadProjection } from "../../state/entities";
import type { CaptainCount } from "./captainFolders";
import { firstTextLine } from "./useThreadAsk";

export interface SidebarCaptain {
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
          className="mt-0.5 block h-4 truncate ps-6 text-xs text-secondary-label"
          dir={textDirection(line)}
        >
          {line}
        </span>
      )}
      {props.counts.length > 0 ? (
        <span
          data-testid="sidebar-captain-counts"
          className="mt-0.5 flex ps-6 h-4 min-w-0 gap-2.5 overflow-hidden text-xs font-medium whitespace-nowrap tabular-nums"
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
