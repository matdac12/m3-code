import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { useState } from "react";

import { newMessageId } from "../../lib/utils";
import { useProject } from "../../state/entities";
import { useEnvironment } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { isCaptainThread, leadCaptain } from "../sidebar/captainFolders";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { useSendKey } from "./useSendKey";
import { BodyText, ErrorText, isLive, NoteText, threadRefOf } from "./WaitingAsks";
import { type AnswerableItem, rememberSentAnswer, sentAnswer } from "./waitingItems";
import { answerCommandId, answerMessage, writtenAnswer } from "./waitingLists";
import { canWait } from "./waitingThreads";

/** Answers being written, kept when the page closes. */
const drafts = new Map<string, { readonly listed: AnswerableItem; readonly text: string }>();

/** Questions answered again on purpose, or after a failure. The server would drop a repeated id. */
const answeredAgain = new Set<string>();

export const draftedItems = (): ReadonlyMap<string, AnswerableItem> =>
  new Map([...drafts].map(([key, { listed }]) => [key, listed]));

export function WaitingItemCard(props: {
  listed: AnswerableItem;
  /** Only its draft keeps it here. */
  withdrawn: boolean;
  showMachine: boolean;
  onWriting: (isWriting: boolean) => void;
}) {
  const { listed } = props;
  const { item, answer, environmentId, projectId } = listed;
  const gt = useGT();
  const project = useProject(scopeProjectRef(environmentId, projectId));
  const environment = useEnvironment(environmentId);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const tracer = useAtomValue(environmentThreadShells.quietThreadShellsAtom, (threads) => {
    const open = threads.filter(
      (thread) =>
        thread.environmentId === environmentId &&
        thread.projectId === projectId &&
        isCaptainThread(thread) &&
        canWait(thread),
    );
    return open.find((thread) => thread.id === listed.tracer) ?? leadCaptain(open);
  });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [text, setText] = useState(() => drafts.get(listed.key)?.text ?? null);
  const [error, setError] = useState<string | null>(null);
  const write = (next: string | null) => {
    setText(next);
    if (next) drafts.set(listed.key, { listed, text: next });
    else drafts.delete(listed.key);
    props.onWriting(Boolean(next));
  };
  const connected = environment?.connection.phase === "connected";
  const canSend = connected && canOperate && tracer !== undefined && !props.withdrawn;
  const answerAgain = () => {
    answeredAgain.add(listed.key);
    rememberSentAnswer(listed.key, null);
  };
  const send = async (words: string) => {
    // Read again: another window, or the first half of a double click, may have answered.
    if (!canSend || sentAnswer(listed.key) !== null) return;
    rememberSentAnswer(listed.key, words);
    setError(null);
    const commandId = answeredAgain.has(listed.key)
      ? undefined
      : answerCommandId(listed, tracer.id, words);
    const result = await startTurn({
      environmentId,
      input: {
        ...(commandId === undefined ? {} : { commandId }),
        threadId: tracer.id,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: answerMessage(item, words),
          attachments: [],
        },
        runtimeMode: tracer.runtimeMode,
        interactionMode: tracer.interactionMode,
        dispatchMode: isLive(tracer) ? "queue" : "auto",
      },
    });
    // With an unknown outcome it may have arrived, so it stays sent and offers "Answer again".
    if (result._tag === "Failure" && !isAtomCommandOutcomeUnknown(result)) {
      answerAgain();
      const failure = squashAtomCommandFailure(result);
      setError(failure instanceof Error ? failure.message : gt`Failed to send your answer.`);
      return;
    }
    write(null);
  };
  const place = [project?.title, props.showMachine ? environment?.label : null]
    .filter(Boolean)
    .join(" · ");
  const isTry = item.kind === "try";
  const prompt = isTry ? gt`What is not right?` : gt`Your answer`;
  const written = text?.trim() ?? "";
  const sendWritten = () => {
    if (written !== "") void send(writtenAnswer(item.kind, written));
  };
  const onKeyDown = useSendKey({ text: text ?? "", isRunning: false, onSend: sendWritten });
  const quickAnswer = (words: string, label: string) => (
    <Button
      size="sm"
      variant="outline"
      disabled={!canSend}
      aria-label={`${label}: ${item.title}`}
      onClick={() => void send(words)}
    >
      {label}
    </Button>
  );
  return (
    <article
      data-testid="waiting-card"
      tabIndex={-1}
      aria-label={place ? `${item.title}, ${place}` : item.title}
      className="flex min-w-0 flex-col gap-2 rounded-xl bg-foreground/4 p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <header className="flex min-w-0 flex-col gap-0.5">
        <h3 className="text-sm font-semibold wrap-anywhere text-foreground">{item.title}</h3>
        <div className="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
          {item.url ? (
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="max-w-[40%] shrink-0 truncate rounded-sm underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {item.issue ?? new URL(item.url).host}
            </a>
          ) : item.issue ? (
            <span className="max-w-[40%] shrink-0 truncate">{item.issue}</span>
          ) : null}
          {place ? <span className="min-w-0 truncate">{place}</span> : null}
          <span className="shrink-0 tabular-nums">
            <RelativeTimeLabel timestamp={item.askedAt} />
          </span>
          {tracer ? (
            <Link
              to="/$environmentId/$threadId"
              params={buildThreadRouteParams(threadRefOf(tracer))}
              aria-label={gt`Open thread: ${{ title: tracer.title }}`}
              className="ml-auto shrink-0 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <T>Open tracer</T>
            </Link>
          ) : null}
        </div>
      </header>
      {item.detail ? <BodyText>{item.detail}</BodyText> : null}
      {item.recommendation ? (
        <BodyText>
          <T>
            Recommended: <Var>{item.recommendation}</Var>
          </T>
        </BodyText>
      ) : null}
      {answer !== null ? (
        <div className="flex items-end gap-3">
          <p className="min-w-0 flex-1 text-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground">
            <T>
              Sent: <Var>{answer}</Var>
            </T>
          </p>
          <Button size="sm" variant="ghost" onClick={answerAgain}>
            <T>Answer again</T>
          </Button>
        </div>
      ) : text !== null ? (
        <div className="flex items-end gap-2">
          <Textarea
            autoFocus={text === ""}
            aria-label={prompt}
            placeholder={prompt}
            size="sm"
            rows={1}
            className="min-w-0 flex-1 [&_textarea]:resize-none"
            value={text}
            onChange={(event) => write(event.currentTarget.value)}
            onKeyDown={onKeyDown}
          />
          <Button size="sm" variant="ghost" onClick={() => write(null)}>
            <T>Cancel</T>
          </Button>
          <Button size="sm" disabled={!canSend || written === ""} onClick={sendWritten}>
            <T context="verb, sends a message">Send</T>
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {item.kind === "decide" ? (
            <>
              {quickAnswer("yes", gt`Yes`)}
              {quickAnswer("no", gt`No`)}
            </>
          ) : isTry ? (
            quickAnswer("works", gt({ context: "answer after trying something" })`Works`)
          ) : (
            quickAnswer("done", gt({ context: "answer, the task is finished" })`Done`)
          )}
          {item.kind === "do" ? null : (
            <Button
              size="sm"
              variant="outline"
              disabled={!canSend}
              aria-label={
                isTry
                  ? gt`Not right: ${{ title: item.title }}`
                  : gt`Reply to ${{ title: item.title }}`
              }
              onClick={() => setText("")}
            >
              {isTry ? <T>Not right</T> : <T context="verb, writes an answer">Reply</T>}
            </Button>
          )}
        </div>
      )}
      {answer !== null ? (
        <NoteText>
          <T>It goes away once the tracer takes it off its list.</T>
        </NoteText>
      ) : canSend ? null : (
        <NoteText>
          {props.withdrawn ? (
            <T>The tracer took this off its list, so your answer can no longer be sent.</T>
          ) : !connected ? (
            <T>You can answer once this machine is connected.</T>
          ) : !canOperate ? (
            <T>You can only view threads on this machine.</T>
          ) : (
            <T>No tracer is open in this project, so there is nobody to answer.</T>
          )}
        </NoteText>
      )}
      <ErrorText>{error}</ErrorText>
    </article>
  );
}
