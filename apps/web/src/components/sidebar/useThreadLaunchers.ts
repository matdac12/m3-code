import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useAtomCommand } from "../../state/use-atom-command";

type Launchers = Readonly<Record<string, string | null>>;

const NO_LAUNCHERS: Launchers = {};
const LAUNCHERS_SCHEMA = Schema.Record(Schema.String, Schema.NullOr(Schema.String));
const MAX_REMEMBERED = 1_000;

// One read at a time: a thread's detail is large, and a first visit can ask for many.
const queued = new Set<string>();
let queue: Promise<unknown> = Promise.resolve();

/**
 * The key of the thread that launched each of these, or null when none did. Shell rows do not say,
 * so each thread's detail is read once and the answer, which never changes, is remembered.
 */
export function useThreadLaunchers(
  threads: ReadonlyArray<{ readonly environmentId: EnvironmentId; readonly id: ThreadId }>,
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
  const unknown = threads
    .filter((thread) => connectedEnvironmentIds.includes(thread.environmentId))
    .map((thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)))
    .filter((key) => launchers[key] === undefined)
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
        // A failed read is tried again when the threads or connections next change.
        if (result._tag !== "Success") return;
        const from = result.value;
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
