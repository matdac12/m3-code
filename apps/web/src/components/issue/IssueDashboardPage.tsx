import { Navigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";

import { ExternalLinkIcon } from "~/classicIcons";
import { isElectron } from "~/env";
import { useIssueDashboard } from "~/hooks/useIssueDashboard";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { readIssueListPreferences } from "./issueListPreferences";

export function IssueDashboardPage() {
  const gt = useGT();
  const { url } = useIssueDashboard();
  if (url === null) return <Navigate to="/issues" search={readIssueListPreferences()} replace />;
  return (
    <SidebarInset
      {...workspaceAreaProps("issue-dashboard", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt`Issues breadcrumb`} className="flex-1">
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T context="page title, list of issues">Issues</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Open in system browser`}
                render={<a href={url} target="_blank" rel="noreferrer" />}
              />
            }
            label={gt`Open in system browser`}
            side="bottom"
          >
            <ExternalLinkIcon />
          </SharedTooltipTrigger>
        </WorkspacePageHeader>
        <iframe
          key={url}
          src={url}
          title={gt`Issue dashboard`}
          className="block min-h-0 w-full flex-1 border-0"
          referrerPolicy="no-referrer"
          // Without allow-top-navigation the page cannot replace the app.
          // oxlint-disable-next-line react/iframe-missing-sandbox -- the user's own page on another origin needs its storage and session to work
          sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox"
          allow="clipboard-write"
        />
      </div>
    </SidebarInset>
  );
}
