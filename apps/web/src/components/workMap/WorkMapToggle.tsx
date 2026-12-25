import type { ScopedThreadRef } from "@t3tools/contracts";
import { T } from "gt-react";

import { MapIcon } from "~/classicIcons";
import { selectActiveRightPanel, useRightPanelStore } from "~/rightPanelStore";
import { Button } from "../ui/button";

/** Shows and hides a tracer's work map from its header. */
export function WorkMapToggle({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const shown = useRightPanelStore(
    (state) => selectActiveRightPanel(state.byThreadKey, threadRef) === "work-map",
  );
  return (
    <Button
      size="xs"
      variant="ghost-muted"
      aria-pressed={shown}
      data-pressed={shown ? "" : undefined}
      onClick={() => {
        const panel = useRightPanelStore.getState();
        if (shown) panel.close(threadRef);
        else panel.open(threadRef, "work-map");
      }}
    >
      <MapIcon />
      <T>Work map</T>
    </Button>
  );
}
