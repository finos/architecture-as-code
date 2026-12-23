import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SlotHostContext } from '../slotActivity.js';
import { ChatTranscript } from './ChatTranscript.js';
import { ChatTurn } from './chatSession.js';

const extension = { id: 'knowledge', name: 'Knowledge' };

const turn = (id: string, reply: string, status: ChatTurn['status'] = 'done', attempt = id): ChatTurn => ({
    id,
    attempt,
    question: `Question ${id}`,
    reply,
    citations: [],
    status,
});

interface Shown {
    turns: ChatTurn[];
    opening?: string;
    host?: string;
}

/**
 * jsdom has no layout, so the box that holds the conversation gets a model of one from its first render: a 300 px
 * window on content of `height`, with the scroll position clamped as a browser clamps it.
 */
function renderInBox(first: Shown, { height = 1000, searchAnswer = false } = {}) {
    const layout = { height, top: 0 };
    const isBox = (element: Element) => element instanceof HTMLElement && element.dataset.testid === 'box';
    const clamp = (value: number) => Math.max(0, Math.min(value, layout.height - 300));
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return isBox(this) ? layout.height : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return isBox(this) ? 300 : 0;
    });
    vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
        return isBox(this) ? layout.top : 0;
    });
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (this: Element, value: number) {
        if (isBox(this)) layout.top = clamp(value);
    });

    const tree = ({ turns, opening, host = 'side panel' }: Shown) => (
        <MemoryRouter>
            <SlotHostContext.Provider value={host}>
                <div data-testid="box" style={{ overflowY: 'auto' }}>
                    <ChatTranscript
                        turns={turns}
                        extension={extension}
                        onRetry={() => {}}
                        searchAnswer={searchAnswer}
                        opening={opening}
                        onSuggestion={() => {}}
                    />
                </div>
            </SlotHostContext.Provider>
        </MemoryRouter>
    );
    const view = render(tree(first));
    const box = screen.getByTestId('box');
    const show = (next: Shown, height: number) => {
        layout.height = height;
        view.rerender(tree(next));
    };
    const scrollTo = (value: number) => {
        box.scrollTop = value;
        fireEvent.scroll(box);
    };
    // A move to another element starts the box at the top, with no scroll event.
    const moveHost = () => void (layout.top = 0);
    // Content that gets shorter with no render of the transcript: the browser clamps the position and fires a scroll.
    const shrink = (to: number) => {
        layout.height = to;
        scrollTo(layout.top);
    };
    return { box, show, scrollTo, moveHost, shrink };
}

afterEach(() => vi.restoreAllMocks());

describe('ChatTranscript scrolling', () => {
    it('opens an existing conversation at its end', () => {
        const { box } = renderInBox({ turns: [turn('1', 'First answer'), turn('2', 'Second answer')] });
        expect(box.scrollTop).toBe(700);
    });

    it('follows a reply as it arrives while the reader is at the end', () => {
        const { box, show } = renderInBox({ turns: [turn('1', 'First answer')] });
        show({ turns: [turn('1', 'First answer'), turn('2', 'Part', 'streaming')] }, 1400);
        expect(box.scrollTop).toBe(1100);
        show({ turns: [turn('1', 'First answer'), turn('2', 'Part of a longer reply', 'streaming')] }, 1800);
        expect(box.scrollTop).toBe(1500);
    });

    it('leaves a reader who scrolled up where they are, and goes to the end when they send', () => {
        const { box, show, scrollTo } = renderInBox({ turns: [turn('1', 'First answer'), turn('2', 'Part', 'streaming')] });
        scrollTo(200);

        show({ turns: [turn('1', 'First answer'), turn('2', 'Part of a longer reply', 'streaming')] }, 1400);
        expect(box.scrollTop).toBe(200);
        show({ turns: [turn('1', 'First answer'), turn('2', 'Part of a longer reply', 'done')] }, 1500);
        expect(box.scrollTop).toBe(200);

        show({ turns: [turn('1', 'First answer'), turn('2', 'Part of a longer reply'), turn('3', '', 'streaming')] }, 1600);
        expect(box.scrollTop).toBe(1300);
    });

    it('goes to the end on Retry, also for a reader who scrolled up', () => {
        const { box, show, scrollTo } = renderInBox({ turns: [turn('1', 'First answer'), turn('2', '', 'failed')] }, { height: 1400 });
        scrollTo(400);
        show({ turns: [turn('1', 'First answer'), turn('2', '', 'streaming', 'retry')] }, 1400);
        expect(box.scrollTop).toBe(1100);
        show({ turns: [turn('1', 'First answer'), turn('2', 'The reply', 'streaming', 'retry')] }, 1800);
        expect(box.scrollTop).toBe(1500);
    });

    it('stops following after a small scroll up near the end', () => {
        const { box, show, scrollTo } = renderInBox({ turns: [turn('1', 'Part', 'streaming')] });
        scrollTo(680);
        show({ turns: [turn('1', 'Part of a reply', 'streaming')] }, 1200);
        expect(box.scrollTop).toBe(680);
    });

    it('keeps following when shorter content moves the position up', () => {
        const { box, show, shrink } = renderInBox({ turns: [turn('1', 'Part', 'streaming')] });
        shrink(800);
        expect(box.scrollTop).toBe(500);
        show({ turns: [turn('1', 'Part of a reply', 'streaming')] }, 1200);
        expect(box.scrollTop).toBe(900);
    });

    it('follows again when the reader scrolls back to the end', () => {
        const { box, show, scrollTo } = renderInBox({ turns: [turn('1', 'Part', 'streaming')] });
        scrollTo(100);
        show({ turns: [turn('1', 'Part of a reply', 'streaming')] }, 1200);
        expect(box.scrollTop).toBe(100);

        // Within a rounding of the end counts as the end.
        scrollTo(890);
        show({ turns: [turn('1', 'Part of a longer reply', 'streaming')] }, 1500);
        expect(box.scrollTop).toBe(1200);
    });

    it('keeps the end in view when the inspector moves to another host, and leaves a reader who scrolled up', () => {
        const turns = [turn('1', 'First answer'), turn('2', 'Second answer')];
        const { box, show, moveHost, scrollTo } = renderInBox({ turns });
        moveHost();
        show({ turns, host: 'dialog' }, 1000);
        expect(box.scrollTop).toBe(700);

        scrollTo(100);
        moveHost();
        show({ turns, host: 'side panel' }, 1000);
        expect(box.scrollTop).toBe(0);
    });

    it('follows a longer opening with the same turns', () => {
        const turns: ChatTurn[] = [];
        const { box, show } = renderInBox({ turns, opening: 'Hello.' }, { height: 300 });
        show({ turns, opening: 'Hello. A much longer opening from the service.' }, 900);
        expect(box.scrollTop).toBe(600);
    });

    it('keeps the scroll position of the search page', () => {
        const { box, show } = renderInBox({ turns: [turn('1', 'Part', 'streaming')] }, { searchAnswer: true });
        show({ turns: [turn('1', 'Part of a reply', 'streaming'), turn('2', '', 'streaming')] }, 1400);
        expect(box.scrollTop).toBe(0);
    });
    it('shows a Review link for each proposal of a reply', () => {
        render(
            <MemoryRouter>
                <ChatTranscript
                    turns={[{ ...turn('1', 'Here is a draft.'), proposals: [{ label: 'Payments draft', resourceType: 'architectures', document: {} }] }]}
                    extension={extension}
                    onRetry={() => {}}
                />
            </MemoryRouter>
        );
        expect(screen.getByRole('list', { name: 'Proposals' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Review: Payments draft' })).toBeInTheDocument();
    });

    it('offers no Retry for a stopped reply that Hub saved a change of', () => {
        const proposals = [{ label: 'Add node x', resourceType: 'architectures', document: {} }];
        const shown = (applies: ChatTurn['applies']) => (
            <MemoryRouter>
                <ChatTranscript turns={[{ ...turn('1', 'Part', 'stopped'), proposals, applies }]} extension={extension} onRetry={() => {}} />
            </MemoryRouter>
        );
        const { rerender } = render(shown([{ kind: 'not-applied', reason: 'Apply changes is off.' }]));
        expect(screen.getByRole('button', { name: /Retry/ })).toBeInTheDocument();

        rerender(shown([{ kind: 'applied', version: '1.1.0-SNAPSHOT', base: '1.0.0', before: {} }]));
        expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
        rerender(shown([{ kind: 'applying' }]));
        expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
    });
});
