import { createFileRoute } from "@tanstack/react-router";

import { IssueDashboardPage } from "../components/issue/IssueDashboardPage";

export const Route = createFileRoute("/_chat/issue-dashboard")({
  component: IssueDashboardPage,
});
