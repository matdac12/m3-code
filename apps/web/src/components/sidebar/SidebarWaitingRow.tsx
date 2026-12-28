import { useLocation, useNavigate } from "@tanstack/react-router";
import { T } from "gt-react";

import { InboxIcon } from "~/classicIcons";
import { cn } from "~/lib/utils";
import { Badge } from "../ui/badge";
import { useSidebarMobile } from "../ui/sidebar";
import { useWaitingThreads } from "../waiting/useWaitingThreads";
import { useWaitingItems } from "../waiting/waitingItems";
import { sidebarRowActive, sidebarRowBase, sidebarRowIdle } from "./SidebarThreadRow";

/** Stays in place with nothing waiting, so the list below it never moves. */
export function SidebarWaitingRow() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isActive = useLocation({ select: (location) => location.pathname === "/waiting" });
  const count = useWaitingThreads().length + useWaitingItems("sidebar").open;
  return (
    <button
      type="button"
      aria-current={isActive ? "page" : undefined}
      className={cn(
        sidebarRowBase,
        "mb-2 flex h-9 shrink-0 items-center gap-2.5 px-2.5 text-sm",
        isActive ? sidebarRowActive : sidebarRowIdle,
        count === 0 && !isActive && "text-sidebar-muted-foreground",
      )}
      onClick={() => {
        if (isMobile) setOpenMobile(false);
        void navigate({ to: "/waiting" });
      }}
    >
      <InboxIcon aria-hidden className="size-4 shrink-0" />
      <span className={cn("min-w-0 flex-1 truncate", count > 0 && "font-medium")}>
        <T>Waiting on you</T>
      </span>
      {count > 0 ? <Badge>{count}</Badge> : null}
    </button>
  );
}
