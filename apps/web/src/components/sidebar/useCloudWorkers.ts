import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";

import { environmentCatalog } from "../../connection/catalog";
import { environmentProjects } from "../../state/projects";
import { createProjectFilesAtomFamily } from "../waiting/projectFiles";
import type { CaptainBranch } from "./captainFolders";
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
