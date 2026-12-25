import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { useRef, useState, type ReactNode } from "react";

import {
  composerDraftHasUserContent,
  useComposerDraftStore,
  useComposerThreadDraft,
} from "../../composerDraftStore";
import { useMarkThreadVisited } from "../../hooks/useThreadActions";
import { newMessageId } from "../../lib/utils";
import {
  useChildThreadInputs,
  useProject,
  useQuietThreadProjection,
  useThreadShell,
} from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import ChatMarkdown from "../ChatMarkdown";
import { BackgroundThreadContext } from "../chat/backgroundThread";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { ChildApproval } from "../chat/ChildThreadApprovals";
import { ComposerPendingUserInputPanel } from "../chat/ComposerPendingUserInputPanel";
import {
  usePendingThreadRequests,
  usePendingUserInputDraft,
} from "../chat/usePendingThreadRequests";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { pendingAskText } from "../sidebar/useThreadAsk";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import type { WaitingThread } from "./waitingThreads";

type Shell = EnvironmentThreadShell;

const threadRefOf = (thread: Shell) => scopeThreadRef(thread.environmentId, thread.id);

export function WaitingCard(props: {
  item: WaitingThread;
  onWriting: (isWriting: boolean) => void;
}) {
  const { item } = props;
  const thread = useThreadShell(item.ref);
  const project = useProject(
    thread === null ? null : scopeProjectRef(thread.environmentId, thread.projectId),
  );
  if (thread === null) return null;
  return (
    <article
      data-testid="waiting-card"
      className="flex min-w-0 flex-col gap-2 rounded-xl bg-foreground/4 p-3"
    >
      <header className="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
        <h3 className="min-w-0 truncate text-sm font-semibold text-foreground">{thread.title}</h3>
        {project ? <span className="min-w-0 truncate">{project.title}</span> : null}
        <span className="shrink-0 tabular-nums">
          <RelativeTimeLabel timestamp={item.since} />
        </span>
        <Link
          to="/$environmentId/$threadId"
          params={buildThreadRouteParams(item.ref)}
          className="ml-auto shrink-0 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <T>Open thread</T>
        </Link>
      </header>
      {item.kind === "blocked" ? (
        <BlockedBody thread={thread} />
      ) : item.kind === "failed" ? (
        <FailedBody thread={thread} />
      ) : (
        <ReplyBody thread={thread} cwd={project?.workspaceRoot} onWriting={props.onWriting} />
      )}
    </article>
  );
}

/** A subagent's ask is carried by its parent's row, and is answered in the subagent. */
function BlockedBody({ thread }: { thread: Shell }) {
  const ownAsk = thread.hasPendingApprovals || thread.hasPendingUserInput;
  const children = useChildThreadInputs(ownAsk ? null : threadRefOf(thread));
  const asking = ownAsk ? thread : (children[0] ?? thread);
  const askingRef = threadRefOf(asking);
  const projection = useQuietThreadProjection(askingRef)?.projection ?? null;
  return (
    <>
      {asking === thread ? null : (
        <p className="truncate text-xs text-muted-foreground">
          <T>
            Asked by <Var>{asking.title}</Var>
          </T>
        </p>
      )}
      {projection === null ? (
        <BodyText>
          <T>Loading the question…</T>
        </BodyText>
      ) : (
        <Requests key={scopedThreadKey(askingRef)} thread={asking} projection={projection} />
      )}
    </>
  );
}

function Requests({ thread, projection }: { thread: Shell; projection: ThreadStructure }) {
  const threadRef = threadRefOf(thread);
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const project = useProject(scopeProjectRef(thread.environmentId, thread.projectId));
  const setPrompt = useComposerDraftStore((store) => store.setPrompt);
  const promptRef = useRef("");
  const composerRef = useRef<ChatComposerHandle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requests = usePendingThreadRequests({
    environmentId: thread.environmentId,
    activeThreadId: thread.id,
    serverProjection: projection,
    supportsQuestionAttachments: false,
    composerDraftTarget: threadRef,
    setComposerDraftPrompt: setPrompt,
    promptRef,
    composerRef,
    setThreadError: (_threadId, message) => setError(message),
  });
  const question = requests.activePendingUserInput;
  const draft = usePendingUserInputDraft({
    environmentId: thread.environmentId,
    activeThreadId: thread.id,
    activePendingUserInput: question,
    supportsQuestionAttachments: false,
  });
  if (requests.pendingApprovals.length === 0 && question === null) {
    const ask = pendingAskText(projection);
    return <BodyText>{ask ?? <T>Open the thread to see what it needs from you.</T>}</BodyText>;
  }
  return (
    // Several questions can be on this page, so none of them takes the number keys.
    <BackgroundThreadContext value={true}>
      {requests.pendingApprovals.map((approval) => (
        <ChildApproval
          key={approval.requestId}
          embedded
          entry={{ thread: threadRef, title: thread.title, approval }}
        />
      ))}
      {question === null ? null : (
        <div data-activity="question" className="-mx-1! border-b-0! py-0!">
          <ComposerPendingUserInputPanel
            pendingUserInputs={requests.pendingUserInputs}
            pillCollapsed={false}
            cwd={thread.worktreePath ?? project?.workspaceRoot}
            threadRef={threadRef}
            disabled={!canOperate}
            respondingRequestIds={
              requests.activePendingIsResponding
                ? [...requests.respondingRequestIds, question.requestId]
                : requests.respondingRequestIds
            }
            answers={draft.activePendingDraftAnswers}
            questionIndex={draft.activePendingQuestionIndex}
            answerField={{
              onChange: requests.onChangeActivePendingUserInputCustomAnswer,
              onPrevious: requests.onPreviousActivePendingUserInputQuestion,
            }}
            onToggleOption={requests.onSelectActivePendingUserInputOption}
            onAdvance={requests.onAdvanceActivePendingUserInputStable}
            onDismiss={(requestId) => void requests.onDismissUserInput(requestId)}
          />
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </BackgroundThreadContext>
  );
}

function FailedBody({ thread }: { thread: Shell }) {
  const markVisited = useMarkThreadVisited();
  return (
    <div className="flex items-end gap-3">
      <p className="line-clamp-3 min-w-0 flex-1 text-sm wrap-anywhere text-destructive-foreground">
        {thread.runtime?.lastError ?? <T>It stopped before it finished.</T>}
      </p>
      <MarkReadButton onClick={() => markVisited(threadRefOf(thread), new Date().toISOString())} />
    </div>
  );
}

function ReplyBody(props: {
  thread: Shell;
  cwd: string | undefined;
  onWriting: (isWriting: boolean) => void;
}) {
  const { thread } = props;
  const gt = useGT();
  const threadRef: ScopedThreadRef = threadRefOf(thread);
  const reply = useQuietThreadProjection(threadRef)?.projection.messages.findLast(
    (message) =>
      message.role === "assistant" && !message.streaming && message.text.trim().length > 0,
  );
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const markVisited = useMarkThreadVisited();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  // The thread's own composer draft, so text typed here is not lost when the page closes.
  const draft = useComposerThreadDraft(threadRef);
  const setPrompt = useComposerDraftStore((store) => store.setPrompt);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Files and quotes in the draft are only visible, and only sent, in the thread itself.
  const draftHasMore = composerDraftHasUserContent({ ...draft, prompt: "" });
  const text = draft.prompt.trim();
  const send = async () => {
    if (sending || !canOperate || text.length === 0) return;
    setSending(true);
    setError(null);
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.id,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
      },
    });
    setSending(false);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const failure = squashAtomCommandFailure(result);
      setError(failure instanceof Error ? failure.message : gt`Failed to send your reply.`);
      return;
    }
    setPrompt(threadRef, "");
    markVisited(threadRef, new Date().toISOString());
    props.onWriting(false);
  };
  return (
    <>
      <div className="max-h-96 min-w-0 overflow-y-auto text-sm">
        {reply ? (
          <ChatMarkdown
            text={reply.text}
            cwd={thread.worktreePath ?? props.cwd}
            threadRef={threadRef}
          />
        ) : (
          <T>Loading the reply…</T>
        )}
      </div>
      <div className="flex items-end gap-2">
        {draftHasMore ? (
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            <T>Your draft for this thread has attachments. Open the thread to send it.</T>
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
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void send();
            }}
          />
        )}
        {draftHasMore || text.length === 0 ? (
          <MarkReadButton
            onClick={() => {
              markVisited(threadRef, new Date().toISOString());
              props.onWriting(false);
            }}
          />
        ) : (
          <Button size="sm" disabled={!canOperate || sending} onClick={() => void send()}>
            <T context="verb, sends a message">Send</T>
          </Button>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

function MarkReadButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick}>
      <T>Mark as read</T>
    </Button>
  );
}

function BodyText({ children }: { children: ReactNode }) {
  return <p className="text-sm wrap-anywhere">{children}</p>;
}

function ErrorText({ children }: { children: string | null }) {
  return children === null ? null : (
    <p role="alert" className="text-xs text-destructive-foreground">
      {children}
    </p>
  );
}
