import { useAtomValue } from "@effect/atom-react";
import * as Equal from "effect/Equal";
import { Atom } from "effect/reactivity";

import { environmentSummaries } from "../../state/presentation";

/**
 * A first attempt still counts as in reach, or every start would take the cached tree apart until
 * the machine answers.
 */
const awayEnvironmentIdsAtom = Atom.make((get) =>
  get(environmentSummaries.environmentsAtom)
    .filter(
      ({ connectionState, isEnabled }) =>
        connectionState !== "connected" &&
        connectionState !== "connecting" &&
        !(connectionState === "available" && isEnabled),
    )
    .map(({ environmentId }) => environmentId),
).pipe(Atom.withEquality(Equal.equals), Atom.withLabel("web-away-environment-ids"));

/** The machines that are not connected, though their cached threads can still be listed. */
export const useAwayEnvironmentIds = () => useAtomValue(awayEnvironmentIdsAtom);
