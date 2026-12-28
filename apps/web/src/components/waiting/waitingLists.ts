import { sha256 } from "@noble/hashes/sha2";
import { truncateEnd } from "@t3tools/client-runtime/thread-pull-requests";
import { CommandId } from "@t3tools/contracts";
import { parseUrl } from "@t3tools/shared/url";
import * as Hex from "effect/encoding/Hex";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** `decide` takes yes, no or text; `try` takes works or what is wrong; `do` takes done. */
const WaitingItemKind = Schema.Literals(["decide", "try", "do"]);
export type WaitingItemKind = typeof WaitingItemKind.Type;

export interface WaitingItem {
  readonly id: string;
  readonly kind: WaitingItemKind;
  readonly title: string;
  readonly detail: string | null;
  readonly recommendation: string | null;
  readonly issue: string | null;
  readonly url: string | null;
  /** When it was asked, or when the file was written. */
  readonly askedAt: string | null;
  /** The item's own time, empty when it has none. A new one means it is asked again. */
  readonly asked: string;
}

export interface WaitingList {
  readonly items: readonly WaitingItem[];
  /** The id of the thread that keeps the list and takes the answers, when it says so. */
  readonly tracer: string | null;
  /** Something in the file could not be read. */
  readonly broken: boolean;
}

export const BROKEN_WAITING_LIST: WaitingList = { items: [], tracer: null, broken: true };
export const WAITING_LIST_MAX_BYTES = 256 * 1024;
const MAX_ITEMS = 100;

/** The server resolves `~`, so this reaches the home folder of whichever machine it runs on. */
export const waitingListPath = (projectId: string) =>
  `~/.t3/waiting/${encodeURIComponent(projectId)}.json`;

const decodeFile = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      version: Schema.Literal(1),
      updatedAt: Schema.optional(Schema.Unknown),
      tracer: Schema.optional(Schema.Unknown),
      items: Schema.Array(Schema.Unknown),
    }),
  ),
);
const decodeItem = Schema.decodeUnknownOption(
  Schema.Struct({
    id: Schema.String,
    kind: WaitingItemKind,
    title: Schema.String,
    detail: Schema.optional(Schema.Unknown),
    recommendation: Schema.optional(Schema.Unknown),
    issue: Schema.optional(Schema.Unknown),
    url: Schema.optional(Schema.Unknown),
    askedAt: Schema.optional(Schema.Unknown),
  }),
);

function plainText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text === "" ? null : truncateEnd(text, maxLength);
}

function webLink(value: unknown): string | null {
  const url = typeof value === "string" ? parseUrl(value) : null;
  if (url === null) return null;
  const isWeb = url.protocol === "https:" || url.protocol === "http:";
  return isWeb && url.username === "" && url.password === "" ? url.href : null;
}

const validTime = (value: unknown) =>
  typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;

/** Reads what a tracer wrote. An agent writes the file, so nothing in it is trusted. */
export function parseWaitingList(text: string): WaitingList {
  const file = Option.getOrNull(decodeFile(text.replace(/^\uFEFF/, "")));
  if (file === null) return BROKEN_WAITING_LIST;
  const items = new Map<string, WaitingItem>();
  let broken = file.items.length > MAX_ITEMS;
  for (const entry of file.items.slice(0, MAX_ITEMS)) {
    const item = Option.getOrNull(decodeItem(entry));
    const title = plainText(item?.title, 300);
    if (item === null || title === null || item.id === "" || items.has(item.id)) {
      broken = true;
      continue;
    }
    const askedAt = validTime(item.askedAt);
    items.set(item.id, {
      id: item.id,
      kind: item.kind,
      title,
      detail: plainText(item.detail, 1_000),
      recommendation: plainText(item.recommendation, 300),
      issue: plainText(item.issue, 40),
      url: webLink(item.url),
      askedAt: askedAt ?? validTime(file.updatedAt),
      asked: askedAt ?? "",
    });
  }
  return {
    items: [...items.values()],
    tracer: typeof file.tracer === "string" ? file.tracer : null,
    broken,
  };
}

/**
 * The same answer from another browser gets the same id, so the server delivers it once. An item
 * without its own time could be a new question in the same words, so it gets no id.
 */
export const answerCommandId = (
  listed: { readonly key: string; readonly item: Pick<WaitingItem, "asked"> },
  threadId: string,
  answer: string,
): CommandId | undefined =>
  listed.item.asked === ""
    ? undefined
    : CommandId.make(
        `waiting:${Hex.encode(sha256(new TextEncoder().encode(JSON.stringify([listed.key, threadId, answer]))))}`,
      );

/** What the user wrote instead of pressing an answer. */
export const writtenAnswer = (kind: WaitingItemKind, text: string) =>
  kind === "try" ? `not right, ${text}` : text;

/** The message a tracer gets, clear on its own. In English, like everything agents read. */
export function answerMessage(item: Pick<WaitingItem, "issue" | "title">, answer: string): string {
  const name = item.issue === null ? item.title : `${item.issue}, ${item.title}`;
  // Providers run a message that starts with a slash as a command.
  return `${name.startsWith("/") ? `"${name}"` : name}: ${answer}`;
}
