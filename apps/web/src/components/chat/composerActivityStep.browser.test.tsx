import { RunId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { act, fakeTimers, render } from "../../../test/render";
import { type ActivityStep, useSettledStep } from "./composerActivityStep";

const runId = RunId.make("run-1");
const step = (ordinal: number): ActivityStep => ({
  id: `step-${ordinal}`,
  runId,
  ordinal,
  label: `Step ${ordinal}`,
  command: null,
  mark: "work",
});

function Probe({ running }: { running: ActivityStep | null }) {
  return <p>{useSettledStep(running, runId)?.label ?? "Working"}</p>;
}

it("holds a step long enough to read and across a gap", async () => {
  using _timers = fakeTimers();
  await using screen = await render(<Probe running={null} />, { router: false });
  const text = () => screen.container.textContent;
  const run = (running: ActivityStep | null) => screen.rerender(<Probe running={running} />);
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  await wait(1_000);
  await run(step(1));
  await wait(0);
  expect(text()).toBe("Step 1");

  // A quick step in between is skipped for whatever runs once the first was readable.
  await run(step(2));
  await wait(400);
  await run(step(3));
  await wait(299);
  expect(text()).toBe("Step 1");
  await wait(1);
  expect(text()).toBe("Step 3");

  await run(null);
  await wait(4_000);
  expect(text()).toBe("Step 3");
  await run(step(4));
  await wait(0);
  expect(text()).toBe("Step 4");

  // An older command still running in the background does not take over between steps.
  await run(step(1));
  await wait(4_000);
  expect(text()).toBe("Step 4");
  await wait(1_000);
  expect(text()).toBe("Step 1");

  await run(null);
  await wait(5_000);
  expect(text()).toBe("Working");
});
