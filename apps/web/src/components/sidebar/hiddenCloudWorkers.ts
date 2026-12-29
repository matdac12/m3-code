import * as Schema from "effect/Schema";
import { getMessages, msg } from "gt-react";

import { useLocalStorage, writeLocalStorageValue } from "../../hooks/useLocalStorage";
import { toastManager } from "../ui/toast";
import type { CloudWorker, CloudWorkerList } from "./cloudWorkers";

const HIDDEN_KEY = "t3code:hidden-cloud-workers";
const Hidden = Schema.Array(Schema.Struct({ id: Schema.String, blocked: Schema.Boolean }));
const NONE_HIDDEN: typeof Hidden.Type = [];
const MAX_HIDDEN = 500;

const writeHidden = (update: (hidden: typeof Hidden.Type) => typeof Hidden.Type) =>
  writeLocalStorageValue(HIDDEN_KEY, update, NONE_HIDDEN, Hidden);

/** Hides the row on this device only. The tracer's file and the session stay as they are. */
export async function hideCloudWorker({ id, status, title }: CloudWorker) {
  writeHidden((hidden) => [
    ...hidden.filter((entry) => entry.id !== id).slice(1 - MAX_HIDDEN),
    { id, blocked: status === "blocked" },
  ]);
  const m = await getMessages();
  const toast = toastManager.add({
    type: "success",
    title: m(msg`Hid ${{ title }}`),
    timeout: 5_000,
    actionProps: {
      children: m(msg("Undo")),
      onClick: () => {
        toastManager.close(toast);
        writeHidden((hidden) => hidden.filter((entry) => entry.id !== id));
      },
    },
  });
}

/** Leaves out hidden workers. One that gets blocked after it was hidden shows again. */
export function useWithoutHiddenCloudWorkers<List extends CloudWorkerList>(
  lists: readonly List[],
): readonly List[] {
  const [hidden] = useLocalStorage(HIDDEN_KEY, NONE_HIDDEN, Hidden);
  if (hidden.length === 0) return lists;
  const hiddenById = new Map(hidden.map((entry) => [entry.id, entry]));
  return lists.flatMap((list) => {
    const workers = list.workers.filter(({ id, status }) => {
      const entry = hiddenById.get(id);
      return entry === undefined || (status === "blocked" && !entry.blocked);
    });
    return workers.length > 0 ? [{ ...list, workers }] : [];
  });
}
