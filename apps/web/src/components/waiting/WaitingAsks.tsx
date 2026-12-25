import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { waitsOnlyOnUserAction } from "@t3tools/client-runtime/state/thread-status";
import { AuthOrchestrationOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, Var } from "gt-react";
import { useRef, useState, type ReactNode } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import {
  useChildThreadInputs,
  useProject,
  useQuietThreadProjection,
  useQuietThreadVisibleTurnItems,
  useThreadError,
} from "../../state/entities";
import { useEnvironment } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { cn } from "../../lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { BackgroundThreadContext } from "../chat/backgroundThread";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { ChildApproval } from "../chat/ChildThreadApprovals";
import { ComposerPendingUserInputPanel } from "../chat/ComposerPendingUserInputPanel";
import {
  composerThreadRequest,
  ComposerThreadRequestView,
  useComposerThreadRequestAnswerable,
} from "../chat/ComposerThreadRequest";
import {
  usePendingThreadRequests,
  usePendingUserInputDraft,
} from "../chat/usePendingThreadRequests";
import { pendingAskText } from "../sidebar/useThreadAsk";
import { planIsReady } from "./waitingThreads";

type Shell = EnvironmentThreadShell;

export const threadRefOf = (thread: Shell) => scopeThreadRef(thread.environmentId, thread.id);

const LIVE_STATUSES: ReadonlySet<string> = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);
export const isLive = (thread: Shell) => LIVE_STATUSES.has(thread.runtime?.status ?? "");

/** Everything the thread and the subagents under it ask, each answered in the thread that asks. */
export function WaitingAsks({ thread }: { thread: Shell }) {
  const children = useChildThreadInputs(
    thread.pendingSubagentRequest === null ? null : threadRefOf(thread),
  );
  // A coordinator at work answers its subagents' questions itself; their approvals it cannot.
  const forUser = children.filter(
    (child) =>
      !isLive(thread) ||
      child.hasPendingApprovals ||
      child.source.pendingRuntimeRequest?.userOnly === true ||
      waitsOnlyOnUserAction(child),
  );
  const asking = forUser.length > 0 ? forUser : children;
  const asksItself =
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    (thread.pendingGuestMessageCount ?? 0) > 0 ||
    asking.length === 0;
  return (
    <>
      {asksItself ? <Asks thread={thread} /> : null}
      {asking.map((child, index) => (
        <div
          key={scopedThreadKey(threadRefOf(child))}
          className={cn(
            "flex min-w-0 flex-col items-start gap-1.5",
            (asksItself || index > 0) && "mt-1 border-t border-border/40 pt-3",
          )}
        >
          <Link
            to="/$environmentId/$threadId"
            params={buildThreadRouteParams(threadRefOf(child))}
            className="max-w-full truncate rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <T>
              Asked by <Var>{child.title}</Var>
            </T>
          </Link>
          <div className="flex w-full min-w-0 flex-col gap-2">
            <Asks thread={child} />
          </div>
        </div>
      ))}
    </>
  );
}

function Asks({ thread }: { thread: Shell }) {
  const threadRef = threadRefOf(thread);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  return projection === null ? (
    <LoadingText threadRef={threadRef} />
  ) : (
    <Requests thread={thread} projection={projection} />
  );
}

export function LoadingText({ threadRef }: { threadRef: ScopedThreadRef }) {
  const error = useThreadError(threadRef);
  const environment = useEnvironment(threadRef.environmentId);
  if (error !== null) return <ErrorText>{error}</ErrorText>;
  return (
    <BodyText>
      {environment !== null && environment.connection.phase !== "connected" ? (
        <T>
          This loads once <Var>{environment.label}</Var> is connected.
        </T>
      ) : (
        <T>Loading…</T>
      )}
    </BodyText>
  );
}

function Requests({ thread, projection }: { thread: Shell; projection: ThreadStructure }) {
  const threadRef = threadRefOf(thread);
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const canAnswer = useComposerThreadRequestAnswerable(thread.environmentId);
  const project = useProject(scopeProjectRef(thread.environmentId, thread.projectId));
  const cards = useQuietThreadVisibleTurnItems(threadRef)
    .flatMap((row) => composerThreadRequest(row) ?? [])
    .filter(canAnswer);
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
  const answerHasFiles = Object.values(draft.activePendingDraftAnswers).some(
    (answer) => (answer.attachmentCount ?? 0) > 0,
  );
  if (requests.pendingApprovals.length === 0 && question === null && cards.length === 0) {
    return <AskText thread={thread} projection={projection} />;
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
      {cards.map((request) => (
        <div key={request.key} data-activity="question" className="-mx-1! border-b-0! py-0!">
          <ComposerThreadRequestView request={request} environmentId={thread.environmentId} />
        </div>
      ))}
      {!canOperate ? (
        <NoteText>
          <T>You can only view threads on this machine.</T>
        </NoteText>
      ) : question?.responseCapability === "not_resumable" ? (
        <NoteText>
          <T>The agent that asked is gone. Send it a message in the thread to go on.</T>
        </NoteText>
      ) : answerHasFiles ? (
        <NoteText>
          <T>Your answer has files attached. Open the thread to send it.</T>
        </NoteText>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </BackgroundThreadContext>
  );
}

/** An ask with nothing to press here: it is dealt with in the thread or outside the app. */
function AskText({ thread, projection }: { thread: Shell; projection: ThreadStructure }) {
  const ask = pendingAskText(projection);
  const action = (thread.pendingBackgroundTasks ?? []).find(
    (task) => task.needsUserAction === true,
  )?.description;
  return (
    <BodyText>
      {ask !== null ? (
        ask
      ) : action ? (
        <T>
          It waits for you to finish this: <Var>{action}</Var>
        </T>
      ) : (thread.pendingGuestMessageCount ?? 0) > 0 ? (
        <T>A guest wrote a message. Open the thread to send it or dismiss it.</T>
      ) : planIsReady(thread) ? (
        <T>Its plan is ready. Open the thread to go ahead with it or change it.</T>
      ) : (
        <T>Open the thread to see what it needs from you.</T>
      )}
    </BodyText>
  );
}

export function BodyText({ children }: { children: ReactNode }) {
  return <p className="text-sm wrap-anywhere">{children}</p>;
}

export function NoteText({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

export function ErrorText({ children }: { children: string | null }) {
  return children === null ? null : (
    <p role="alert" className="text-xs text-destructive-foreground">
      {children}
    </p>
  );
}
