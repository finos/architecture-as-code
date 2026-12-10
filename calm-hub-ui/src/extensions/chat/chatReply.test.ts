import { describe, expect, it, vi } from 'vitest';
import { ChatStreamEvent, ExtensionService } from '../../service/extension-service.js';
import { streamReply } from './chatReply.js';
import { ChatTurn, MAX_PROPOSALS } from './chatSession.js';

const proposal = { label: 'Draft', resourceType: 'architectures', document: { nodes: [] } };

function replyTo(events: ChatStreamEvent[]): Promise<ChatTurn> {
    let turn: ChatTurn = { id: 'm', attempt: 'a', question: 'q', reply: '', citations: [], status: 'streaming' };
    const service = {
        sendChatMessage: vi.fn(async (_id: string, _entry: string, _request: unknown, onEvent: (e: ChatStreamEvent) => void) => {
            events.forEach(onEvent);
        }),
    } as unknown as ExtensionService;
    return streamReply(service, { extension: 'x', contribution: { id: 'c' } }, { conversationId: 'c', messageId: 'm', messages: [] }, new AbortController(), (change) => {
        // As the chat does: a change reaches only the turn while it streams.
        if (turn.status === 'streaming') turn = change(turn);
    }).then(() => turn);
}

describe('streamReply', () => {
    it('keeps each proposal of a reply and leaves out one that is not a proposal', async () => {
        const turn = await replyTo([
            { name: 'proposal', data: JSON.stringify(proposal) },
            { name: 'proposal', data: JSON.stringify({ ...proposal, resourceType: 'patterns' }) },
            { name: 'proposal', data: 'not json' },
            { name: 'done', data: '{}' },
        ]);
        expect(turn.proposals).toEqual([proposal]);
        expect(turn.status).toBe('done');
    });

    it(`keeps at most ${MAX_PROPOSALS} proposals in one reply`, async () => {
        const events = Array.from({ length: MAX_PROPOSALS + 2 }, (_, at) => ({ name: 'proposal', data: JSON.stringify({ ...proposal, label: `P${at}` }) }));
        const turn = await replyTo([...events, { name: 'done', data: '{}' }]);
        expect(turn.proposals?.map((p) => p.label)).toEqual(Array.from({ length: MAX_PROPOSALS }, (_, at) => `P${at}`));
    });
});
