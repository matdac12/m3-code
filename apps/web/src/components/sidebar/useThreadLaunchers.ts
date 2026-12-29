import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  EnvironmentResourceNotFoundError,
  type EnvironmentId,
  type ThreadId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useAtomCommand } from "../../state/use-atom-command";
import { launcherKeys, type Launchers } from "./captainFolders";

const NO_LAUNCHERS: Launchers = {};
const LAUNCHERS_SCHEMA = Schema.Record(Schema.String, Schema.NullOr(Schema.String));
const MAX_REMEMBERED = 1_000;
const isNotFound = Schema.is(EnvironmentResourceNotFoundError);

// One read at a time: a thread's detail is large, and a first visit can ask for many.
const queued = new Set<string>();
let queue: Promise<unknown> = Promise.resolve();

interface LaunchedThread {
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly source?: Pick<EnvironmentThreadShell["source"], "createdBy">;
}

/** A thread the user or a schedule started has no launcher, so it needs no read. */
export const mayHaveLauncher = ({ source }: Pick<LaunchedThread, "source">) =>
  source === undefined || source.createdBy === "agent";

const launchedKey = (thread: LaunchedThread) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/**
 * The key of the thread that launched each of these and each thread above them, or null when none
 * did. Shell rows do not say, so each thread's detail is read once and the answer, which never
 * changes, is remembered.
 */
export function useThreadLaunchers(
  threads: readonly LaunchedThread[],
  connectedEnvironmentIds: readonly EnvironmentId[],
): Launchers {
  const [launchers, setLaunchers] = useLocalStorage(
    "captain:sidebar:launchers",
    NO_LAUNCHERS,
    LAUNCHERS_SCHEMA,
  );
  const readLauncher = useAtomCommand(orchestrationEnvironment.threadLauncher, {
    reportFailure: false,
    reportDefect: false,
  });
  const unlaunched = new Set(threads.filter((thread) => !mayHaveLauncher(thread)).map(launchedKey));
  const unknown = [
    ...new Set(threads.map(launchedKey).flatMap((key) => [key, ...launcherKeys(key, launchers)])),
  ]
    .filter((key) => {
      const ref = parseScopedThreadKey(key);
      return (
        launchers[key] === undefined &&
        !unlaunched.has(key) &&
        ref !== null &&
        connectedEnvironmentIds.includes(ref.environmentId)
      );
    })
    .toSorted()
    .join("\n");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads threads from the server into local storage
  useEffect(() => {
    for (const key of unknown.split("\n")) {
      const ref = parseScopedThreadKey(key);
      if (ref === null || queued.has(key)) continue;
      queued.add(key);
      queue = queue.then(async () => {
        const result = await readLauncher({
          environmentId: ref.environmentId,
          input: { threadId: ref.threadId },
        });
        queued.delete(key);
        // A thread that does not exist never will. Any other failure is tried again when the
        // threads or connections next change.
        if (result._tag !== "Success" && !isNotFound(squashAtomCommandFailure(result))) return;
        const from = result._tag === "Success" ? result.value : null;
        const launcher =
          from === null
            ? null
            : scopedThreadKey(
                scopeThreadRef(from.environmentId ?? ref.environmentId, from.threadId),
              );
        setLaunchers((current) =>
          Object.fromEntries(
            [...Object.entries(current), [key, launcher] as const].slice(-MAX_REMEMBERED),
          ),
        );
      });
    }
  }, [unknown, readLauncher, setLaunchers]);

  return launchers;
}
