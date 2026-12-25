import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  arrangeCaptainFolder,
  captainMemberRank,
  countCaptainStatuses,
  isCaptainThread,
  liftPinnedCaptains,
} from "./captainFolders";

const environmentId = EnvironmentId.make("local");
const thread = (title: string, icon: string | null = null, createdAt = "2026-12-25T08:00:00Z") => ({
  title,
  icon,
  createdAt,
  environmentId,
  projectId: "bakery",
});
const arrange = (threads: ReturnType<typeof thread>[]) =>
  arrangeCaptainFolder(threads, (row) => captainMemberRank(row.icon));

describe("captain folders", () => {
  it("knows a captain by its title", () => {
    const titles = ["TRACER", "tracer - TEAM", "TRACER · General", "Tracers list", "Fix TRACER"];
    expect(titles.filter((title) => isCaptainThread({ title }))).toEqual(titles.slice(0, 3));
  });

  it("lists what needs the user, new results, busy rows, then the rest in their own order", () => {
    const led = arrange([
      thread("read a"),
      thread("working", "working"),
      thread("done", "done"),
      thread("TRACER", "working"),
      thread("read b"),
      thread("input", "input"),
    ]);
    expect(led?.lead.title).toBe("TRACER");
    expect(led?.members.map((row) => row.title)).toEqual([
      "input",
      "done",
      "working",
      "read a",
      "read b",
    ]);
  });

  it("keeps the first tracer in charge when it launches a subtracer, unless another is pinned", () => {
    const main = thread("TRACER", null, "2026-12-24T08:00:00Z");
    const sub = thread("TRACER - SUB", null, "2026-12-25T08:00:00Z");
    const led = arrange([sub, thread("worker"), main]);
    expect(led?.lead.title).toBe("TRACER");
    expect(led?.members.map((row) => row.title)).toEqual(["worker"]);
    expect(led?.others.map((row) => row.title)).toEqual(["TRACER - SUB"]);
    const pinned = { ...sub, pinnedAt: "2026-12-25T09:00:00Z" };
    expect(arrange([main, pinned])?.lead.title).toBe("TRACER - SUB");
  });

  it("leaves a project without a captain alone", () => {
    expect(arrange([thread("worker")])).toBeNull();
  });

  it("lifts a pinned captain only when its project has a folder to list it", () => {
    const pinned = [thread("TRACER"), thread("other"), { ...thread("TRACER"), projectId: "gone" }];
    const result = liftPinnedCaptains(pinned, [
      { memberProjectRefs: [{ environmentId, projectId: "bakery" }] },
    ]);
    expect(result.captains).toEqual([pinned[0]]);
    expect(result.pinned).toEqual([pinned[1], pinned[2]]);
  });

  it("counts official labels and skips threads without one", () => {
    const working = { label: "Working", className: "blue" };
    const done = { label: "Done", className: "green" };
    expect(countCaptainStatuses([done, working, null, working])).toEqual([
      { ...done, count: 1 },
      { ...working, count: 2 },
    ]);
  });
});
