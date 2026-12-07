import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ChatTranscript } from './ChatTranscript.js';
import { ChatTurn } from './chatSession.js';

const extension = { id: 'knowledge', name: 'Knowledge' };

const turn = (id: string, reply: string, status: ChatTurn['status'] = 'done'): ChatTurn => ({
    id,
    attempt: id,
    question: `Question ${id}`,
    reply,
    citations: [],
    status,
});

/**
 * jsdom has no layout, so the box that holds the conversation gets a model of one: a 300 px window on content of
 * `content.height`, with the scroll position clamped as a browser clamps it.
 */
function renderInBox(turns: ChatTurn[], searchAnswer = false) {
    const content = { height: 1000 };
    let top = 0;
    const tree = (shown: ChatTurn[]) => (
        <MemoryRouter>
            <div data-testid="box" style={{ overflowY: 'auto' }}>
                <ChatTranscript turns={shown} extension={extension} onRetry={() => {}} searchAnswer={searchAnswer} />
            </div>
        </MemoryRouter>
    );
    const view = render(tree([]));
    const box = screen.getByTestId('box');
    Object.defineProperties(box, {
        scrollHeight: { get: () => content.height },
        clientHeight: { get: () => 300 },
        scrollTop: { get: () => top, set: (value: number) => void (top = Math.max(0, Math.min(value, content.height - 300))) },
    });
    view.rerender(tree(turns));
    const show = (next: ChatTurn[], height: number) => {
        content.height = height;
        view.rerender(tree(next));
    };
    const scrollTo = (value: number) => {
        box.scrollTop = value;
        fireEvent.scroll(box);
    };
    return { box, show, scrollTo };
}

describe('ChatTranscript scrolling', () => {
    it('follows a reply as it arrives while the reader is at the end', () => {
        const { box, show } = renderInBox([turn('1', 'First answer')]);
        expect(box.scrollTop).toBe(700);

        show([turn('1', 'First answer'), turn('2', 'Part', 'streaming')], 1400);
        expect(box.scrollTop).toBe(1100);
        show([turn('1', 'First answer'), turn('2', 'Part of a longer reply', 'streaming')], 1800);
        expect(box.scrollTop).toBe(1500);
    });

    it('leaves a reader who scrolled up where they are, and goes to the end when they send', () => {
        const { box, show, scrollTo } = renderInBox([turn('1', 'First answer'), turn('2', 'Part', 'streaming')]);
        scrollTo(200);

        show([turn('1', 'First answer'), turn('2', 'Part of a longer reply', 'streaming')], 1400);
        expect(box.scrollTop).toBe(200);
        show([turn('1', 'First answer'), turn('2', 'Part of a longer reply', 'done')], 1500);
        expect(box.scrollTop).toBe(200);

        show([turn('1', 'First answer'), turn('2', 'Part of a longer reply'), turn('3', '', 'streaming')], 1600);
        expect(box.scrollTop).toBe(1300);
    });

    it('follows again when the reader scrolls back to the end', () => {
        const { box, show, scrollTo } = renderInBox([turn('1', 'Part', 'streaming')]);
        scrollTo(100);
        show([turn('1', 'Part of a reply', 'streaming')], 1200);
        expect(box.scrollTop).toBe(100);

        // Within a rounding of the end counts as the end.
        scrollTo(890);
        show([turn('1', 'Part of a longer reply', 'streaming')], 1500);
        expect(box.scrollTop).toBe(1200);
    });

    it('keeps the scroll position of the search page', () => {
        const { box, show } = renderInBox([turn('1', 'Part', 'streaming')], true);
        show([turn('1', 'Part of a reply', 'streaming'), turn('2', '', 'streaming')], 1400);
        expect(box.scrollTop).toBe(0);
    });
});
