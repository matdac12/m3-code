import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { request } from "@t3tools/client-runtime/rpc";
import { latestProviderTurnTokenUsage } from "@t3tools/client-runtime/state/context-window";
import {
  createEnvironmentQueryAtomFamily,
  selectEnvironmentQueryData,
} from "@t3tools/client-runtime/state/runtime";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { connectionAtomRuntime } from "../../connection/runtime";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { environmentThreadShells } from "../../state/threads";
import { contextReadSignal } from "./captainContextReads";

interface ThreadInput {
  readonly threadId: ThreadId;
}

/**
 * The thread list does not carry the context size, and the thread's detail is over a megabyte for a
 * long tracer. Its turns alone hold it at about a kilobyte each.
 */
const contextTokens = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "web-captain-context-tokens",
  staleTimeMs: Number.POSITIVE_INFINITY,
  refreshTrigger: (target: {
    readonly environmentId: ScopedThreadRef["environmentId"];
    readonly input: ThreadInput;
  }) =>
    contextReadSignal(
      environmentThreadShells.threadShellAtom(
        scopeThreadRef(target.environmentId, target.input.threadId),
      ),
    ),
  execute: ({ threadId }: ThreadInput) =>
    request(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, {
      threadId,
      fields: ["providerTurns"],
    }).pipe(
      Effect.map(({ thread, providerTurns }) =>
        // The provider thread's own total can lag far behind what its newest turn reported.
        thread.activeProviderThreadId === null
          ? null
          : (latestProviderTurnTokenUsage(providerTurns, null, {
              id: thread.activeProviderThreadId,
              contextUsage: null,
            })?.usedTokens ?? null),
      ),
    ),
});

/** How full a tracer's context is, so the user can tell when to start a new one. */
export function SidebarCaptainContext({ threadRef }: { threadRef: ScopedThreadRef }) {
  const locale = useFormattingLocale();
  const tokens = useAtomValue(
    contextTokens({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    }),
    selectEnvironmentQueryData,
  );
  if (!tokens) return null;
  return (
    <span
      data-testid="sidebar-captain-context"
      className="-ms-1 shrink-0 text-xs text-secondary-label tabular-nums"
    >
      {formatContextWindowTokens(tokens, locale)}
    </span>
  );
}
