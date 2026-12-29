import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { request } from "@t3tools/client-runtime/rpc";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import { createEnvironmentQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  type EnvironmentId,
  FILESYSTEM_METADATA_BATCH_LIMIT,
  type ProjectId,
  WS_METHODS,
} from "@t3tools/contracts";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";

import { environmentCatalog } from "../../connection/catalog";
import { connectionAtomRuntime } from "../../connection/runtime";
import { subscribeDocumentReturn } from "../../lib/documentActivity";
import { environmentProjects } from "../../state/projects";
import { environmentThreadShells } from "../../state/threads";
import { type CaptainBranch, isCaptainThread } from "./captainFolders";
import {
  type CloudWorker,
  type CloudWorkerList,
  cloudWorkersPath,
  parseCloudWorkers,
} from "./cloudWorkers";

interface ProjectCloudWorkers extends CloudWorkerList {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}

const MAX_BYTES = 256 * 1024;
// A row can come from a command in a terminal, which gives no signal.
const CHECK_INTERVAL_MS = 15_000;

const windowFocusAtom = Atom.make((get) => {
  let count = 0;
  get.addFinalizer(subscribeDocumentReturn(() => get.setSelf(++count)));
  return count;
}).pipe(Atom.withLabel("web-cloud-workers-window-focus"));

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

/** The server resolves `~`, so this reaches the home folder of whichever machine it runs on. */
const readList = (projectId: ProjectId) =>
  request(WS_METHODS.projectsReadFile, {
    cwd: "~",
    relativePath: cloudWorkersPath(projectId),
    allowMissing: true,
  }).pipe(
    Effect.map((file) => (file.exists === false ? null : parseCloudWorkers(file.contents))),
    Effect.catchTags({ ProjectReadFileError: () => Effect.succeed(null) }),
  );

interface ProjectIdsTarget {
  readonly environmentId: EnvironmentId;
  readonly input: { readonly projectIds: readonly ProjectId[] };
}

/** The lists on one machine, by project. Most projects have none, so one request finds which do. */
const machineCloudWorkers = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "web-cloud-workers",
  staleTimeMs: 0,
  refreshIntervalMs: CHECK_INTERVAL_MS,
  refreshTrigger: ({ environmentId }: ProjectIdsTarget) => refreshSignal(environmentId),
  execute: Effect.fnUntraced(
    function* ({ projectIds }: ProjectIdsTarget["input"]) {
      const lists: Record<string, CloudWorkerList> = {};
      for (const batch of Arr.chunksOf(projectIds, FILESYSTEM_METADATA_BATCH_LIMIT)) {
        const { entries } = yield* request(WS_METHODS.filesystemGetMetadata, {
          paths: batch.map(cloudWorkersPath),
        });
        yield* Effect.forEach(
          batch.filter((_, index) => {
            const entry = entries[index];
            return entry?.kind === "file" && (entry.byteLength ?? 0) <= MAX_BYTES;
          }),
          Effect.fnUntraced(function* (projectId) {
            const list = yield* readList(projectId);
            if (list !== null) lists[projectId] = list;
          }),
          { concurrency: 4, discard: true },
        );
      }
      return lists;
    },
    // A connection that may not read files has none to show.
    Effect.catchTags({
      EnvironmentAuthorizationError: () => Effect.succeed<Record<string, CloudWorkerList>>({}),
    }),
  ),
});

const noListsAtom = Atom.make((): readonly ProjectCloudWorkers[] => []);
const listsAtom = Atom.make((get): readonly ProjectCloudWorkers[] => {
  const projects = get(environmentProjects.projectsAtom);
  return [...enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))].flatMap(
    (environmentId) => {
      const projectIds = projects
        .filter((project) => project.environmentId === environmentId)
        .map((project) => project.id)
        .toSorted();
      if (projectIds.length === 0) return [];
      const result = get(machineCloudWorkers({ environmentId, input: { projectIds } }));
      const lists = Option.getOrNull(AsyncResult.value(result));
      return projectIds.flatMap((projectId) => {
        const list = lists?.[projectId];
        return list?.workers.length ? [{ ...list, environmentId, projectId }] : [];
      });
    },
  );
}).pipe(Atom.withEquality(Equal.equals), Atom.withLabel("web-cloud-workers-listed"));

/** What each project's file lists. Projects without cloud workers are left out. */
export const useCloudWorkers = (enabled: boolean) =>
  useAtomValue(enabled ? listsAtom : noListsAtom);

/**
 * One project folder's workers, by the key of the lead they list under: the one whose threads hold
 * the tracer that launched them. Null holds those whose tracer is not in this folder.
 */
export function placeCloudWorkers(
  lists: readonly ProjectCloudWorkers[],
  branchesOf: ReadonlyMap<
    EnvironmentThreadShell,
    ReadonlyArray<CaptainBranch<EnvironmentThreadShell>>
  >,
): ReadonlyMap<string | null, readonly CloudWorker[]> {
  const places = new Map<string | null, readonly CloudWorker[]>();
  for (const { environmentId, tracer, workers } of lists) {
    const lead = [...branchesOf].find(([top, branches]) =>
      [top, ...branches.flatMap((branch) => [branch.head, ...branch.workers])].some(
        (thread) => thread.environmentId === environmentId && thread.id === tracer,
      ),
    )?.[0];
    const place =
      lead === undefined ? null : scopedThreadKey(scopeThreadRef(lead.environmentId, lead.id));
    places.set(place, [...(places.get(place) ?? []), ...workers]);
  }
  return places;
}
