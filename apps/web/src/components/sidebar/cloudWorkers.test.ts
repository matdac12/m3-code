import { describe, expect, it } from "vite-plus/test";

import { parseCloudWorkers } from "./cloudWorkers";

const url = "https://claude.ai/code/session_1";
const worker = (extra: Record<string, unknown> = {}) => ({
  id: "login",
  title: "Fix the login timeout",
  status: "running",
  ...extra,
});
const file = (workers: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ version: 1, tracer: "thread-1", workers, ...extra });

describe("a tracer's cloud workers", () => {
  it("reads the workers a tracer wrote, blocked first and done last", () => {
    const workers = [
      worker({ id: "a", status: "done", summary: "Merged.", url }),
      worker(),
      worker({ id: "b", status: "blocked" }),
    ];
    expect(parseCloudWorkers(`\uFEFF${file(workers)}`)).toEqual({
      tracer: "thread-1",
      workers: [
        { ...worker({ id: "b", status: "blocked" }), summary: null, url: null },
        { ...worker(), summary: null, url: null },
        workers[0],
      ],
    });
  });

  it.each([
    ["empty", ""],
    ["cut short", file([worker()]).slice(0, -9)],
    ["another version", file([worker()], { version: 2 })],
    ["workers of another shape", file({ login: worker() })],
  ])("shows nothing for a file it cannot read: %s", (_name, text) => {
    expect(parseCloudWorkers(text)).toEqual({ tracer: null, workers: [] });
  });

  it("keeps the good rows next to bad ones", () => {
    const rows = [
      null,
      worker({ id: 4 }),
      worker({ status: "lost" }),
      worker({ title: "  " }),
      worker({ summary: 7 }),
      worker({ title: "Twin" }),
    ];
    expect(parseCloudWorkers(file(rows)).workers).toEqual([
      { ...worker(), summary: null, url: null },
    ]);
  });

  it("links only to claude.ai", () => {
    const linkOf = (link: unknown) => parseCloudWorkers(file([worker({ url: link })])).workers[0];
    expect(linkOf(url)?.url).toBe(url);
    for (const other of [
      "http://claude.ai/code",
      "https://claude.ai.example.com/code",
      "https://example.com/https://claude.ai/",
      "https://claude.ai@example.com/",
      "https://a:b@claude.ai/",
      "https://claude.ai:8443/",
      "javascript:alert(1)//https://claude.ai/",
      "blob:https://claude.ai/0b1c2d3e",
      "claude.ai/code",
      4,
    ]) {
      expect(linkOf(other)).toMatchObject({ id: "login", url: null });
    }
  });
});
