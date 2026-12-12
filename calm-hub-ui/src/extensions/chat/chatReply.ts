import { ChatRequest } from '../../model/extensions.js';
import { ChatCallError, ExtensionService } from '../../service/extension-service.js';
import { parseProposalEvent } from '../proposals/proposal.js';
import { ChatTurn, eventText, MAX_CITATIONS, MAX_PROPOSALS, parseCitation, parseStatus, parseSuggestions } from './chatSession.js';

/**
 * Streams one reply into its turn. `update` must change only the streaming turn of this attempt. A terminal event ends
 * the request, so the stream does not stay open and hold a stream slot in Hub. Settles when the reply ends, with true
 * when Hub refused the request as too large (413), so the caller can give the message's files back to the draft.
 */
export function streamReply(
    service: ExtensionService,
    provider: { extension: string; contribution: { id: string } },
    request: ChatRequest,
    controller: AbortController,
    update: (change: (turn: ChatTurn) => ChatTurn) => void
): Promise<boolean> {
    const finish = (change: (t: ChatTurn) => ChatTurn) => {
        update(change);
        controller.abort();
    };
    return service
        .sendChatMessage(
            provider.extension,
            provider.contribution.id,
            request,
            (event) => {
                if (controller.signal.aborted) return;
                if (event.name === 'delta') {
                    const text = eventText(event.data, 'text');
                    if (text) update((t) => ({ ...t, reply: t.reply + text, progress: undefined }));
                } else if (event.name === 'citation') {
                    const citation = parseCitation(event.data);
                    if (citation)
                        update((t) =>
                            t.citations.length >= MAX_CITATIONS || t.citations.some((c) => JSON.stringify(c) === JSON.stringify(citation))
                                ? t
                                : { ...t, citations: [...t.citations, citation] }
                        );
                } else if (event.name === 'proposal') {
                    const proposal = parseProposalEvent(event.data);
                    if (proposal)
                        update((t) =>
                            (t.proposals?.length ?? 0) >= MAX_PROPOSALS ? t : { ...t, proposals: [...(t.proposals ?? []), proposal] }
                        );
                } else if (event.name === 'suggestions') {
                    const suggestions = parseSuggestions(event.data);
                    if (suggestions) update((t) => ({ ...t, suggestions }));
                } else if (event.name === 'status') {
                    const progress = parseStatus(event.data);
                    // An empty delta is not an answer, so a status can still show until the reply has text.
                    if (progress) update((t) => (t.reply ? t : { ...t, progress }));
                } else if (event.name === 'done') {
                    finish((t) => ({ ...t, status: 'done' }));
                } else if (event.name === 'error') {
                    const message = eventText(event.data, 'message') ?? 'The chat provider failed';
                    finish((t) => ({ ...t, status: 'failed', error: message }));
                }
            },
            controller.signal
        )
        .then(() => {
            update((t) => ({ ...t, status: 'failed', error: 'The reply ended before it was complete' }));
            return false;
        })
        .catch((error: unknown) => {
            if (controller.signal.aborted) {
                update((t) => ({ ...t, status: 'stopped' }));
                return false;
            }
            const message = error instanceof ChatCallError ? error.message : 'The reply could not be read';
            update((t) => ({ ...t, status: 'failed', error: message }));
            return error instanceof ChatCallError && error.status === 413;
        });
}
