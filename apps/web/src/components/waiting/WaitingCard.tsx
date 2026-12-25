import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { resolveComposerDispatchMode } from "@t3tools/client-runtime/state/composer-dispatch";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { threadCanSteer } from "@t3tools/client-runtime/state/thread-workflows";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { composerSubmissionIntentForKey } from "../../composer-logic";
import {
  composerDraftHasUserContent,
  useComposerDraftStore,
  useComposerThreadDraft,
} from "../../composerDraftStore";
import { useClientSettings } from "../../hooks/useSettings";
import { useSoftwareKeyboardOpen } from "../../hooks/useSoftwareKeyboardOpen";
import { newMessageId } from "../../lib/utils";
import { useProject, useQuietThreadProjection, useThreadShell } from "../../state/entities";
import { useEnvironment } from "../../state/environments";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import ChatMarkdown from "../ChatMarkdown";
import { composerDraftContentChanged } from "../chat/composerSend.logic";
import { useFreshSessionArmed } from "../chat/freshSessionArms";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import {
  BodyText,
  ErrorText,
  isLive,
  LoadingText,
  NoteText,
  threadRefOf,
  WaitingAsks,
} from "./WaitingAsks";
import type { WaitingThread } from "./waitingThreads";

type Shell = EnvironmentThreadShell;

export function WaitingCard(props: {
  item: WaitingThread;
  /** Names the machine, since two of them can hold the same project. */
  showMachine: boolean;
  /** The thread also asks something, which comes before a reply to it. */
  blocked: boolean;
  onWriting: (isWriting: boolean) => void;
}) {
  const { item } = props;
  const gt = useGT();
  const thread = useThreadShell(item.ref);
  const project = useProject(
    thread === null ? null : scopeProjectRef(thread.environmentId, thread.projectId),
  );
  const machine = useEnvironment(props.showMachine ? item.ref.environmentId : null)?.label;
  if (thread === null) return null;
  const place = [project?.title, machine].filter(Boolean).join(" · ");
  return (
    <article
      data-testid="waiting-card"
      tabIndex={-1}
      aria-label={place ? `${thread.title}, ${place}` : thread.title}
      className="flex min-w-0 flex-col gap-2 rounded-xl bg-foreground/4 p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <header className="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
        <h3 className="min-w-0 truncate text-sm font-semibold text-foreground">{thread.title}</h3>
        {place ? <span className="min-w-0 truncate">{place}</span> : null}
        <span className="shrink-0 tabular-nums">
          <RelativeTimeLabel timestamp={item.since} />
        </span>
        <Link
          to="/$environmentId/$threadId"
          params={buildThreadRouteParams(item.ref)}
          aria-label={gt`Open thread: ${{ title: thread.title }}`}
          className="ml-auto shrink-0 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <T>Open thread</T>
        </Link>
      </header>
      {item.kind === "blocked" ? (
        <WaitingAsks thread={thread} />
      ) : item.kind === "failed" ? (
        <FailedBody thread={thread} since={item.since} />
      ) : (
        <ReplyBody
          thread={thread}
          item={item}
          cwd={project?.workspaceRoot}
          blocked={props.blocked}
          onWriting={props.onWriting}
        />
      )}
    </article>
  );
}

/** Marks what the card shows as read, by its server's clock, so a newer result stays unread. */
function useMarkRead(thread: Shell, since: string) {
  const gt = useGT();
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const visit = useAtomCommand(threadEnvironment.visit, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const markRead = async (): Promise<boolean> => {
    setPending(true);
    setError(null);
    const result = await visit({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, visitedAt: since },
    });
    setPending(false);
    if (result._tag === "Success") return true;
    if (!isAtomCommandInterrupted(result)) setError(gt`Could not mark it as read. Try again.`);
    return false;
  };
  return { markRead, error, disabled: !canOperate || pending };
}

function FailedBody({ thread, since }: { thread: Shell; since: string }) {
  const { markRead, error, disabled } = useMarkRead(thread, since);
  return (
    <>
      <div className="flex items-end gap-3">
        <p className="line-clamp-3 min-w-0 flex-1 text-sm wrap-anywhere text-destructive-foreground">
          {thread.runtime?.lastError ?? <T>It stopped before it finished.</T>}
        </p>
        <MarkReadButton disabled={disabled} onClick={() => void markRead()} />
      </div>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

/** The text of the run that waits, never of an earlier one. */
function ReplyText(props: {
  thread: Shell;
  projection: ThreadStructure | null;
  runId: string | null;
  cwd: string | undefined;
}) {
  const { thread, projection, runId } = props;
  const threadRef = threadRefOf(thread);
  const reply = projection?.messages.findLast(
    (message) =>
      message.role === "assistant" &&
      message.runId === runId &&
      !message.streaming &&
      message.text.trim().length > 0,
  );
  if (reply) {
    return (
      <div className="max-h-96 min-w-0 overflow-y-auto text-sm">
        <ChatMarkdown
          text={reply.text}
          cwd={thread.worktreePath ?? props.cwd}
          threadRef={threadRef}
        />
      </div>
    );
  }
  // The list can hear of a finished run before the thread's own detail does.
  return projection?.runs.some((run) => run.id === runId && run.completedAt !== null) ? (
    <BodyText>
      <T>It finished without a written reply. Open the thread to see what it did.</T>
    </BodyText>
  ) : (
    <LoadingText threadRef={threadRef} />
  );
}

function ReplyBody(props: {
  thread: Shell;
  item: WaitingThread;
  cwd: string | undefined;
  blocked: boolean;
  onWriting: (isWriting: boolean) => void;
}) {
  const { thread, item } = props;
  const gt = useGT();
  const threadRef = threadRefOf(thread);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const read = useMarkRead(thread, item.since);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  // The thread's own composer draft, so text typed here is not lost when the page closes.
  const draft = useComposerThreadDraft(threadRef);
  const setPrompt = useComposerDraftStore((store) => store.setPrompt);
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const followUpBehavior = useClientSettings((settings) => settings.followUpBehavior);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const isSoftwareKeyboardOpen = useSoftwareKeyboardOpen();
  const freshSession = useFreshSessionArmed(scopedThreadKey(threadRef));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = draft.prompt.trim();
  const running = isLive(thread);
  // Only the thread's own composer shows these, or knows how to send them.
  const needsThread =
    composerDraftHasUserContent({ ...draft, prompt: "" }) ||
    draft.modelSelectionExplicit === true ||
    freshSession;
  const isCommand = text.startsWith("/");
  const canSend =
    canOperate && !sending && !props.blocked && !needsThread && !isCommand && text.length > 0;
  const send = async (alternateModifier: boolean) => {
    if (!canSend) return;
    const readDraft = () => useComposerDraftStore.getState().getComposerDraft(threadRef);
    const sent = readDraft();
    const activeRunId = thread.runtime?.activeRunId;
    setSending(true);
    setError(null);
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.id,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: draft.runtimeMode ?? thread.runtimeMode,
        interactionMode: draft.interactionMode ?? thread.interactionMode,
        dispatchMode: resolveComposerDispatchMode({
          running,
          alternateModifier,
          activeTurnDefault: followUpBehavior,
          canSteer: threadCanSteer(projection, {
            compactCommandIsActive: false,
            compactionRunning:
              projection?.turnItems.some(
                (turnItem) =>
                  turnItem.type === "compaction" &&
                  turnItem.runId === activeRunId &&
                  turnItem.status === "running",
              ) === true,
            activeRunId,
          }),
        }),
      },
    });
    setSending(false);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const failure = squashAtomCommandFailure(result);
      setError(failure instanceof Error ? failure.message : gt`Failed to send your reply.`);
      return;
    }
    // The thread may be open elsewhere, with a new message started since.
    if (!composerDraftContentChanged(sent, readDraft())) {
      setPrompt(threadRef, "");
      props.onWriting(false);
    }
    void read.markRead();
  };
  return (
    <>
      <ReplyText thread={thread} projection={projection} runId={item.runId} cwd={props.cwd} />
      <div className="flex items-end gap-2">
        {needsThread ? (
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            <T>Your draft for this thread holds more than text. Open the thread to send it.</T>
          </p>
        ) : (
          <Textarea
            aria-label={gt`Reply to ${{ title: thread.title }}`}
            placeholder={gt`Reply to ${{ title: thread.title }}…`}
            size="sm"
            rows={1}
            className="min-w-0 flex-1 [&_textarea]:resize-none"
            disabled={!canOperate}
            readOnly={sending}
            value={draft.prompt}
            onChange={(event) => {
              setPrompt(threadRef, event.currentTarget.value);
              props.onWriting(event.currentTarget.value.length > 0);
            }}
            onKeyDown={(event) => {
              const intent = composerSubmissionIntentForKey({
                event: event.nativeEvent,
                keybindings,
                context: {},
                isSoftwareKeyboardOpen,
                isDraftThread: false,
                isRunning: running,
                sendShortcut,
                prompt: draft.prompt,
              });
              if (intent !== "foreground" && intent !== "alternate") return;
              event.preventDefault();
              void send(intent === "alternate");
            }}
          />
        )}
        {needsThread || text.length === 0 ? (
          <MarkReadButton
            disabled={read.disabled}
            onClick={() => {
              void read.markRead().then((done) => {
                if (done) props.onWriting(false);
              });
            }}
          />
        ) : (
          <Button size="sm" disabled={!canSend} onClick={() => void send(false)}>
            <T context="verb, sends a message">Send</T>
          </Button>
        )}
      </div>
      {needsThread || text.length === 0 ? null : props.blocked ? (
        <NoteText>
          <T>It asked you something since. Answer that first; your reply is kept here.</T>
        </NoteText>
      ) : isCommand ? (
        <NoteText>
          <T>Commands only work in the thread itself. Open it to send this one.</T>
        </NoteText>
      ) : null}
      <ErrorText>{error ?? read.error}</ErrorText>
    </>
  );
}

function MarkReadButton(props: { disabled: boolean; onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" {...props}>
      <T>Mark as read</T>
    </Button>
  );
}
