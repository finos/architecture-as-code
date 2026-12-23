import { useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { EXACT_VERSION_PARAM } from '../../hub/components/diagram-section/tabs/diagramTabRegistry.js';
import { resourcePath } from '../../hub/routes.js';
import { carryReturnPoints } from '../../navigation/returnPoints.js';
import { ChatAttachment, ExtensionContext } from '../../model/extensions.js';
import { useChatProvider, useExtensions, useExtensionService } from '../ExtensionsContext.js';
import { ChatComposer } from './ChatComposer.js';
import { chatContextOf } from './ChatEntryLink.js';
import { chatPaneKey, ChatPanesContext } from './chatPanes.js';
import { ChatProviderLabel } from './ChatProviderLabel.js';
import { chatAttachments, chatOpening, isAbsentOpening, replyAnnouncement, savingChange, sharedHubData } from './chatSession.js';
import { ChatTranscript } from './ChatTranscript.js';

/**
 * The operator's chat beside a resource, in the inspector. It shares the resource on show and the selected node until
 * the user turns sharing off. Each resource version has its own conversation, in memory only; a change of selected node
 * changes only the context of the next message.
 */
export function ChatPane({ context }: { context: ExtensionContext }) {
    const panes = useContext(ChatPanesContext);
    const chat = useChatProvider();
    const extension = useExtensions().find((entry) => entry.id === chat?.extension);
    const service = useExtensionService();
    const offered = chatContextOf(context);
    const key = chat && offered ? chatPaneKey(chat, offered) : undefined;
    const pane = useSyncExternalStore(
        panes?.subscribe ?? noSubscription,
        () => panes?.get(key) ?? noPane
    );
    const target = useMemo(() => (chat ? { service, provider: chat } : undefined), [chat, service]);
    // Only the version on show when the user picks the chat gets the route's opening, so moving to another version sends
    // nothing until the user asks. A version reached by moving shows the entry's opening.
    const openWith =
        chat?.contribution.opensConversation === true && key !== undefined && !!panes?.opensFor(key) && pane.share && pane.turns.length === 0 && offered
            ? JSON.stringify(offered)
            : undefined;
    useEffect(() => {
        if (panes && key && target && openWith) panes.open(key, target, JSON.parse(openWith));
    }, [panes, key, target, openWith]);
    // The page opens each version that Hub saves for this conversation, with the same lens and node. The same path
    // loads the version again.
    const navigate = useNavigate();
    const { pathname, search, state } = useLocation();
    const shown = offered && JSON.stringify([offered.namespace, offered.resourceType, offered.resourceId]);
    useEffect(() => {
        if (!panes || !key || !shown) return;
        const [namespace, type, id] = JSON.parse(shown) as string[];
        return panes.follow(key, (version) => {
            const query = new URLSearchParams(search);
            query.set(EXACT_VERSION_PARAM, '1');
            const to = resourcePath({ namespace, type, id, version });
            // The same page at another version, so the return points stay.
            navigate({ pathname: to, search: `?${query}` }, { replace: to === pathname, state: carryReturnPoints(state) });
        });
    }, [panes, key, shown, navigate, pathname, search, state]);
    if (!panes || !chat || !extension || !offered || !key || !target) return null;

    const name = extension.name || extension.id;
    const hubData = sharedHubData(extension, chat.contribution);
    const opening = chatOpening(chat.contribution);
    const busy = pane.turns.some((turn) => turn.status === 'streaming') || savingChange(pane.turns);
    const send = (question: string, files?: ChatAttachment[]) => panes.send(key, target, question, pane.share ? offered : undefined, files);
    const announcement = replyAnnouncement(pane.turns.at(-1), name);
    return (
        <div className="p-4 flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-sm text-base-content/70 m-0 min-w-0">
                    <ChatProviderLabel extension={extension} prefix="Messages go to" />
                </p>
                <button
                    type="button"
                    className="btn btn-outline btn-xs"
                    onClick={() => panes.newConversation(key)}
                    disabled={pane.turns.length === 0 && !pane.draft && pane.files.length === 0}
                >
                    New conversation
                </button>
            </div>
            {(pane.turns.length > 0 || opening.opening || opening.suggestions.length > 0) && (
                <ChatTranscript
                    turns={pane.turns}
                    extension={extension}
                    onRetry={() => panes.retry(key, target)}
                    opening={opening.opening}
                    suggestions={opening.suggestions}
                    onSuggestion={send}
                    sharing={pane.share}
                    onUndo={(attempt, index) => panes.undo(key, target, attempt, index)}
                />
            )}
            <div className="sr-only" role="status" aria-live="polite">
                {announcement}
            </div>
            <ChatComposer
                title={chat.contribution.title}
                providerName={name}
                question={pane.draft}
                onQuestionChange={(text) => panes.setDraft(key, text)}
                busy={busy}
                offeredContext={offered}
                shareContext={pane.share}
                onShareContext={(share) => panes.setShare(share)}
                applyChanges={chat.applyProposals === 'snapshot' ? pane.apply : undefined}
                onApplyChanges={(apply) => panes.setApply(key, apply)}
                onSend={send}
                onStop={() => panes.stop(key)}
                attachments={chatAttachments(chat.contribution)}
                files={pane.files}
                onFilesChange={(files) => panes.setFiles(key, files)}
                followUp={pane.turns.some((turn) => !isAbsentOpening(turn))}
            />
            <p className="text-xs text-base-content/60 m-0">
                CALM Hub sends {name} your messages in this conversation and, while Share is on, this version and the selected node
                {hubData ? `, with ${hubData}` : ''}.
                The conversation stays in this browser tab until you start a new one or reload the page. {name} may keep messages under
                its own retention policy.
            </p>
        </div>
    );
}

const noSubscription = () => () => {};
const noPane = { turns: [], draft: '', files: [], share: false, apply: false };
