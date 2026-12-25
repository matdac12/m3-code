import {
  revisionedQuery,
  workingTreeStatusRevision,
} from "@t3tools/client-runtime/state/revisionedQuery";
import { sessionDeniesScope } from "@t3tools/client-runtime/state/session";
import { AuthFilesystemReadScope, type EnvironmentId } from "@t3tools/contracts";
import * as Equal from "effect/Equal";
import { AsyncResult, Atom } from "effect/reactivity";

import { reviewEnvironment } from "../../state/review";
import { environmentSession } from "../../state/session";
import { vcsEnvironment } from "../../state/vcs";
import type { WorkGit } from "./workMap";

export interface WorkTree {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  /** The checkout its branch merges into, or null when that is on another machine. */
  readonly base: string | null;
  /** Changes while the worker runs: status can miss edits made by a command. */
  readonly tick: string | null;
}

export type WorkGitByKey = Readonly<Record<string, WorkGit>>;

const gitOfTree = Atom.family((serialized: string) => {
  const { environmentId, cwd, base, tick } = JSON.parse(serialized) as Omit<WorkTree, "key">;
  return Atom.make((get): WorkGit => {
    if (
      base === null ||
      sessionDeniesScope(
        get(environmentSession.sessionStateAtom(environmentId)),
        AuthFilesystemReadScope,
      )
    ) {
      return "unavailable";
    }
    const statusOf = (path: string) =>
      get(vcsEnvironment.status({ environmentId, input: { cwd: path, includeRemote: false } }));
    const statusResult = statusOf(cwd);
    const baseResult = statusOf(base);
    if (AsyncResult.isFailure(statusResult) || AsyncResult.isFailure(baseResult)) {
      return "unavailable";
    }
    if (!AsyncResult.isSuccess(statusResult) || !AsyncResult.isSuccess(baseResult)) {
      return "checking";
    }
    const status = statusResult.value;
    const target = baseResult.value.refName;
    if (!status.isRepo || target === null || target === status.refName) return "unavailable";
    // The full name, or the server compares with the remote's copy, which local merges are ahead of.
    const input = { cwd, baseRef: `refs/heads/${target}` };
    const heads = JSON.stringify([status.refName, status.headSha, baseResult.value.headSha]);
    const commits = get(
      revisionedQuery(reviewEnvironment.branchCommits({ environmentId, input }), heads),
    );
    if (AsyncResult.isFailure(commits)) return "unavailable";
    if (!AsyncResult.isSuccess(commits)) return "checking";
    const isLanded =
      commits.value.commits.length === 0 && status.headSha !== baseResult.value.headSha;
    const tip = isLanded
      ? get(
          revisionedQuery(
            reviewEnvironment.branchCommits({ environmentId, input: { cwd, baseRef: "HEAD~1" } }),
            heads,
          ),
        )
      : null;
    if (tip !== null && AsyncResult.isInitial(tip)) return "checking";
    const diff = get(
      revisionedQuery(
        reviewEnvironment.diffPreview({
          environmentId,
          input: { ...input, metadataOnly: true, sourceKind: "branch-range" },
        }),
        JSON.stringify([heads, workingTreeStatusRevision(status), tick]),
      ),
    );
    const files = AsyncResult.isSuccess(diff)
      ? diff.value.sources.find((source) => source.kind === "branch-range")?.files
      : undefined;
    return {
      target,
      commits: commits.value.commits.length,
      moreCommits: commits.value.truncated,
      dirty: status.hasWorkingTreeChanges,
      landedCommitAt:
        tip !== null && AsyncResult.isSuccess(tip)
          ? (tip.value.commits[0]?.committedAt ?? null)
          : null,
      files: (files ?? []).map(({ path, additions, deletions }) => ({
        path,
        additions,
        deletions,
      })),
    };
  }).pipe(Atom.withEquality(Equal.equals), Atom.withLabel("web-work-map-tree"));
});

/** One atom for all worktrees, since a clash and the counts need every one of them. */
const gitOfTrees = Atom.family((serialized: string) => {
  const trees = JSON.parse(serialized) as readonly WorkTree[];
  return Atom.make((get): WorkGitByKey =>
    Object.fromEntries(
      trees.map(({ key, ...tree }) => [key, get(gitOfTree(JSON.stringify(tree)))]),
    ),
  ).pipe(Atom.withLabel("web-work-map-git"));
});

export const workGitAtom = (trees: readonly WorkTree[]) => gitOfTrees(JSON.stringify(trees));
