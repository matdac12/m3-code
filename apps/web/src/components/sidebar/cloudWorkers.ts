import { truncateEnd } from "@t3tools/client-runtime/thread-pull-requests";
import { parseUrl } from "@t3tools/shared/url";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const CloudWorkerStatus = Schema.Literals(["running", "done", "blocked"]);
export type CloudWorkerStatus = typeof CloudWorkerStatus.Type;

export interface CloudWorker {
  readonly id: string;
  readonly title: string;
  readonly status: CloudWorkerStatus;
  readonly summary: string | null;
  /** Its session on claude.ai. */
  readonly url: string | null;
}

export interface CloudWorkerList {
  readonly workers: readonly CloudWorker[];
  /** The id of the thread that launched them, when the file says so. */
  readonly tracer: string | null;
}

export const NO_CLOUD_WORKERS: CloudWorkerList = { workers: [], tracer: null };
const MAX_WORKERS = 100;

export const cloudWorkersPath = (projectId: string) =>
  `~/.t3/cloud-workers/${encodeURIComponent(projectId)}.json`;

const decodeFile = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      version: Schema.Literal(1),
      tracer: Schema.optional(Schema.Unknown),
      workers: Schema.Array(Schema.Unknown),
    }),
  ),
);
const decodeWorker = Schema.decodeUnknownOption(
  Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    status: CloudWorkerStatus,
    summary: Schema.optional(Schema.Unknown),
    url: Schema.optional(Schema.Unknown),
  }),
);

function plainText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text === "" ? null : truncateEnd(text, maxLength);
}

function sessionLink(value: unknown): string | null {
  const url = typeof value === "string" ? parseUrl(value) : null;
  // A blob: address has the origin of the page inside it.
  if (url === null || url.protocol !== "https:" || url.origin !== "https://claude.ai") return null;
  return url.username === "" && url.password === "" ? url.href : null;
}

const STATUS_ORDER: readonly CloudWorkerStatus[] = ["blocked", "running", "done"];

/**
 * Reads what a tracer wrote. An agent writes the file, so nothing in it is trusted: a row that
 * cannot be read is left out. Blocked workers come first and done ones last.
 */
export function parseCloudWorkers(text: string): CloudWorkerList {
  const file = Option.getOrNull(decodeFile(text.replace(/^\uFEFF/, "")));
  if (file === null) return NO_CLOUD_WORKERS;
  const workers = new Map<string, CloudWorker>();
  for (const entry of file.workers) {
    const worker = Option.getOrNull(decodeWorker(entry));
    const title = plainText(worker?.title, 300);
    if (worker === null || title === null || worker.id === "" || workers.has(worker.id)) continue;
    workers.set(worker.id, {
      id: worker.id,
      title,
      status: worker.status,
      summary: plainText(worker.summary, 500),
      url: sessionLink(worker.url),
    });
    if (workers.size === MAX_WORKERS) break;
  }
  return {
    workers: [...workers.values()].toSorted(
      (left, right) => STATUS_ORDER.indexOf(left.status) - STATUS_ORDER.indexOf(right.status),
    ),
    tracer: typeof file.tracer === "string" ? file.tracer : null,
  };
}
