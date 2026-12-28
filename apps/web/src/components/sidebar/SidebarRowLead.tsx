import type { EnvironmentMachineKind } from "@t3tools/contracts";

import { cn } from "~/lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import type { SidebarProviderEntry } from "./SidebarThreadRow";

/**
 * What stands before a row's title: the machine, then the provider. Both slots keep their width
 * when empty, so titles line up. The row's hover card names them.
 */
export function SidebarRowLead(props: {
  machine: EnvironmentMachineKind | null;
  provider:
    | (Pick<SidebarProviderEntry, "driverKind" | "displayName"> & Partial<SidebarProviderEntry>)
    | null;
  showProviderBadge?: boolean;
  dimmed?: boolean;
}) {
  const { machine, provider } = props;
  return (
    <span
      aria-hidden
      data-sidebar-row-lead
      className={cn(
        "-me-0.5 flex shrink-0 items-center gap-1",
        props.dimmed &&
          "opacity-60 grayscale group-focus-within/sidebar-row:opacity-100 group-focus-within/sidebar-row:grayscale-0 group-hover/sidebar-row:opacity-100 group-hover/sidebar-row:grayscale-0",
      )}
    >
      <span className="flex size-4 items-center justify-center">
        {machine === null ? null : (
          <EnvironmentMachineIcon kind={machine} className="size-3.5 text-icon-muted" />
        )}
      </span>
      <span className="flex size-4 items-center justify-center">
        {provider === null ? null : (
          <ProviderInstanceIcon
            driverKind={provider.driverKind}
            displayName={provider.displayName}
            accentColor={provider.accentColor}
            acpRegistryAgentId={provider.acpRegistryAgentId}
            acpRegistryIconUrl={provider.acpRegistryIconUrl}
            showBadge={props.showProviderBadge === true}
            size="compact"
            iconClassName="opacity-80"
          />
        )}
      </span>
    </span>
  );
}
