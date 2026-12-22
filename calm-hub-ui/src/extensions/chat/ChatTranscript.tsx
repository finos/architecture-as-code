import { useRef } from 'react';
import { ExtensionSummary } from '../../model/extensions.js';
import { MarkdownBlock } from '../blocks/MarkdownBlock.js';
import { ScreenLink } from '../ScreenLink.js';
import { ProposalReviewButton } from '../proposals/ProposalReviewButton.js';
import { ChatProviderLabel } from './ChatProviderLabel.js';
import { ChatTurn, contextLabel, isAbsentOpening, ProposalApply, progressOf, savedChange } from './chatSession.js';
import { ExtensionProposal } from '../proposals/proposal.js';
import { sizeText } from '../forms/formRules.js';
import { ChatAnswerText } from './ChatAnswerText.js';
import { useFollowConversation } from './useFollowConversation.js';

interface ChatTranscriptProps {
    turns: ChatTurn[];
    extension: Pick<ExtensionSummary, 'id' | 'name' | 'provider' | 'logo'>;
    onRetry: () => void;
    /** Search already names the first question and the provider above the answer. */
    searchAnswer?: boolean;
    /** The first assistant message of the chat entry. It is not part of the conversation that goes to the provider. */
    opening?: string;
    /** The suggestions of the chat entry. They show until the first message. */
    suggestions?: readonly string[];
    /** Sends a suggestion as the user's message. Without it, no suggestion shows. */
    onSuggestion?: (text: string) => void;
    /** Whether the user still shares the resource, so that a stopped opening can go again. */
    sharing?: boolean;
    /** Undoes a change that Hub applied. Without it, no Undo shows. */
    onUndo?: (attempt: string, index: number) => void;
}

type Applied = Extract<ProposalApply, { kind: 'applied' }>;

/** The last change that Hub applied and that is not undone. Undo is only for it, because a later change saves over it. */
function lastApplied(turns: ChatTurn[]): { attempt: string; index: number } | undefined {
    for (const turn of [...turns].reverse()) {
        const applies = turn.applies ?? [];
        for (let index = applies.length - 1; index >= 0; index--) {
            const state = applies[index];
            if (state?.kind === 'applied') return state.undo?.kind === 'undone' ? undefined : { attempt: turn.attempt, index };
        }
    }
    return undefined;
}

function AppliedChange({
    extension,
    proposal,
    state,
    onUndo,
}: {
    extension: ChatTranscriptProps['extension'];
    proposal: ExtensionProposal;
    state: Applied;
    onUndo?: () => void;
}) {
    const undo = state.undo;
    return (
        <div className="flex flex-col gap-1" data-testid="proposal-applied">
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="wrap-anywhere">
                    {undo?.kind === 'undone' ? (
                        <>Undone. {state.version} is as it was before this change.</>
                    ) : (
                        <>
                            {proposal.label}. Saved as <span className="font-medium">{state.version}</span>
                        </>
                    )}
                </span>
                {onUndo && undo?.kind !== 'undone' && (
                    <button type="button" className="btn btn-xs btn-outline" onClick={onUndo} disabled={undo?.kind === 'undoing'}>
                        {undo?.kind === 'undoing' ? 'Undoing…' : 'Undo'}
                    </button>
                )}
                <ProposalReviewButton extension={extension} proposal={proposal} applied={state} className="btn btn-xs btn-ghost normal-case" />
            </div>
            {undo?.kind === 'failed' && (
                <p role="alert" className="text-sm text-error m-0 wrap-anywhere">
                    Undo failed: {undo.message}
                </p>
            )}
        </div>
    );
}

function Proposal({
    extension,
    proposal,
    state,
    onUndo,
}: {
    extension: ChatTranscriptProps['extension'];
    proposal: ExtensionProposal;
    state?: ProposalApply;
    onUndo?: () => void;
}) {
    if (state?.kind === 'applied') return <AppliedChange extension={extension} proposal={proposal} state={state} onUndo={onUndo} />;
    if (state?.kind === 'applying') {
        return (
            <p className="text-sm text-base-content/70 m-0 flex items-center gap-2">
                <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                <span className="wrap-anywhere">Saving {proposal.label}…</span>
            </p>
        );
    }
    return (
        <div className="flex flex-col items-start gap-1">
            <ProposalReviewButton extension={extension} proposal={proposal} className="btn btn-sm btn-primary normal-case h-auto py-1 text-left wrap-anywhere" />
            {state?.kind === 'not-applied' && <p className="text-xs text-base-content/70 m-0 wrap-anywhere">Not applied: {state.reason}</p>}
        </div>
    );
}

function Suggestions({ suggestions, onSuggestion }: { suggestions: readonly string[]; onSuggestion: (text: string) => void }) {
    return (
        <ul className="flex flex-wrap gap-2 list-none p-0 m-0" aria-label="Suggested replies">
            {suggestions.map((text) => (
                <li key={text}>
                    <button type="button" className="btn btn-sm btn-outline normal-case h-auto py-1 text-left wrap-anywhere" onClick={() => onSuggestion(text)}>
                        {text}
                    </button>
                </li>
            ))}
        </ul>
    );
}

function ReplyStatus({ turn, last, onRetry }: { turn: ChatTurn; last: boolean; onRetry?: () => void }) {
    if (turn.status === 'streaming') {
        return (
            <p className="text-sm text-base-content/60 flex items-center gap-2">
                <span className="loading loading-dots loading-xs" aria-hidden="true" />
                <span className="wrap-anywhere">
                    {progressOf(turn) ?? 'Replying…'}
                </span>
            </p>
        );
    }
    if (turn.status === 'done') return null;
    const text = turn.status === 'stopped' ? 'You stopped this reply.' : `The reply failed: ${turn.error ?? 'unknown error'}`;
    return (
        <div className="flex flex-wrap items-center gap-2 text-sm">
            <span
                role={turn.status === 'failed' ? 'alert' : undefined}
                className={turn.status === 'failed' ? 'text-error' : 'text-base-content/70'}
            >
                {text}
            </span>
            {last && onRetry && (
                <button type="button" className="btn btn-xs btn-outline" onClick={onRetry}>
                    Retry
                </button>
            )}
        </div>
    );
}

/** The questions and replies. A reply shows while it arrives; a stopped or failed reply keeps the part that came. */
export function ChatTranscript({
    turns,
    extension,
    onRetry,
    searchAnswer = false,
    opening,
    suggestions = [],
    onSuggestion,
    sharing = true,
    onUndo,
}: ChatTranscriptProps) {
    const undoable = lastApplied(turns);
    // The route's opening takes the place of the entry's opening, which still shows when the route's opening is absent.
    const routeOpening = turns[0]?.opening && !isAbsentOpening(turns[0]);
    const openingText = routeOpening ? undefined : opening;
    const openingSuggestions = onSuggestion && turns.every(isAbsentOpening) ? suggestions : [];
    const list = useRef<HTMLOListElement>(null);
    // The search page shows results above the answer, so it keeps its own scroll position.
    useFollowConversation(list, turns, !searchAnswer);
    return (
        <ol ref={list} className="flex flex-col gap-4 list-none p-0 m-0" aria-label="Conversation">
            {(openingText || openingSuggestions.length > 0) && (
                <li className="flex flex-col gap-3">
                    <article className="rounded-xl border border-base-300 bg-base-100 px-4 py-3 flex flex-col gap-2" data-testid="chat-opening">
                        <p className="text-xs m-0 text-base-content/70">
                            <ChatProviderLabel extension={extension} />
                        </p>
                        {openingText && <p className="whitespace-pre-wrap wrap-anywhere m-0">{openingText}</p>}
                        {openingSuggestions.length > 0 && <Suggestions suggestions={openingSuggestions} onSuggestion={onSuggestion!} />}
                    </article>
                </li>
            )}
            {turns.map((turn, index) => isAbsentOpening(turn) ? null : (
                <li key={turn.id} className="flex flex-col gap-3">
                    {!turn.opening && (!searchAnswer || index > 0) && (
                        <div className="self-end max-w-[85%] rounded-2xl bg-primary/10 px-4 py-2" data-testid="chat-question">
                            <p className="whitespace-pre-wrap wrap-anywhere m-0">{turn.question}</p>
                            {turn.attachments?.length ? (
                                <ul className="list-none p-0 mt-1 mb-0 text-xs text-base-content/60" aria-label="Attached files">
                                    {turn.attachments.map((file, at) => (
                                        <li key={at} className="wrap-anywhere">
                                            {file.name} ({sizeText(file.size)})
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                            {turn.context && (
                                <p className="text-xs text-base-content/60 mt-1 mb-0 wrap-anywhere">
                                    Shared: {contextLabel(turn.context)}
                                    {turn.context.selectedElement && <> · {turn.context.selectedElement}</>}
                                </p>
                            )}
                        </div>
                    )}
                    <article
                        className={
                            searchAnswer
                                ? 'min-w-0 flex flex-col gap-2'
                                : 'rounded-xl border border-base-300 bg-base-100 px-4 py-3 flex flex-col gap-2'
                        }
                        aria-busy={turn.status === 'streaming'}
                        data-testid="chat-reply"
                        data-status={turn.status}
                    >
                        {!searchAnswer && (
                            <p className="text-xs m-0 text-base-content/70">
                                <ChatProviderLabel extension={extension} />
                            </p>
                        )}
                        {turn.reply &&
                            (searchAnswer ? <ChatAnswerText text={turn.reply} /> : <MarkdownBlock text={turn.reply} headingLevel={2} />)}
                        {turn.proposals?.length ? (
                            <ul className="flex flex-col gap-2 list-none p-0 m-0" aria-label="Proposals">
                                {turn.proposals.map((proposal, at) => (
                                    <li key={at}>
                                        <Proposal
                                            extension={extension}
                                            proposal={proposal}
                                            state={turn.applies?.[at]}
                                            onUndo={
                                                onUndo && undoable?.attempt === turn.attempt && undoable.index === at
                                                    ? () => onUndo(turn.attempt, at)
                                                    : undefined
                                            }
                                        />
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                        {turn.citations.length > 0 && (
                            <ul className="flex flex-wrap gap-2 list-none p-0 m-0" aria-label="Sources">
                                {turn.citations.map((citation, at) => (
                                    <li key={at}>
                                        <ScreenLink link={citation} className="btn btn-sm btn-outline normal-case" />
                                    </li>
                                ))}
                            </ul>
                        )}
                        <ReplyStatus turn={turn} last={index === turns.length - 1} onRetry={(turn.opening && !sharing) || savedChange(turn) ? undefined : onRetry} />
                        {onSuggestion && turn.status === 'done' && index === turns.length - 1 && turn.suggestions?.length ? (
                            <Suggestions suggestions={turn.suggestions} onSuggestion={onSuggestion} />
                        ) : null}
                    </article>
                </li>
            ))}
        </ol>
    );
}
