import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";

/** The turns of a long thread weigh hundreds of kilobytes, so a working thread waits between reads. */
const READ_GAP_MS = 60_000;

type Shell = Pick<EnvironmentThreadShell, "latestRun"> & {
  readonly source: Pick<EnvironmentThreadShell["source"], "itemCount">;
};

interface Read {
  readonly runEnd: string | null;
  readonly itemCount: number;
  readonly at: number;
}

/**
 * Changes when the context size is worth reading again: at once when a run ends, and at most once
 * a minute while a run adds items. The thread list does not say that a thread compacted, but a
 * compaction is an item. An idle thread sets no timer.
 */
export const contextReadSignal = (shell: Atom.Atom<Shell | null>) => {
  const latestRead = Atom.make((get): Read => {
    const thread = get(shell);
    const read = Option.getOrNull(get.self<Read>());
    // A run that starts has no end yet; keeping the one before makes it read nothing.
    const runEnd = thread?.latestRun?.completedAt ?? read?.runEnd ?? null;
    const itemCount = thread?.source.itemCount ?? read?.itemCount ?? 0;
    const now = Date.now();
    if (read === null || read.runEnd !== runEnd) return { runEnd, itemCount, at: now };
    if (read.itemCount === itemCount) return read;
    const wait = read.at + READ_GAP_MS - now;
    if (wait <= 0) return { runEnd, itemCount, at: now };
    const timer = setTimeout(() => get.refreshSelf(), wait);
    get.addFinalizer(() => clearTimeout(timer));
    return read;
  });
  // Without the time, so a row that mounts again reads only if the thread moved on.
  return Atom.make((get) => {
    const { runEnd, itemCount } = get(latestRead);
    return `${runEnd} ${itemCount}`;
  });
};
