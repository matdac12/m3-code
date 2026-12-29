import { request } from "@t3tools/client-runtime/rpc";
import { createEnvironmentQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import {
  type EnvironmentId,
  FILESYSTEM_METADATA_BATCH_LIMIT,
  type ProjectId,
  WS_METHODS,
} from "@t3tools/contracts";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../../connection/runtime";
import { subscribeDocumentReturn } from "../../lib/documentActivity";
import { environmentThreadShells } from "../../state/threads";
import { isCaptainThread } from "../sidebar/captainFolders";

const MAX_BYTES = 256 * 1024;
// A row can come from a command in a terminal, which gives no signal.
const CHECK_INTERVAL_MS = 15_000;

const windowFocusAtom = Atom.make((get) => {
  let count = 0;
  get.addFinalizer(subscribeDocumentReturn(() => get.setSelf(++count)));
  return count;
}).pipe(Atom.withLabel("web-project-files-window-focus"));

/** Changes when the window gets focus and when a tracer on the machine finishes a run. */
const refreshSignal = Atom.family((environmentId: EnvironmentId) => {
  // A run that starts keeps the time of the one before, so it reads nothing.
  const ends = new Map<string, string>();
  return Atom.make((get) => {
    for (const thread of get(environmentThreadShells.quietThreadShellsAtom)) {
      const end = thread.latestRun?.completedAt;
      if (end && thread.environmentId === environmentId && isCaptainThread(thread)) {
        ends.set(thread.id, end);
      }
    }
    return [get(windowFocusAtom), ...ends.values()].join(" ");
  });
});

interface ProjectIds {
  readonly projectIds: readonly ProjectId[];
}
interface ProjectIdsTarget {
  readonly environmentId: EnvironmentId;
  readonly input: ProjectIds;
}

/**
 * The files tracers write on one machine, one per project, by project. Most projects have none, so
 * one request finds which do.
 */
export function createProjectFilesAtomFamily<A>(options: {
  readonly label: string;
  /** The server resolves `~`, so this reaches the home folder of whichever machine it runs on. */
  readonly pathOf: (projectId: string) => string;
  readonly parse: (text: string) => A;
  /** Stands for a file that cannot be read. */
  readonly broken: A;
  readonly onAnswer?: (target: ProjectIdsTarget, files: Readonly<Record<string, A>>) => void;
}) {
  const { label, pathOf, parse, broken, onAnswer } = options;
  const readFile = (projectId: ProjectId) =>
    request(WS_METHODS.projectsReadFile, {
      cwd: "~",
      relativePath: pathOf(projectId),
      allowMissing: true,
    }).pipe(
      Effect.map((file): A | null => (file.exists === false ? null : parse(file.contents))),
      Effect.catchTags({ ProjectReadFileError: () => Effect.succeed(broken) }),
    );
  return createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
    label,
    staleTimeMs: 0,
    refreshIntervalMs: CHECK_INTERVAL_MS,
    onAnswer: (target: ProjectIdsTarget, files: Readonly<Record<string, A>>) =>
      Effect.sync(() => onAnswer?.(target, files)),
    refreshTrigger: ({ environmentId }: ProjectIdsTarget) => refreshSignal(environmentId),
    execute: Effect.fnUntraced(
      function* ({ projectIds }: ProjectIds) {
        const files: Record<string, A> = {};
        for (const batch of Arr.chunksOf(projectIds, FILESYSTEM_METADATA_BATCH_LIMIT)) {
          const { entries } = yield* request(WS_METHODS.filesystemGetMetadata, {
            paths: batch.map(pathOf),
          });
          yield* Effect.forEach(
            batch.flatMap((projectId, index) => {
              const entry = entries[index];
              return entry ? [{ projectId, entry }] : [];
            }),
            Effect.fnUntraced(function* ({ projectId, entry }) {
              const file =
                entry.kind !== "file" || (entry.byteLength ?? 0) > MAX_BYTES
                  ? broken
                  : yield* readFile(projectId);
              if (file !== null) files[projectId] = file;
            }),
            { concurrency: 4, discard: true },
          );
        }
        return files;
      },
      // A connection that may not read files has none to show.
      Effect.catchTags({
        EnvironmentAuthorizationError: () => Effect.succeed<Record<string, A>>({}),
      }),
    ),
  });
}
