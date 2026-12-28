import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  arrangeLaunches,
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
  away: readonly string[] = [],
) =>
  arrangeLaunches(threads, {
    keyOf: (row) => row.title,
    rankOf: (row) => captainMemberRank(row.icon),
    launchers,
    canLead: (launcher) => !away.includes(launcher.title),
  });
/** Each thread at the top, with the branches under it. */
const tree = ({ tops, branchesOf }: ReturnType<typeof arrange>) =>
  tops.map((top) => [
    top.title,
    ...(branchesOf.get(top) ?? []).map(({ head, workers }) =>
      [head, ...workers].map((row) => row.title).join(" > "),
    ),
  ]);
const launchedBy = (launcher: string, ...titles: string[]) =>
  Object.fromEntries(titles.map((title) => [title, launcher]));

describe("captain folders", () => {
  it("knows a captain by its title", () => {
    const titles = ["TRACER", "tracer - TEAM", "TRACER · General", "Tracers list", "Fix TRACER"];
    expect(titles.filter((title) => isCaptainThread({ title }))).toEqual(titles.slice(0, 3));
  });

  it("lists what needs the user, new results, busy rows, then the rest in their own order", () => {
    const threads = [
      thread("read a"),
      thread("working", "working"),
      thread("done", "done"),
      thread("TRACER", "working"),
      thread("read b"),
      thread("input", "input"),
    ];
    const launchers = launchedBy("TRACER", "read a", "working", "done", "read b", "input");
    expect(tree(arrange(threads, launchers))).toEqual([
      ["TRACER", "input", "done", "working", "read a", "read b"],
    ]);
  });

  it("hangs a thread only under the tracer that launched it, in any project", () => {
    const threads = [
      thread("mine"),
      thread("TRACER B"),
      { ...thread("abroad"), projectId: "cafe" },
      thread("TRACER A", null, "2026-12-24T08:00:00Z"),
      thread("near"),
      thread("child of mine"),
    ];
    const launchers = {
      ...launchedBy("TRACER A", "abroad"),
      ...launchedBy("TRACER B", "near"),
      ...launchedBy("mine", "child of mine"),
    };
    expect(tree(arrange(threads, launchers))).toEqual([
      ["TRACER A", "abroad"],
      ["TRACER B", "near"],
      ["mine"],
      ["child of mine"],
    ]);
  });

  it("keeps a tracer launched by another tracer under it, unless it is pinned", () => {
    const main = thread("TRACER", null, "2026-12-24T08:00:00Z");
    const sub = thread("TRACER - SUB", null, "2026-12-25T08:00:00Z");
    const launchers = { "TRACER - SUB": "TRACER", worker: "TRACER - SUB" };
    expect(tree(arrange([sub, thread("worker"), main], launchers))).toEqual([
      ["TRACER", "TRACER - SUB > worker"],
    ]);
    const pinned = { ...sub, pinnedAt: "2026-12-25T09:00:00Z" };
    expect(tree(arrange([main, pinned, thread("worker")], launchers))).toEqual([
      ["TRACER - SUB", "worker"],
      ["TRACER"],
    ]);
  });

  it("nests what a thread launched under it, two levels at most", () => {
    const threads = ["TRACER", "own", "epic", "ticket", "review"].map((title) => thread(title));
    const launchers = { own: "TRACER", epic: "TRACER", ticket: "epic", review: "ticket" };
    expect(tree(arrange(threads, launchers))).toEqual([
      ["TRACER", "own", "epic > ticket > review"],
    ]);
  });

  it("lists every thread once when a launcher is gone, away or unknown", () => {
    const threads = ["TRACER", "epic", "ticket", "orphan"].map((title) => thread(title));
    const launchers = { epic: "TRACER", ticket: "settled", settled: "epic", orphan: "archived" };
    // The nearest listed launcher takes over from a settled one.
    expect(tree(arrange(threads, launchers))).toEqual([["TRACER", "epic > ticket"], ["orphan"]]);
    expect(tree(arrange(threads, launchers, ["epic"]))).toEqual([
      ["TRACER", "epic", "ticket"],
      ["orphan"],
    ]);
    expect(tree(arrange(threads, launchers, ["TRACER"])).flat()).toHaveLength(4);
    const loop = { TRACER: "epic", epic: "TRACER", ticket: "epic" };
    expect(tree(arrange(threads, loop)).flat().toSorted()).toEqual(
      ["TRACER", "epic", "orphan", "ticket"].toSorted(),
    );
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
      { ...launchedBy("TRACER", "plain", "epic"), ...launchedBy("epic", "asks", "busy", "open") },
    );
    const branches = led.branchesOf.get(led.tops[0]!)!;
    const rows = (options: { folded?: boolean; opened?: boolean; limit?: number }) => {
      const listed = listCaptainRows(branches, {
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
