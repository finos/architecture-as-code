import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalmNodeSchema } from '@finos/calm-models/types';
import type { Data } from '../../model/calm.js';
import { ExtensionService } from '../../service/extension-service.js';
import { DiagramInspector } from '../../hub/components/inspector/DiagramInspector.js';
import type { InspectorTab } from '../../hub/components/inspector/inspectorIds.js';
import { ExtensionsProvider } from '../ExtensionsContext.js';
import { ChatSessionProvider } from './ChatSessionContext.js';
import { startMswServer } from '../../test-support/msw-server.js';

vi.mock('../../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({ Authorization: 'Bearer test' }) }));

const knowledge = {
    id: 'knowledge',
    name: 'Knowledge',
    hubApi: 0,
    routes: [{ id: 'chat', method: 'POST', path: '/chat', scope: 'authenticated', readOnly: true }],
    contributes: {
        chat: [{ id: 'atlas', title: 'Ask Atlas', route: 'chat', opening: 'I can explain this architecture.', suggestions: ['What does it do?'] }],
    },
};

interface Call {
    body: { conversationId: string; messages: unknown[]; context?: Record<string, unknown> };
    send: (event: string, data: object) => void;
}
let calls: Call[];
const encoder = new TextEncoder();
const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
    init!.signal!.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
    calls.push({
        body: JSON.parse(String(init!.body)),
        send: (event, data) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
    });
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
});

const { server } = startMswServer();

const opener = {
    ...knowledge,
    contributes: { chat: [{ ...knowledge.contributes.chat[0], opensConversation: true }] },
};

let applyProposals: 'snapshot' | undefined;

function service(extension: typeof knowledge = knowledge) {
    server.use(http.get('/api/calm/extensions', () =>
        HttpResponse.json({ values: [extension], chat: { extension: 'knowledge', contribution: 'atlas', applyProposals } })));
    return new ExtensionService(axios.create(), fetchFn as unknown as typeof fetch);
}

const node = (id: string) => ({ 'unique-id': id, name: id, 'node-type': 'service' }) as CalmNodeSchema;

// Holds the tab as Hub does, also while the inspector is unmounted. The test changes the selection and the version.
function Inspector({ selected, version, mounted }: { selected?: string; version: string; mounted: boolean }) {
    const [tab, setTab] = useState<InspectorTab>('details');
    const [viewIds, setViewIds] = useState<ReadonlyMap<string, string>>(new Map());
    if (!mounted) return null;
    const data = { id: 'trading', version, calmType: 'Architectures', name: 'finos', data: { nodes: [] } } as unknown as Data;
    return (
        <DiagramInspector
            data={data}
            selected={selected ? node(selected) : undefined}
            context={{
                namespace: 'finos',
                resource: 'architectures/trading',
                resourceType: 'architectures',
                resourceId: 'trading',
                version,
                selectedElement: selected,
            }}
            open
            tab={tab}
            focusOnOpen={false}
            onFocused={() => {}}
            onSelectTab={setTab}
            onClose={() => {}}
            onClearSelection={() => {}}
            viewIds={viewIds}
            onViewIdsChange={setViewIds}
        />
    );
}

function Location() {
    const { pathname, search } = useLocation();
    return <output data-testid="location">{pathname + search}</output>;
}

let show: (selected: string | undefined, version?: string, mounted?: boolean) => void;

function renderPane(url = '/finos/architectures/trading/1.0.0', extension = knowledge) {
    const svc = service(extension);
    const tree = (selected: string | undefined, version: string, mounted = true) => (
        <ExtensionsProvider service={svc}>
            <ChatSessionProvider>
                <MemoryRouter initialEntries={[url]}>
                    <Inspector selected={selected} version={version} mounted={mounted} />
                    <Location />
                </MemoryRouter>
            </ChatSessionProvider>
        </ExtensionsProvider>
    );
    const view = render(tree(undefined, '1.0.0'));
    show = (selected, version = '1.0.0', mounted = true) => view.rerender(tree(selected, version, mounted));
    return svc;
}

async function openChat() {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Inspector view:/ }));
    const items = screen.getAllByRole('menuitemradio').map((item) => item.textContent);
    expect(items.slice(0, 2)).toEqual(['Details', 'Ask Atlas']);
    await user.click(screen.getByRole('menuitemradio', { name: 'Ask Atlas' }));
    return user;
}

async function ask(user: ReturnType<typeof userEvent.setup>, question: string) {
    const count = calls.length;
    await user.type(screen.getByLabelText('Message to Ask Atlas'), `${question}{Enter}`);
    await waitFor(() => expect(calls).toHaveLength(count + 1));
    return calls[count];
}

beforeEach(() => {
    calls = [];
    applyProposals = undefined;
    fetchFn.mockClear();
});

describe('ChatPane in the inspector', () => {
    it.each([
        ['lists the chat', HttpResponse.json({ chats: ['atlas'] }), ['Details', 'Ask Atlas']],
        ['lists another chat', HttpResponse.json({ chats: ['other'], screens: ['atlas'] }), ['Details']],
        ['fails', new HttpResponse(null, { status: 503 }), ['Details']],
        ['still loads', undefined, ['Details']],
    ])('offers a chat with availability caller only when the menu route reply %s', async (_case, reply, items) => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        let asked = false;
        // Without a reply the request stays open, so the chat stays loading.
        server.use(http.get('/api/calm/extensions/knowledge/api/menu', () => {
            asked = true;
            return reply ?? new Promise<Response>(() => {});
        }));
        const svc = renderPane('/finos/architectures/trading/1.0.0', {
            ...knowledge,
            menuRoute: 'menu',
            routes: [...knowledge.routes, { id: 'menu', method: 'GET', path: '/menu', scope: 'authenticated', readOnly: true }],
            contributes: { chat: [{ ...knowledge.contributes.chat[0], availability: 'caller' }] },
        } as typeof knowledge);
        await waitFor(() => expect(asked).toBe(true));
        const settled = () => svc.callerMenus().has('knowledge') || svc.callerMenuFailures().has('knowledge');
        await waitFor(() => expect(settled()).toBe(reply !== undefined));
        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: /^Inspector view:/ }));
        expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent).slice(0, 2)).toEqual(items);
    });

    it('names what it shares and the recipient, and sends the resource and the selected node in one conversation', async () => {
        renderPane();
        const user = await openChat();
        const pane = screen.getByRole('region', { name: 'Ask Atlas' });
        expect(within(pane).getByTestId('chat-opening')).toHaveTextContent('I can explain this architecture.');
        expect(within(pane).getByRole('checkbox')).toBeChecked();
        expect(within(pane).getByRole('checkbox').closest('label')).toHaveTextContent(
            'Share finos / architectures/trading 1.0.0 with Knowledge'
        );

        show('api');
        expect(within(pane).getByRole('checkbox').closest('label')).toHaveTextContent('and node api with Knowledge');
        const first = await ask(user, 'What does api do?');
        expect(first.body.context).toEqual({
            namespace: 'finos',
            resourceType: 'architectures',
            resourceId: 'trading',
            version: '1.0.0',
            selectedElement: 'api',
        });
        act(() => {
            first.send('delta', { text: 'It serves trades.' });
            first.send('done', {});
        });
        await screen.findByText('It serves trades.');

        show('ledger');
        const second = await ask(user, 'And ledger?');
        expect(second.body.conversationId).toBe(first.body.conversationId);
        expect(second.body.context?.selectedElement).toBe('ledger');
        expect(second.body.messages).toHaveLength(3);
        act(() => second.send('done', {}));

        await user.click(within(pane).getByRole('checkbox'));
        const third = await ask(user, 'Without sharing?');
        expect(third.body).not.toHaveProperty('context');
    });

    it('keeps a conversation per resource version, in memory', async () => {
        renderPane();
        const user = await openChat();
        const first = await ask(user, 'Question about 1.0.0');
        act(() => first.send('done', {}));

        show(undefined, '2.0.0');
        expect(screen.queryByText('Question about 1.0.0')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'What does it do?' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'What does it do?' }));
        await waitFor(() => expect(calls).toHaveLength(2));
        expect(calls[1].body.conversationId).not.toBe(first.body.conversationId);
        expect(calls[1].body.context?.version).toBe('2.0.0');

        show(undefined, '1.0.0');
        expect(screen.getByText('Question about 1.0.0')).toBeInTheDocument();
    });

    it('keeps Share off after New conversation and for another version', async () => {
        renderPane();
        const user = await openChat();
        const pane = screen.getByRole('region', { name: 'Ask Atlas' });
        await user.click(within(pane).getByRole('checkbox'));
        const first = await ask(user, 'Without sharing?');
        expect(first.body).not.toHaveProperty('context');
        act(() => first.send('done', {}));

        await user.click(within(pane).getByRole('button', { name: 'New conversation' }));
        expect(within(pane).getByRole('checkbox')).not.toBeChecked();
        const second = await ask(user, 'Still without sharing?');
        expect(second.body.conversationId).not.toBe(first.body.conversationId);
        expect(second.body).not.toHaveProperty('context');
        act(() => second.send('done', {}));

        show(undefined, '2.0.0');
        expect(within(pane).getByRole('checkbox')).not.toBeChecked();
        const third = await ask(user, 'And for 2.0.0?');
        expect(third.body).not.toHaveProperty('context');
    });

    it('keeps the open lens for a citation of the resource version on show', async () => {
        renderPane('/finos/architectures/trading/1.0.0?lens=c4&level=container&extension=scanner');
        const user = await openChat();
        const call = await ask(user, 'Sources?');
        act(() => {
            call.send('citation', { label: 'API node', hub: { namespace: 'finos', type: 'architectures', id: 'trading', version: '1.0.0', element: 'api' } });
            call.send('citation', { label: 'Older version', hub: { namespace: 'finos', type: 'architectures', id: 'trading', version: '0.9.0' } });
            call.send('done', {});
        });
        const sources = within(await screen.findByRole('list', { name: 'Sources' }));
        expect(sources.getByRole('link', { name: 'API node' })).toHaveAttribute(
            'href',
            '/finos/architectures/trading/1.0.0?lens=c4&level=container&node=api&exact=1'
        );
        expect(sources.getByRole('link', { name: 'Older version' })).toHaveAttribute('href', '/finos/architectures/trading/0.9.0?exact=1');
    });

    describe('with an entry that opens conversations', () => {
        it('asks the route for the opening of the shared version and sends it back as history', async () => {
            renderPane(undefined, opener);
            const user = await openChat();
            await waitFor(() => expect(calls).toHaveLength(1));
            expect(calls[0].body.messages).toEqual([]);
            expect(calls[0].body.context).toEqual({ namespace: 'finos', resourceType: 'architectures', resourceId: 'trading', version: '1.0.0' });
            expect(screen.queryByTestId('chat-opening')).not.toBeInTheDocument();
            act(() => {
                calls[0].send('delta', { text: 'Trading has 3 services.' });
                calls[0].send('suggestions', { suggestions: ['Which one is public?'] });
                calls[0].send('done', {});
            });
            await screen.findByText('Trading has 3 services.');
            expect(screen.queryAllByTestId('chat-question')).toHaveLength(0);

            await user.click(screen.getByRole('button', { name: 'Which one is public?' }));
            await waitFor(() => expect(calls).toHaveLength(2));
            expect(calls[1].body.conversationId).toBe(calls[0].body.conversationId);
            expect(calls[1].body.messages).toEqual([
                { role: 'assistant', content: 'Trading has 3 services.' },
                { role: 'user', content: 'Which one is public?' },
            ]);
        });

        it('shows the entry opening and suggestions when the route opening fails', async () => {
            renderPane(undefined, opener);
            const user = await openChat();
            await waitFor(() => expect(calls).toHaveLength(1));
            act(() => calls[0].send('error', { message: 'No model' }));

            const pane = screen.getByRole('region', { name: 'Ask Atlas' });
            expect(await within(pane).findByTestId('chat-opening')).toHaveTextContent('I can explain this architecture.');
            expect(within(pane).queryByRole('alert')).not.toBeInTheDocument();
            expect(within(pane).getByLabelText('Message to Ask Atlas')).not.toHaveAttribute('placeholder', expect.stringMatching(/follow-up/i));
            await user.click(within(pane).getByRole('button', { name: 'What does it do?' }));
            await waitFor(() => expect(calls).toHaveLength(2));
            expect(calls[1].body.messages).toEqual([{ role: 'user', content: 'What does it do?' }]);
            expect(within(pane).getByTestId('chat-opening')).toHaveTextContent('I can explain this architecture.');
        });

        it('offers Retry for a stopped opening only while Share is on', async () => {
            renderPane(undefined, opener);
            const user = await openChat();
            await waitFor(() => expect(calls).toHaveLength(1));
            const pane = screen.getByRole('region', { name: 'Ask Atlas' });
            act(() => calls[0].send('delta', { text: 'Trading has ' }));
            await user.click(await within(pane).findByRole('button', { name: 'Stop' }));
            expect(within(pane).getByRole('button', { name: 'Retry' })).toBeInTheDocument();

            await user.click(within(pane).getByRole('checkbox'));
            expect(within(pane).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
            await user.click(within(pane).getByRole('checkbox'));
            await user.click(within(pane).getByRole('button', { name: 'Retry' }));
            await waitFor(() => expect(calls).toHaveLength(2));
            expect(calls[1].body.messages).toEqual([]);
        });

        it('sends the opening only for the version on show when the chat opens', async () => {
            renderPane(undefined, opener);
            await openChat();
            await waitFor(() => expect(calls).toHaveLength(1));
            act(() => calls[0].send('done', {}));

            show(undefined, '2.0.0');
            expect(await screen.findByTestId('chat-opening')).toHaveTextContent('I can explain this architecture.');
            expect(screen.getByRole('button', { name: 'What does it do?' })).toBeInTheDocument();
            expect(calls).toHaveLength(1);
        });

        // Hub unmounts the inspector while the next version loads, and keeps the chat tab.
        it('sends no opening for the next version after the inspector unmounts between versions', async () => {
            renderPane(undefined, opener);
            await openChat();
            await waitFor(() => expect(calls).toHaveLength(1));
            act(() => calls[0].send('done', {}));

            show(undefined, '1.0.0', false);
            show(undefined, '2.0.0');
            expect(await screen.findByTestId('chat-opening')).toHaveTextContent('I can explain this architecture.');
            expect(calls).toHaveLength(1);
        });

        it('sends the opening for the version on show when the user picks the chat again', async () => {
            renderPane(undefined, opener);
            const user = await openChat();
            await waitFor(() => expect(calls).toHaveLength(1));
            act(() => calls[0].send('done', {}));

            show(undefined, '2.0.0');
            await user.click(screen.getByRole('button', { name: /^Inspector view:/ }));
            await user.click(screen.getByRole('menuitemradio', { name: 'Details' }));
            await openChat();
            await waitFor(() => expect(calls).toHaveLength(2));
            expect(calls[1].body.context?.version).toBe('2.0.0');
        });

        it('shows the entry opening when the route opening ends with nothing to show', async () => {
            renderPane(undefined, opener);
            await openChat();
            await waitFor(() => expect(calls).toHaveLength(1));
            act(() => calls[0].send('done', {}));

            const pane = screen.getByRole('region', { name: 'Ask Atlas' });
            expect(await within(pane).findByTestId('chat-opening')).toHaveTextContent('I can explain this architecture.');
            expect(within(pane).getByRole('button', { name: 'What does it do?' })).toBeInTheDocument();
            expect(within(pane).queryByTestId('chat-reply')).not.toBeInTheDocument();
            expect(within(pane).getByLabelText('Message to Ask Atlas')).not.toHaveAttribute('placeholder', expect.stringMatching(/follow-up/i));
        });

        it('keeps the part of a failed route opening that came, with its error and Retry', async () => {
            renderPane(undefined, opener);
            const user = await openChat();
            await waitFor(() => expect(calls).toHaveLength(1));
            act(() => {
                calls[0].send('delta', { text: 'Trading has ' });
                calls[0].send('error', { message: 'No model' });
            });

            const pane = screen.getByRole('region', { name: 'Ask Atlas' });
            await waitFor(() => expect(within(pane).getByRole('alert')).toHaveTextContent('No model'));
            expect(within(pane).getByText('Trading has')).toBeInTheDocument();
            await user.click(within(pane).getByRole('button', { name: 'Retry' }));
            await waitFor(() => expect(calls).toHaveLength(2));
            expect(calls[1].body.messages).toEqual([]);
        });

        it('sends no opening request while Share is off', async () => {
            renderPane(undefined, opener);
            const user = await openChat();
            await waitFor(() => expect(calls).toHaveLength(1));
            await user.click(within(screen.getByRole('region', { name: 'Ask Atlas' })).getByRole('checkbox'));

            show(undefined, '2.0.0');
            expect(await screen.findByTestId('chat-opening')).toHaveTextContent('I can explain this architecture.');
            expect(calls).toHaveLength(1);
        });
    });
});

describe('ChatPane with a companion', () => {
    const reviewer = (companion: string) => ({
        ...knowledge,
        routes: [
            ...knowledge.routes,
            { id: 'review', method: 'GET', path: '/review', scope: 'read', readOnly: true },
            { id: 'node-review', method: 'GET', path: '/nodes/{selectedElement}', scope: 'read', readOnly: true },
            { id: 'domain-review', method: 'GET', path: '/domains/{domain}', scope: 'read', readOnly: true },
        ],
        contributes: {
            'designer-tab': [
                { id: 'review', title: 'Review', route: 'review' },
                { id: 'node-review', title: 'Node review', route: 'node-review' },
                { id: 'domain-review', title: 'Domain review', route: 'domain-review' },
            ],
            chat: [{ ...knowledge.contributes.chat[0], companion }],
        },
    });
    let loads: URL[];
    beforeEach(() => {
        loads = [];
        const blocks = (text: string) => ({ hubApi: 0, blocks: [{ type: 'markdown', text }] });
        server.use(
            http.get('/api/calm/extensions/knowledge/api/review', ({ request }) => {
                loads.push(new URL(request.url));
                return HttpResponse.json(blocks('Three open risks'));
            }),
            http.get('/api/calm/extensions/knowledge/api/nodes/:node', ({ request, params }) => {
                loads.push(new URL(request.url));
                return HttpResponse.json(blocks(`Risks of ${String(params.node)}`));
            })
        );
    });

    it('shows the blocks of the designer tab above the conversation, and hides them on request', async () => {
        renderPane(undefined, reviewer('review'));
        const user = await openChat();
        const pane = screen.getByRole('region', { name: 'Ask Atlas' });
        const companion = within(pane).getByTestId('chat-companion');
        expect(await within(companion).findByText('Three open risks')).toBeInTheDocument();
        expect(within(companion).getByRole('heading', { name: 'Review' })).toBeInTheDocument();
        expect(loads[0].searchParams.get('version')).toBe('1.0.0');
        // The companion comes before the composer in the pane.
        expect(companion.compareDocumentPosition(within(pane).getByLabelText('Message to Ask Atlas')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        await user.click(within(pane).getByRole('button', { name: 'Hide Review' }));
        expect(within(companion).queryByText('Three open risks')).not.toBeVisible();
        expect(within(pane).getByRole('button', { name: 'Show Review' })).toHaveAttribute('aria-expanded', 'false');
        const turn = await ask(user, 'Which risk is worst?');
        expect(turn.body.messages).toHaveLength(1);
    });

    it('asks for a node while its designer tab needs one, then shows it for the selected node', async () => {
        renderPane(undefined, reviewer('node-review'));
        await openChat();
        const companion = within(screen.getByRole('region', { name: 'Ask Atlas' })).getByTestId('chat-companion');
        expect(within(companion).getByText('Select a node on the diagram to see this view.')).toBeInTheDocument();
        expect(loads).toHaveLength(0);

        show('api');
        expect(await within(companion).findByText('Risks of api')).toBeInTheDocument();
    });

    async function showDetails(user: ReturnType<typeof userEvent.setup>) {
        await user.click(screen.getByRole('button', { name: /^Inspector view:/ }));
        await user.click(screen.getByRole('menuitemradio', { name: 'Details' }));
    }

    it('keeps the companion, with its Hide choice, while another view shows, and loads nothing while hidden', async () => {
        renderPane(undefined, reviewer('node-review'));
        const user = await openChat();
        show('api');
        expect(await screen.findByText('Risks of api')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Hide Node review' }));

        await showDetails(user);
        show('ledger');
        await openChat();
        expect(screen.getByRole('button', { name: 'Show Node review' })).toBeInTheDocument();
        expect(loads).toHaveLength(1);

        await user.click(screen.getByRole('button', { name: 'Show Node review' }));
        expect(await screen.findByText('Risks of ledger')).toBeInTheDocument();
        expect(loads).toHaveLength(2);
    });

    it('does not load a failed companion again when the chat shows again', async () => {
        server.use(http.get('/api/calm/extensions/knowledge/api/review', ({ request }) => {
            loads.push(new URL(request.url));
            return HttpResponse.json({ error: 'down' }, { status: 500 });
        }));
        renderPane(undefined, reviewer('review'));
        const user = await openChat();
        expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();

        await showDetails(user);
        await openChat();
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
        expect(loads).toHaveLength(1);
    });

    it('resizes the companion with its handle and resets it on a double click', async () => {
        renderPane(undefined, reviewer('review'));
        await openChat();
        const companion = screen.getByTestId('chat-companion');
        expect(companion.style.maxHeight).toBe('35%');
        const handle = screen.getByRole('separator', { name: 'Resize Review' });
        expect(handle).toHaveAttribute('aria-valuetext', 'Fits its content');
        fireEvent.keyDown(handle, { key: 'ArrowDown' });
        fireEvent.keyDown(handle, { key: 'ArrowDown' });
        expect(companion.style.height).toBe('45%');
        expect(handle).toHaveAttribute('aria-valuenow', '45');
        for (let i = 0; i < 20; i++) fireEvent.keyDown(handle, { key: 'ArrowUp' });
        expect(companion.style.height).toBe('10%');
        fireEvent.keyDown(handle, { key: 'End' });
        expect(companion.style.height).toBe('80%');
        fireEvent.keyDown(handle, { key: 'Home' });
        expect(companion.style.height).toBe('10%');

        fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100 });
        expect(handle).toHaveAttribute('data-dragging', 'true');
        fireEvent.pointerUp(handle, { pointerId: 1 });
        expect(handle).not.toHaveAttribute('data-dragging');

        fireEvent.doubleClick(handle);
        expect(companion.style.height).toBe('');
        expect(companion.style.maxHeight).toBe('35%');
    });

    it.each([
        // 96 of 240 pixels, not the 35% that the companion may grow to.
        { region: 240, shown: '40', down: '45%' },
        // 96 of 720 pixels is 13.3%: the reported minimum rounds as the share does, so it is never above it.
        { region: 720, shown: '13', down: '18%' },
    ])('keeps room for the hide button in a $region px pane, and reports the share that shows', async ({ region, shown, down }) => {
        const height = (element: HTMLElement) =>
            element.dataset.testid === 'chat-companion' ? 96 : element.querySelector(':scope > [data-testid="chat-companion"]') ? region : 0;
        const offset = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
            return height(this);
        });
        const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
            return height(this);
        });
        try {
            renderPane(undefined, reviewer('review'));
            await openChat();
            const companion = screen.getByTestId('chat-companion');
            expect(companion.style.minHeight).toBe('6rem');
            const handle = screen.getByRole('separator', { name: 'Resize Review' });
            expect(handle).toHaveAttribute('aria-valuenow', shown);
            expect(handle).toHaveAttribute('aria-valuemin', shown);
            fireEvent.keyDown(handle, { key: 'Home' });
            expect(handle).toHaveAttribute('aria-valuenow', shown);
            expect(handle).toHaveAttribute('aria-valuemin', shown);
            fireEvent.keyDown(handle, { key: 'ArrowDown' });
            expect(companion.style.height).toBe(down);
        } finally {
            offset.mockRestore();
            client.mockRestore();
        }
    });

    it('resizes with a drag and stops the drag when the companion hides', async () => {
        const height = (element: HTMLElement) =>
            element.dataset.testid === 'chat-companion' ? 96 : element.querySelector(':scope > [data-testid="chat-companion"]') ? 240 : 0;
        const offset = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
            return height(this);
        });
        const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
            return height(this);
        });
        try {
            renderPane(undefined, reviewer('review'));
            await openChat();
            const companion = screen.getByTestId('chat-companion');
            fireEvent.pointerDown(screen.getByRole('separator', { name: 'Resize Review' }), { pointerId: 1, clientY: 100 });
            fireEvent.pointerMove(screen.getByRole('separator', { name: 'Resize Review' }), { pointerId: 1, clientY: 148 });
            // 96 + 48 of 240 pixels.
            expect(companion.style.height).toBe('60%');

            // Hide with the keyboard while the pointer is still down: the drag ends with it.
            fireEvent.click(screen.getByRole('button', { name: 'Hide Review' }));
            fireEvent.click(screen.getByRole('button', { name: 'Show Review' }));
            const handle = screen.getByRole('separator', { name: 'Resize Review' });
            expect(handle).not.toHaveAttribute('data-dragging');
            fireEvent.pointerMove(handle, { pointerId: 1, clientY: 200 });
            expect(companion.style.height).toBe('60%');
        } finally {
            offset.mockRestore();
            client.mockRestore();
        }
    });

    it('shows the chat alone when the designer tab cannot show for the resource', async () => {
        renderPane(undefined, reviewer('domain-review'));
        await openChat();
        const pane = screen.getByRole('region', { name: 'Ask Atlas' });
        expect(within(pane).getByLabelText('Message to Ask Atlas')).toBeInTheDocument();
        expect(within(pane).queryByTestId('chat-companion')).not.toBeInTheDocument();
        expect(loads).toHaveLength(0);
    });
});

describe('ChatPane with a companion that loads again after each reply', () => {
    const refreshing = (refreshCompanion?: string) => ({
        ...knowledge,
        routes: [
            ...knowledge.routes,
            { id: 'review', method: 'GET', path: '/review', scope: 'read', readOnly: true },
            { id: 'other', method: 'GET', path: '/other', scope: 'read', readOnly: true },
        ],
        contributes: {
            'designer-tab': [
                { id: 'review', title: 'Review', route: 'review' },
                { id: 'other', title: 'Other view', route: 'other' },
            ],
            chat: [{ ...knowledge.contributes.chat[0], companion: 'review', ...(refreshCompanion && { refreshCompanion }) }],
        },
    });
    let loads: number;
    let otherLoads: number;
    let gate: Promise<void> | undefined;
    beforeEach(() => {
        loads = 0;
        otherLoads = 0;
        gate = undefined;
        server.use(
            http.get('/api/calm/extensions/knowledge/api/review', async () => {
                const load = ++loads;
                await gate;
                return HttpResponse.json({
                    hubApi: 0,
                    blocks: [
                        { type: 'markdown', text: `Review ${load}` },
                        { type: 'table', id: 'risks', columns: ['Risk'], rows: [['open risk'], ['fixed risk']], search: { label: 'Filter risks' } },
                    ],
                });
            }),
            http.get('/api/calm/extensions/knowledge/api/other', () => {
                otherLoads += 1;
                return HttpResponse.json({ hubApi: 0, blocks: [{ type: 'markdown', text: 'Other' }] });
            })
        );
    });

    async function showOther(user: ReturnType<typeof userEvent.setup>) {
        await user.click(screen.getByRole('button', { name: /^Inspector view:/ }));
        await user.click(screen.getByRole('menuitemradio', { name: 'Other view' }));
        expect(await screen.findByText('Other')).toBeVisible();
    }

    it('loads the companion again after a reply ends with done, keeps its filters and shows the earlier blocks meanwhile', async () => {
        renderPane(undefined, refreshing('after-reply'));
        const user = userEvent.setup();
        // Another view of the extension stays mounted while the chat shows.
        await screen.findByRole('button', { name: /^Inspector view:/ });
        await showOther(user);
        expect(otherLoads).toBe(1);
        await openChat();
        expect(await screen.findByText('Review 1')).toBeInTheDocument();
        fireEvent.change(screen.getByRole('searchbox', { name: 'Filter risks' }), { target: { value: 'fixed' } });

        let release!: () => void;
        gate = new Promise((resolve) => (release = resolve));
        const turn = await ask(user, 'Fix the open risk');
        expect(loads).toBe(1);
        act(() => {
            turn.send('delta', { text: 'Fixed.' });
            turn.send('done', {});
        });
        await waitFor(() => expect(loads).toBe(2));
        expect(screen.getByText('Review 1')).toBeInTheDocument();

        release();
        expect(await screen.findByText('Review 2')).toBeInTheDocument();
        expect(screen.getByRole('searchbox', { name: 'Filter risks' })).toHaveValue('fixed');
        expect(screen.queryByText('open risk')).not.toBeInTheDocument();
        // The reply refreshes the whole extension: the other view loads again when it shows again, not while hidden.
        expect(otherLoads).toBe(1);
        await showOther(user);
        await waitFor(() => expect(otherLoads).toBe(2));
    });

    it('does not load the companion again after an error or Stop', async () => {
        renderPane(undefined, refreshing('after-reply'));
        const user = await openChat();
        expect(await screen.findByText('Review 1')).toBeInTheDocument();

        const failed = await ask(user, 'Fail please');
        act(() => failed.send('error', { message: 'The model is down' }));
        expect(await screen.findByText(/The model is down/)).toBeInTheDocument();

        const stopped = await ask(user, 'Take your time');
        act(() => stopped.send('delta', { text: 'Thinking' }));
        await user.click(screen.getByRole('button', { name: 'Stop' }));
        expect(await screen.findByText('Reply stopped')).toBeInTheDocument();
        expect(loads).toBe(1);
    });

    it('loads a hidden companion only when it shows again after a reply', async () => {
        renderPane(undefined, refreshing('after-reply'));
        const user = await openChat();
        expect(await screen.findByText('Review 1')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Hide Review' }));

        const turn = await ask(user, 'Fix it');
        act(() => turn.send('done', {}));
        expect(await screen.findByText('Reply complete')).toBeInTheDocument();
        expect(loads).toBe(1);

        await user.click(screen.getByRole('button', { name: 'Show Review' }));
        expect(await screen.findByText('Review 2')).toBeInTheDocument();
    });

    it.each([undefined, 'never'])('does not load the companion again with refreshCompanion %s', async (refreshCompanion) => {
        renderPane(undefined, refreshing(refreshCompanion));
        const user = await openChat();
        expect(await screen.findByText('Review 1')).toBeInTheDocument();

        const turn = await ask(user, 'Fix it');
        act(() => turn.send('done', {}));
        expect(await screen.findByText('Reply complete')).toBeInTheDocument();
        expect(loads).toBe(1);
    });
});

describe('ChatPane when Hub applies proposals (#4108)', () => {
    const before = { nodes: [node('gateway')], relationships: [] };
    const proposal = (baseVersion = '1.0.0') => ({
        label: 'Add payments',
        resourceType: 'architectures',
        target: { namespace: 'finos', id: 'trading', baseVersion },
        document: { nodes: [node('gateway'), node('payments')], relationships: [] },
    });
    let applied: { proposal: ReturnType<typeof proposal>; conversation: string }[];
    let reply: (body: { proposal: ReturnType<typeof proposal> }) => Response | Promise<Response>;

    beforeEach(() => {
        applyProposals = 'snapshot';
        applied = [];
        reply = ({ proposal: p }) =>
            HttpResponse.json({ version: '1.1.0-SNAPSHOT', base: p.target.baseVersion, before });
        server.use(
            http.post('/api/calm/extensions/knowledge/proposals/apply', async ({ request }) => {
                const body = (await request.json()) as (typeof applied)[number];
                applied.push(body);
                return reply(body);
            })
        );
    });

    async function propose(question: string, p = proposal()) {
        const user = userEvent.setup();
        const turn = await ask(user, question);
        act(() => {
            turn.send('proposal', p);
            turn.send('done', {});
        });
        return turn;
    }

    it('saves a change to the version on show, opens the snapshot and keeps the conversation on it', async () => {
        renderPane();
        const user = await openChat();
        expect(screen.getByRole('checkbox', { name: 'Apply changes' })).toBeChecked();
        const turn = await propose('Add a payments service');

        expect(await screen.findByText('1.1.0-SNAPSHOT')).toBeInTheDocument();
        expect(applied).toEqual([{ proposal: proposal(), conversation: turn.body.conversationId }]);
        expect(screen.getByTestId('location')).toHaveTextContent('/finos/architectures/trading/1.1.0-SNAPSHOT?exact=1');
        expect(screen.queryByRole('button', { name: /^Review:/ })).not.toBeInTheDocument();

        // Hub moves to the route's version. The conversation goes with it, and the next message shares the snapshot.
        show(undefined, '1.1.0-SNAPSHOT');
        expect(screen.getByText('Add a payments service')).toBeInTheDocument();
        const next = await ask(user, 'And another');
        expect(next.body.conversationId).toBe(turn.body.conversationId);
        expect(next.body.context).toMatchObject({ version: '1.1.0-SNAPSHOT' });
    });

    it('saves the document from before the change over the snapshot again on Undo', async () => {
        renderPane();
        const user = await openChat();
        const turn = await propose('Add a payments service');
        await user.click(await screen.findByRole('button', { name: 'Undo' }));

        expect(await screen.findByText(/Undone\. 1\.1\.0-SNAPSHOT is as it was before this change\./)).toBeInTheDocument();
        expect(applied[1]).toEqual({
            proposal: { label: 'Undo', resourceType: 'architectures', target: { namespace: 'finos', id: 'trading', baseVersion: '1.1.0-SNAPSHOT' }, document: before },
            conversation: turn.body.conversationId,
            undo: true,
        });
        expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    });

    it('offers Undo only for the last change', async () => {
        renderPane();
        await openChat();
        await propose('Add a payments service');
        await screen.findByRole('button', { name: 'Undo' });
        show(undefined, '1.1.0-SNAPSHOT');
        await propose('Add an audit service', proposal('1.1.0-SNAPSHOT'));
        await waitFor(() => expect(screen.getAllByTestId('proposal-applied')).toHaveLength(2));
        const [first, last] = screen.getAllByTestId('proposal-applied');
        expect(within(first).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
        expect(within(last).getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    });

    it.each([
        ['changes another version', () => proposal('0.9.0'), undefined, 'It does not change the version that you share.'],
        ['comes while Apply changes is off', () => proposal(), 'off', 'Apply changes is off.'],
        ['is refused by Hub', () => proposal(), 'refused', 'You cannot write to finos'],
    ])('shows Review as the main action, with the reason, when the proposal %s', async (_case, make, mode, reason) => {
        if (mode === 'refused') reply = () => HttpResponse.json({ error: 'You cannot write to finos' }, { status: 403 });
        renderPane();
        const user = await openChat();
        if (mode === 'off') await user.click(screen.getByRole('checkbox', { name: 'Apply changes' }));
        await propose('Add a payments service', make());

        expect(await screen.findByText(`Not applied: ${reason}`)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Review: Add payments' })).toHaveClass('btn-primary');
        expect(screen.getByTestId('location')).toHaveTextContent('/finos/architectures/trading/1.0.0');
        expect(applied).toHaveLength(mode === 'refused' ? 1 : 0);
    });

    it('applies only the first change of a reply, and holds the next message until Hub has saved it', async () => {
        let save!: () => void;
        const saved = new Promise<void>((resolve) => (save = resolve));
        reply = async ({ proposal: p }) => {
            await saved;
            return HttpResponse.json({ version: '1.1.0-SNAPSHOT', base: p.target.baseVersion, before });
        };
        renderPane();
        const user = await openChat();
        const turn = await ask(user, 'Add two services');
        act(() => {
            turn.send('proposal', proposal());
            turn.send('proposal', { ...proposal(), label: 'Add audit' });
            turn.send('done', {});
        });

        expect(await screen.findByText('Not applied: Hub applies only the first change of a reply.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Review: Add audit' })).toHaveClass('btn-primary');
        // A message sent now would share 1.0.0, so its change would leave out the one that Hub is saving.
        await user.type(screen.getByLabelText('Message to Ask Atlas'), 'And another{Enter}');
        expect(calls).toHaveLength(1);

        save();
        expect(await screen.findByTestId('proposal-applied')).toBeInTheDocument();
        expect(applied).toHaveLength(1);
    });

    it('opens the saved version when the chat shows again after it was closed during the save', async () => {
        let save!: () => void;
        const saved = new Promise<void>((resolve) => (save = resolve));
        reply = async ({ proposal: p }) => {
            await saved;
            return HttpResponse.json({ version: '1.1.0-SNAPSHOT', base: p.target.baseVersion, before });
        };
        renderPane();
        await openChat();
        await propose('Add a payments service');
        show(undefined, '1.0.0', false);
        save();
        await waitFor(() => expect(applied).toHaveLength(1));
        await act(async () => {});
        expect(screen.getByTestId('location')).toHaveTextContent('/finos/architectures/trading/1.0.0');

        show(undefined, '1.0.0', true);
        await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/finos/architectures/trading/1.1.0-SNAPSHOT?exact=1'));
    });

    it('does not offer Retry for a stopped reply whose change Hub saved', async () => {
        renderPane();
        const user = await openChat();
        const turn = await ask(user, 'Add a payments service');
        act(() => turn.send('proposal', proposal()));
        expect(await screen.findByTestId('proposal-applied')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Stop' }));
        const retry = screen.queryByRole('button', { name: 'Retry' });
        if (retry) await user.click(retry);

        expect(calls).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    });

    it('shows no Apply changes box and applies nothing when the operator did not turn it on', async () => {
        applyProposals = undefined;
        renderPane();
        await openChat();
        expect(screen.queryByRole('checkbox', { name: 'Apply changes' })).not.toBeInTheDocument();
        await propose('Add a payments service');
        expect(await screen.findByRole('button', { name: 'Review: Add payments' })).toBeInTheDocument();
        expect(screen.queryByText(/Not applied/)).not.toBeInTheDocument();
        expect(applied).toHaveLength(0);
    });
});
