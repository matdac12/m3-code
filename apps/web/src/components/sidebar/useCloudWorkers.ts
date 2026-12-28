import { useAtomValue } from "@effect/atom-react";
import {
  scopedProjectKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { type EnvironmentId, type ProjectId, ThreadId } from "@t3tools/contracts";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";

import { environmentCatalog } from "../../connection/catalog";
import { environmentProjects } from "../../state/projects";
import { createProjectFilesAtomFamily } from "../waiting/projectFiles";
import { type CaptainBranch, leadCaptain } from "./captainFolders";
import {
  type CloudWorker,
  type CloudWorkerList,
  cloudWorkersPath,
  NO_CLOUD_WORKERS,
  parseCloudWorkers,
} from "./cloudWorkers";

interface ProjectCloudWorkers extends CloudWorkerList {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}

const machineCloudWorkers = createProjectFilesAtomFamily({
  label: "web-cloud-workers",
  pathOf: cloudWorkersPath,
  parse: parseCloudWorkers,
  broken: NO_CLOUD_WORKERS,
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

const keyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/**
 * The workers by the key of the captain they list under: the one whose threads hold the tracer that
 * launched them. With that tracer gone, the captain that leads the project. A project without a
 * captain lists them itself, under its own key.
 */
export function placeCloudWorkers(
  lists: readonly ProjectCloudWorkers[],
  branchesOf: ReadonlyMap<
    EnvironmentThreadShell,
    ReadonlyArray<CaptainBranch<EnvironmentThreadShell>>
  >,
): ReadonlyMap<string, readonly CloudWorker[]> {
  const places = new Map<string, readonly CloudWorker[]>();
  for (const list of lists) {
    const tracerKey =
      list.tracer === null
        ? null
        : scopedThreadKey(scopeThreadRef(list.environmentId, ThreadId.make(list.tracer)));
    const captain =
      [...branchesOf].find(([lead, branches]) =>
        [lead, ...branches.flatMap(({ head, workers }) => [head, ...workers])].some(
          (thread) => keyOf(thread) === tracerKey,
        ),
      )?.[0] ??
      leadCaptain(
        [...branchesOf.keys()].filter(
          (lead) => lead.environmentId === list.environmentId && lead.projectId === list.projectId,
        ),
      );
    const place = captain === undefined ? scopedProjectKey(list) : keyOf(captain);
    places.set(place, [...(places.get(place) ?? []), ...list.workers]);
  }
  return places;
}
