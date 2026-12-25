import { useAtomValue } from "@effect/atom-react";

import { useConnectedEnvironmentIds } from "../../state/environments";
import { useThreadLaunchers } from "../sidebar/useThreadLaunchers";
import { openTracersAtom, waitingThreadsAtom, withoutSubtracerReports } from "./waitingThreads";

/** What waits on the user, without the reports a sub-tracer writes for its own tracer. */
export function useWaitingThreads() {
  const waiting = useAtomValue(waitingThreadsAtom);
  const openTracers = useAtomValue(openTracersAtom);
  const launchers = useThreadLaunchers(
    waiting.flatMap(({ kind, ref }) =>
      kind === "reply" ? [{ environmentId: ref.environmentId, id: ref.threadId }] : [],
    ),
    useConnectedEnvironmentIds(),
  );
  return withoutSubtracerReports(waiting, launchers, openTracers);
}
