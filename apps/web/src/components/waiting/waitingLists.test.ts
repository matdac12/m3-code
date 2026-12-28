import { describe, expect, it } from "vite-plus/test";

import { answerCommandId, answerMessage, parseWaitingList } from "./waitingLists";

const askedAt = "2026-12-26T09:00:00Z";
const item = (extra: Record<string, unknown> = {}) => ({
  id: "lock",
  kind: "decide",
  title: "Publish the AI server with the lock?",
  askedAt,
  ...extra,
});
const file = (items: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ version: 1, updatedAt: "2026-12-26T10:00:00Z", items, ...extra });
const only = (extra: Record<string, unknown>) => parseWaitingList(file([item(extra)])).items[0];

describe("a tracer's waiting list", () => {
  it("reads the items a tracer wrote", () => {
    const full = {
      detail: "It is ready.",
      recommendation: "Yes",
      issue: "APP-190",
      url: "https://example.com/pr/1",
    };
    const items = [item(full), item({ id: "b", kind: "do" })];
    expect(parseWaitingList(`\uFEFF${file(items, { tracer: "thread-1" })}`)).toEqual({
      broken: false,
      tracer: "thread-1",
      items: [
        { ...item(full), asked: askedAt },
        {
          ...item({ id: "b", kind: "do" }),
          detail: null,
          recommendation: null,
          issue: null,
          url: null,
          asked: askedAt,
        },
      ],
    });
  });

  it.each([
    ["empty", ""],
    ["cut short", file([item()]).slice(0, -9)],
    ["not a list", "[]"],
    ["another version", file([item()], { version: 2 })],
    ["items of another shape", file({ lock: item() })],
  ])("reports a file it cannot read: %s", (_name, text) => {
    expect(parseWaitingList(text)).toEqual({ items: [], tracer: null, broken: true });
  });

  it("keeps the good items of a partly broken file", () => {
    const list = parseWaitingList(
      file([
        null,
        item({ kind: "delete" }),
        item({ title: "  " }),
        item(),
        item({ title: "Twin" }),
      ]),
    );
    expect(list.broken).toBe(true);
    expect(list.items.map(({ title }) => title)).toEqual([item().title]);
    const many = parseWaitingList(
      file(Array.from({ length: 5_000 }, (_, id) => item({ id: `${id}` }))),
    );
    expect(many.broken).toBe(true);
    expect(many.items).toHaveLength(100);
  });

  it("only links to web pages and cuts endless text", () => {
    for (const url of ["javascript:alert(1)", "file:///etc/passwd", "https://a:b@c.com", "x", 4]) {
      expect(only({ url })?.url).toBeNull();
    }
    expect(only({ title: `a\n\n${"b".repeat(5_000)}` })?.title).toMatch(/^a b{297}…$/);
  });

  it("dates an item without a valid time by the file, but does not tie its answer to that", () => {
    expect(only({ askedAt: "soon" })).toMatchObject({
      askedAt: "2026-12-26T10:00:00Z",
      asked: "",
    });
  });

  it("lets the server drop only the same answer to the same question", () => {
    const id = (key = "lock", asked = askedAt, thread = "tracer", answer = "yes") =>
      answerCommandId({ key, item: { asked } }, thread, answer);
    expect(id()).toBe(id());
    const others = [id("door"), id("lock", askedAt, "next"), id("lock", askedAt, "tracer", "no")];
    expect(new Set([id(), ...others]).size).toBe(4);
    expect(id("lock", "")).toBeUndefined();
  });

  it("names the item in the answer, and never sends a command", () => {
    const named = { issue: "APP-190", title: item().title };
    expect(answerMessage(named, "yes")).toBe("APP-190, Publish the AI server with the lock?: yes");
    expect(answerMessage({ issue: null, title: "/clear" }, "done")).toBe('"/clear": done');
  });
});
