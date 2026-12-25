import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  arrangeCaptainFolder,
  captainMemberRank,
  countCaptainStatuses,
  isCaptainThread,
  liftPinnedCaptains,
  listCaptainRows,
} from "./captainFolders";

const environmentId = EnvironmentId.make("local");
const thread = (title: string, icon: string | null = null, createdAt = "2026-12-25T08:00:00Z") => ({
  title,
  icon,
  createdAt,
  environmentId,
  projectId: "bakery",
});
const arrange = (
  threads: ReturnType<typeof thread>[],
  launchers: Readonly<Record<string, string>> = {},
) =>
  arrangeCaptainFolder(threads, {
    keyOf: (row) => row.title,
    rankOf: (row) => captainMemberRank(row.icon),
    launcherOf: (row) => launchers[row.title],
  });
const tree = (led: ReturnType<typeof arrange>) =>
  led?.branches.map(({ head, workers }) => [head.title, ...workers.map((row) => row.title)]);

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
    expect(tree(led)).toEqual([["input"], ["done"], ["working"], ["read a"], ["read b"]]);
  });

  it("keeps the first tracer in charge when it launches a subtracer, unless another is pinned", () => {
    const main = thread("TRACER", null, "2026-12-24T08:00:00Z");
    const sub = thread("TRACER - SUB", null, "2026-12-25T08:00:00Z");
    const led = arrange([sub, thread("worker"), main], { worker: "TRACER - SUB" });
    expect(led?.lead.title).toBe("TRACER");
    expect(tree(led)).toEqual([["TRACER - SUB", "worker"]]);
    const pinned = { ...sub, pinnedAt: "2026-12-25T09:00:00Z" };
    expect(arrange([main, pinned])?.lead.title).toBe("TRACER - SUB");
  });

  it("nests what a thread launched under it, two levels at most", () => {
    const threads = ["TRACER", "own", "epic", "ticket", "review", "orphan"].map((title) =>
      thread(title),
    );
    const launchers = {
      own: "TRACER",
      epic: "TRACER",
      ticket: "epic",
      review: "ticket",
      orphan: "an earlier tracer",
    };
    expect(tree(arrange(threads, launchers))).toEqual([
      ["own"],
      ["epic", "ticket", "review"],
      ["orphan"],
    ]);
    expect(tree(arrange(threads, { own: "epic", epic: "own" }))?.flat()).toHaveLength(5);
  });

  it("keeps a folded branch's worker in sight when it needs the user or is open", () => {
    const led = arrange(
      [
        thread("TRACER"),
        thread("plain", "done"),
        thread("epic", "working"),
        thread("asks", "input"),
        thread("busy", "working"),
        thread("open", "working"),
      ],
      { asks: "epic", busy: "epic", open: "epic" },
    );
    const rows = (options: { folded?: boolean; opened?: boolean; limit?: number }) => {
      const listed = listCaptainRows(led?.branches ?? [], {
        folded: options.folded ?? false,
        limit: options.limit ?? 6,
        isOpen: () => options.opened ?? false,
        isRoute: (row) => row.title === "open",
        needsUser: (row) => captainMemberRank(row.icon) === 0,
      });
      return {
        rows: listed.rows.map(
          (row) => `${row.depth} ${row.thread.title}${row.last ? " last" : ""}`,
        ),
        more: listed.more.map((row) => row.title),
      };
    };
    // The asking worker brings its whole branch to the top.
    expect(rows({})).toEqual({
      rows: ["1 epic", "2 asks", "2 open last", "1 plain last"],
      more: [],
    });
    expect(rows({ opened: true }).rows).toHaveLength(5);
    expect(rows({ limit: 1 })).toEqual({
      rows: ["1 epic last", "2 asks", "2 open last"],
      more: ["plain"],
    });
    expect(rows({ folded: true }).rows).toEqual(["1 open last"]);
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
