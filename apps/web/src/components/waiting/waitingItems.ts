import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";

import { environmentCatalog } from "../../connection/catalog";
import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import { environmentProjects } from "../../state/projects";
import { environmentShell } from "../../state/shell";
import { createProjectFilesAtomFamily } from "./projectFiles";
import {
  BROKEN_WAITING_LIST,
  parseWaitingList,
  waitingListPath,
  type WaitingItem,
  type WaitingList,
} from "./waitingLists";

const machineLists = createProjectFilesAtomFamily({
  label: "web-waiting-lists",
  pathOf: waitingListPath,
  parse: parseWaitingList,
  broken: BROKEN_WAITING_LIST,
  onAnswer: ({ environmentId, input }, lists) =>
    forgetClosedAnswers(environmentId, input.projectIds, lists),
});

export interface ListedItem {
  /** Names the question across machines and projects: new words or a new time ask it again. */
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly item: WaitingItem;
  readonly tracer: string | null;
}

const projectKeyPrefix = (environmentId: EnvironmentId, projectId: ProjectId) =>
  `${scopedProjectKey({ environmentId, projectId })}:`;
const itemKeyOf = (prefix: string, { id, kind, title, asked }: WaitingItem) =>
  prefix + JSON.stringify([id, kind, title, asked]);

export interface AnswerableItem extends ListedItem {
  /** What the user sent, while the item is still on the list. */
  readonly answer: string | null;
}

interface ListedItems {
  readonly items: readonly ListedItem[];
  /** False while a connected machine has not answered yet. */
  readonly checked: boolean;
  /** Projects, or whole machines, whose list could not be read in full. */
  readonly unreadable: readonly string[];
  /** Keys of the projects whose list was read in full, or that have none. */
  readonly read: readonly string[];
}

/** The tracer took the item off its list. False while that list cannot be read. */
export const isWithdrawn = (
  { items, read }: Pick<ListedItems, "items" | "read">,
  item: ListedItem,
) => read.includes(scopedProjectKey(item)) && !items.some(({ key }) => key === item.key);

const askedMs = ({ item }: ListedItem) => (item.askedAt === null ? 0 : Date.parse(item.askedAt));

/** Each reader mounts its own scope, so opening the page reads the files again. */
const listedItemsAtom = Atom.family((scope: "page" | "sidebar") =>
  Atom.make((get): ListedItems => {
    const catalog = get(environmentCatalog.catalogValueAtom);
    const projects = get(environmentProjects.projectsAtom);
    const items: ListedItem[] = [];
    const unreadable: string[] = [];
    const read: string[] = [];
    let checked = true;
    for (const environmentId of enabledEnvironmentIds(catalog)) {
      const own = projects.filter((project) => project.environmentId === environmentId);
      if (own.length === 0) continue;
      const projectIds = own.map((project) => project.id).toSorted();
      const result = get(machineLists({ environmentId, input: { projectIds } }, scope));
      const lists = Option.getOrNull(AsyncResult.value(result));
      const status = get(environmentShell.statusAtom(environmentId));
      // The page already names the machines that are not connected.
      if (status !== "empty" && status !== "cached") {
        if (AsyncResult.isFailure(result)) {
          unreadable.push(catalog.entries.get(environmentId)!.target.label);
        } else if (lists === null) {
          checked = false;
        }
      }
      if (lists === null) continue;
      for (const project of own) {
        const list = lists[project.id];
        if (!list?.broken) read.push(scopedProjectKey({ environmentId, projectId: project.id }));
        if (list === undefined) continue;
        if (list.broken) unreadable.push(project.title);
        for (const item of list.items) {
          items.push({
            key: itemKeyOf(projectKeyPrefix(environmentId, project.id), item),
            environmentId,
            projectId: project.id,
            item,
            tracer: list.tracer,
          });
        }
      }
    }
    return {
      items: items.toSorted((left, right) => askedMs(left) - askedMs(right)),
      checked,
      unreadable,
      read,
    };
  }).pipe(Atom.withEquality(Equal.equals), Atom.withLabel(`web-waiting-items:${scope}`)),
);

const SENT_KEY = "captain:waiting:sent-answers";
const SENT_LIMIT = 200;
const SentAnswers = Schema.Record(Schema.String, Schema.String);
type SentAnswers = typeof SentAnswers.Type;
const NONE_SENT: SentAnswers = {};

const updateSentAnswers = (update: (sent: SentAnswers) => SentAnswers) =>
  writeLocalStorageValue(SENT_KEY, update, NONE_SENT, SentAnswers);

export const sentAnswer = (key: string): string | null =>
  readLocalStorageValue(SENT_KEY, NONE_SENT, SentAnswers)[key] ?? null;

/** Remembers an answer until the tracer takes the item off its list. Null forgets it. */
export const rememberSentAnswer = (key: string, answer: string | null) =>
  updateSentAnswers((sent) => {
    const others = Object.entries(sent).filter(([other]) => other !== key);
    return Object.fromEntries(
      (answer === null ? others : [...others, [key, answer] as const]).slice(-SENT_LIMIT),
    );
  });

/** Once an item leaves its list, the same words later are a new question. */
function forgetClosedAnswers(
  environmentId: EnvironmentId,
  projectIds: readonly ProjectId[],
  lists: Readonly<Record<string, WaitingList>>,
) {
  const sent = Object.keys(readLocalStorageValue(SENT_KEY, NONE_SENT, SentAnswers));
  const closed = projectIds.flatMap((projectId) => {
    const list = lists[projectId];
    if (list?.broken) return [];
    const prefix = projectKeyPrefix(environmentId, projectId);
    const open = new Set(list?.items.map((item) => itemKeyOf(prefix, item)));
    return sent.filter((key) => key.startsWith(prefix) && !open.has(key));
  });
  if (closed.length === 0) return;
  updateSentAnswers((current) =>
    Object.fromEntries(Object.entries(current).filter(([key]) => !closed.includes(key))),
  );
}

/** What the tracers' lists ask of the user, the longest wait first. */
export function useWaitingItems(scope: "page" | "sidebar") {
  const { items, ...state } = useAtomValue(listedItemsAtom(scope));
  const [sent] = useLocalStorage(SENT_KEY, NONE_SENT, SentAnswers);
  const listed = items.map((item): AnswerableItem => ({ ...item, answer: sent[item.key] ?? null }));
  return { ...state, items: listed, open: listed.filter((item) => item.answer === null).length };
}
