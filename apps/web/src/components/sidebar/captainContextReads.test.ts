import { Atom, AtomRegistry } from "effect/reactivity";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { contextReadSignal } from "./captainContextReads";

type Shell = Atom.Type<Parameters<typeof contextReadSignal>[0]>;

afterEach(() => void vi.useRealTimers());

function watch() {
  vi.useFakeTimers({ now: 0 });
  const shellAt = (itemCount: number, completedAt: string | null) =>
    ({ latestRun: { completedAt }, source: { itemCount } }) as Shell;
  const registry = AtomRegistry.make({ scheduleTask: (run) => (run(), () => {}) });
  const shell = Atom.make<Shell>(shellAt(1, null));
  let reads = 0;
  const stop = registry.subscribe(contextReadSignal(shell), () => void reads++, {
    immediate: true,
  });
  return {
    set: (itemCount: number, completedAt: string | null = null) =>
      registry.set(shell, shellAt(itemCount, completedAt)),
    reads: () => reads,
    stop,
  };
}

it("reads the size again after a compaction inside a run, at most once a minute", () => {
  const thread = watch();
  expect(thread.reads()).toBe(1);
  for (let items = 2; items < 20; items++) thread.set(items);
  expect(thread.reads()).toBe(1);
  vi.advanceTimersByTime(60_000);
  expect(thread.reads()).toBe(2);
  // Nothing new arrived, so nothing is read however long the thread sits.
  vi.advanceTimersByTime(3_600_000);
  expect(thread.reads()).toBe(2);
  thread.set(20);
  expect(thread.reads()).toBe(3);
  thread.stop();
});

it("reads at once when a run ends, and not again when the next one starts", () => {
  const thread = watch();
  thread.set(2);
  thread.set(3, "2026-12-26T09:00:00Z");
  expect(thread.reads()).toBe(2);
  vi.advanceTimersByTime(60_000);
  thread.set(3);
  expect(thread.reads()).toBe(2);
  thread.stop();
  thread.set(4);
  vi.advanceTimersByTime(60_000);
  expect(thread.reads()).toBe(2);
});
