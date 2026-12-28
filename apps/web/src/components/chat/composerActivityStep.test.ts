import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import { RunId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { mSource } from "gt-react";
import { describe, expect, it } from "vite-plus/test";

import { runningStep } from "./composerActivityStep";

const run = RunId.make("run-1");
const at = DateTime.makeUnsafe("2026-01-01T00:00:00.000Z");

const row = (ordinal: number, item: Record<string, unknown>) =>
  ({
    item: {
      id: `item-${ordinal}`,
      runId: run,
      ordinal,
      status: "running",
      title: null,
      startedAt: at,
      completedAt: null,
      updatedAt: at,
      ...item,
    },
  }) as unknown as ThreadStructureVisibleTurnItem;
const command = (ordinal: number, fields: Record<string, unknown> = {}) =>
  row(ordinal, { type: "command_execution", input: "vp test run", ...fields });
const pick = (...items: ThreadStructureVisibleTurnItem[]) =>
  runningStep(items, run, undefined, mSource);

describe("runningStep", () => {
  it("names a command by its description, else by its program", () => {
    expect(pick(command(1, { description: "Run the web tests" }))).toMatchObject({
      label: "Running: Run the web tests",
      command: "vp test run",
    });
    expect(pick(command(1))?.label).toBe("Running vp");
  });

  it("takes the newest running step of this run", () => {
    const items = [
      command(1),
      row(2, { type: "reasoning" }),
      command(3, { status: "completed" }),
      row(4, { type: "todo_list", steps: [] }),
      command(5, { runId: RunId.make("run-2") }),
    ];
    expect(pick(...items)).toMatchObject({ id: "item-2", label: "Thinking" });
    expect(pick(command(1, { status: "completed" }))).toBeNull();
  });
});
