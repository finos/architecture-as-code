import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { ReactNode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import SHARED from '../../../../calm-hub/src/test/resources/extensions-test/chat-attachments.json' with { type: 'json' };
import { ChatAttachment, ChatAttachmentRules } from '../../model/extensions.js';
import { checkFile } from '../forms/formRules.js';
import { ChatCallError, ExtensionService } from '../../service/extension-service.js';
import { startMswServer } from '../../test-support/msw-server.js';
import { ExtensionsProvider } from '../ExtensionsContext.js';
import { ChatComposer } from './ChatComposer.js';
import { ChatPanes } from './chatPanes.js';
import { ChatSessionProvider, useChatSession } from './ChatSessionContext.js';
import { attachmentsError, chatAttachments, chatMessages, ChatTurn } from './chatSession.js';

vi.mock('../../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({}) }));

const RULES = SHARED.attachments as ChatAttachmentRules;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('the shared attachment cases', () => {
    it.each(SHARED.cases)('$name', ({ file, error }) => {
        expect(checkFile(RULES, file) ?? null).toBe(error);
    });

    it('refuses more files than the entry takes', () => {
        const file = SHARED.cases[0].file;
        expect(attachmentsError(RULES, [file, file, file])).toBe(SHARED.tooMany);
        expect(attachmentsError(RULES, [file, file])).toBeUndefined();
    });
});

function Composer({
    attachments,
    onSend,
    clearKey = 0,
}: {
    attachments?: ChatAttachmentRules;
    onSend: (question: string, files: ChatAttachment[]) => void;
    clearKey?: number;
}) {
    const [question, setQuestion] = useState('');
    const [files, setFiles] = useState<ChatAttachment[]>([]);
    // A new conversation clears the draft files from outside the composer.
    const [cleared, setCleared] = useState(clearKey);
    if (cleared !== clearKey) {
        setCleared(clearKey);
        setFiles([]);
    }
    return (
        <ChatComposer
            title="Ask"
            providerName="Atlas"
            question={question}
            onQuestionChange={setQuestion}
            busy={false}
            shareContext={false}
            onShareContext={() => {}}
            onSend={onSend}
            onStop={() => {}}
            attachments={attachments}
            files={files}
            onFilesChange={setFiles}
        />
    );
}

const choose = (files: File[]) => fireEvent.change(screen.getByLabelText('Attach'), { target: { files } });

describe('ChatComposer attachments', () => {
    it('shows no attach button for an entry without attachments', () => {
        render(<Composer onSend={() => {}} />);
        expect(screen.queryByLabelText('Attach')).toBeNull();
    });

    it('sends the chosen file with its type from the bytes, then clears it', async () => {
        const onSend = vi.fn();
        render(<Composer attachments={RULES} onSend={onSend} />);
        expect(screen.getByText('Up to 2 files of at most 20 bytes')).toBeInTheDocument();
        // The browser gives no type; the bytes hold a PNG.
        choose([new File([PNG], 'diagram.png')]);
        expect(await screen.findByRole('list', { name: 'Attached files' })).toHaveTextContent('diagram.png8 bytes');
        fireEvent.change(screen.getByLabelText('Message to Ask'), { target: { value: 'Compare it' } });
        fireEvent.click(screen.getByRole('button', { name: 'Send' }));

        expect(onSend).toHaveBeenCalledWith('Compare it', [{ name: 'diagram.png', type: 'image/png', size: 8, content: 'iVBORw0KGgo=' }]);
        expect(screen.queryByRole('list', { name: 'Attached files' })).toBeNull();
    });

    it('shows why it refuses a file, and sends again once the user removes it', async () => {
        const onSend = vi.fn();
        render(<Composer attachments={RULES} onSend={onSend} />);
        fireEvent.change(screen.getByLabelText('Message to Ask'), { target: { value: 'Compare it' } });
        choose([new File(['hello'], 'notes.txt', { type: 'text/plain' })]);

        expect(await screen.findByRole('alert')).toHaveTextContent('notes.txt: Choose a PNG or PDF file.');
        expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Remove notes.txt' }));
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
    });

    it('refuses a file over maxBytes without reading it, and more files than the entry takes', async () => {
        render(<Composer attachments={RULES} onSend={() => {}} />);
        choose([new File([new Uint8Array(21)], 'big.png', { type: 'image/png' })]);
        expect(await screen.findByRole('alert')).toHaveTextContent('big.png: Choose a file of at most 20 bytes.');
        fireEvent.click(screen.getByRole('button', { name: 'Remove big.png' }));

        choose([new File([PNG], 'a.png'), new File([PNG], 'b.png'), new File([PNG], 'c.png')]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Attach at most 2 files.');
        await waitFor(() => expect(screen.getByLabelText('Attach')).toBeDisabled());
    });
});

describe('chatMessages', () => {
    const turn = (question: string, attachments?: ChatAttachment[]): ChatTurn => ({
        id: question,
        attempt: question,
        question,
        ...(attachments ? { attachments } : {}),
        reply: 'Seen',
        citations: [],
        status: 'done',
    });

    it('sends the content of a file only with its own message', () => {
        const slide = { name: 'slide.pdf', type: 'application/pdf', size: 8, content: 'JVBERi0xLjc=' };
        const diagram = { name: 'diagram.png', type: 'image/png', size: 8, content: 'iVBORw0KGgo=' };
        expect(chatMessages([turn('First', [slide])], turn('Second', [diagram]))).toEqual([
            { role: 'user', content: 'First', attachments: [{ name: 'slide.pdf', type: 'application/pdf', size: 8 }] },
            { role: 'assistant', content: 'Seen' },
            { role: 'user', content: 'Second', attachments: [diagram] },
        ]);
    });
});

describe('chatAttachments', () => {
    it('reads the rules of an entry and ignores malformed ones', () => {
        const entry = { id: 'a', title: 'Ask', route: 'chat' };
        expect(chatAttachments({ ...entry, attachments: { accept: ['image/png'], maxBytes: 10 } })).toEqual({ accept: ['image/png'], max: 1, maxBytes: 10 });
        expect(chatAttachments(entry)).toBeUndefined();
        expect(chatAttachments({ ...entry, attachments: { accept: [] } })).toBeUndefined();
        expect(chatAttachments({ ...entry, attachments: { accept: ['image/png'], max: 9 } })).toEqual({ accept: ['image/png'], max: 1 });
    });
});

/** A file whose read ends when the test says. */
function deferredFile(name: string) {
    const file = new File([PNG], name);
    let finish!: () => void;
    const read = new Promise<ArrayBuffer>((resolve) => (finish = () => resolve(PNG.slice().buffer)));
    Object.defineProperty(file, 'arrayBuffer', { value: () => read });
    return { file, finish };
}

describe('ChatComposer file reads', () => {
    it('does not send while a file is being read', async () => {
        const onSend = vi.fn();
        render(<Composer attachments={RULES} onSend={onSend} />);
        fireEvent.change(screen.getByLabelText('Message to Ask'), { target: { value: 'Compare it' } });
        const slow = deferredFile('diagram.png');
        choose([slow.file]);
        expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
        fireEvent.submit(screen.getByRole('button', { name: 'Send' }).closest('form')!);
        expect(onSend).not.toHaveBeenCalled();

        await act(async () => slow.finish());
        await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Send' }));
        expect(onSend).toHaveBeenCalledWith('Compare it', [expect.objectContaining({ name: 'diagram.png' })]);
    });

    it('keeps both files when two reads end before a render', async () => {
        render(<Composer attachments={RULES} onSend={() => {}} />);
        const a = deferredFile('a.png');
        const b = deferredFile('b.png');
        choose([a.file]);
        choose([b.file]);
        await act(async () => {
            a.finish();
            b.finish();
        });
        await waitFor(() => expect(screen.getByRole('list', { name: 'Attached files' })).toHaveTextContent(/a\.png.*b\.png/));
    });

    it('drops a read that ends after a new conversation', async () => {
        const { rerender } = render(<Composer attachments={RULES} onSend={() => {}} clearKey={0} />);
        const slow = deferredFile('old.png');
        choose([slow.file]);
        rerender(<Composer attachments={RULES} onSend={() => {}} clearKey={1} />);
        await act(async () => slow.finish());
        expect(screen.queryByRole('list', { name: 'Attached files' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
        fireEvent.change(screen.getByLabelText('Message to Ask'), { target: { value: 'Hi' } });
        expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
    });
});

const FILE: ChatAttachment = { name: 'diagram.png', type: 'image/png', size: 8, content: 'iVBORw0KGgo=' };

describe('ChatComposer read failures', () => {
    it('shows a file that cannot be read with its error, and sends once the user removes it', async () => {
        const onSend = vi.fn();
        render(<Composer attachments={RULES} onSend={onSend} />);
        fireEvent.change(screen.getByLabelText('Message to Ask'), { target: { value: 'Compare it' } });
        const gone = new File([PNG], 'moved.png', { type: 'image/png' });
        Object.defineProperty(gone, 'arrayBuffer', { value: () => Promise.reject(new DOMException('Gone', 'NotFoundError')) });
        choose([gone]);

        expect(await screen.findByRole('alert')).toHaveTextContent('moved.png: The file cannot be read. Choose it again.');
        expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Remove moved.png' }));
        expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
        fireEvent.click(screen.getByRole('button', { name: 'Send' }));
        expect(onSend).toHaveBeenCalledWith('Compare it', []);
    });
});

describe('ChatPanes draft files', () => {
    const target = { service: { sendChatMessage: vi.fn(() => new Promise<void>(() => {})) } as unknown as ExtensionService, provider: { extension: 'x', contribution: { id: 'a' } } };

    it('keeps the draft files when a suggestion sends text only', () => {
        const panes = new ChatPanes();
        panes.setFiles('k', [FILE]);
        panes.send('k', target, 'What does it do?');
        expect(panes.get('k').files).toEqual([FILE]);
        expect(panes.get('k').turns[0].attachments).toBeUndefined();
    });

    it('sends and clears the draft files that the composer passes', () => {
        const panes = new ChatPanes();
        panes.setFiles('k', [FILE]);
        panes.send('k', target, 'Compare it', undefined, [FILE]);
        expect(panes.get('k').files).toEqual([]);
        expect(panes.get('k').turns[0].attachments).toEqual([FILE]);
    });

    it('gives the files back to the draft when Hub refuses the message as too large', async () => {
        const panes = new ChatPanes();
        const refusing = {
            ...target,
            service: { sendChatMessage: vi.fn(() => Promise.reject(new ChatCallError('Too large', 413))) } as unknown as ExtensionService,
        };
        panes.send('k', refusing, 'Compare it', undefined, [FILE]);
        await waitFor(() => expect(panes.get('k').files).toEqual([FILE]));
        expect(panes.get('k').turns[0].status).toBe('failed');
    });

    it('does not give the files back after another failure', async () => {
        const panes = new ChatPanes();
        const failing = {
            ...target,
            service: { sendChatMessage: vi.fn(() => Promise.reject(new ChatCallError('Down', 502))) } as unknown as ExtensionService,
        };
        panes.send('k', failing, 'Compare it', undefined, [FILE]);
        await waitFor(() => expect(panes.get('k').turns[0].status).toBe('failed'));
        expect(panes.get('k').files).toEqual([]);
    });

    it('gives a new conversation a new list, so a pending read is dropped', () => {
        const panes = new ChatPanes();
        const before = panes.get('k').files;
        panes.newConversation('k');
        expect(panes.get('k').files).not.toBe(before);
    });
});

describe('ChatSessionProvider draft files', () => {
    const { server } = startMswServer();
    const bodies: { messages: { attachments?: unknown }[] }[] = [];
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init!.body)));
        return new Response(new ReadableStream(), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    });

    function wrapper({ children }: { children: ReactNode }) {
        return (
            <ExtensionsProvider service={new ExtensionService(axios.create(), fetchFn as unknown as typeof fetch)}>
                <ChatSessionProvider>{children}</ChatSessionProvider>
            </ExtensionsProvider>
        );
    }

    async function session() {
        bodies.length = 0;
        server.use(http.get('/api/calm/extensions', () =>
            HttpResponse.json({
                values: [{ id: 'x', name: 'X', hubApi: 0, routes: [{ id: 'chat', method: 'POST', path: '/chat', scope: 'authenticated', readOnly: true }],
                    contributes: { chat: [{ id: 'a', title: 'Ask', route: 'chat', attachments: { accept: ['image/png'] } }] } }],
                chat: { extension: 'x', contribution: 'a' },
            })));
        const hook = renderHook(() => useChatSession(), { wrapper });
        await waitFor(() => expect(hook.result.current.startSearch).toBeDefined());
        await act(async () => hook.result.current.setFiles([FILE]));
        return hook;
    }

    it('keeps the draft files when a suggestion sends text only', async () => {
        const { result } = await session();
        await act(async () => result.current.send('What does it do?'));
        await waitFor(() => expect(bodies).toHaveLength(1));
        expect(bodies[0].messages[0].attachments).toBeUndefined();
        expect(result.current.files).toEqual([FILE]);
    });

    it('gives the files back to the draft when Hub refuses the message as too large', async () => {
        fetchFn.mockImplementationOnce(async (_input, init) => {
            bodies.push(JSON.parse(String(init!.body)));
            return new Response(JSON.stringify({ message: 'Too large' }), { status: 413, headers: { 'Content-Type': 'application/json' } });
        });
        const { result } = await session();
        await act(async () => result.current.send('Compare it', [FILE]));
        await waitFor(() => expect(result.current.turns[0]?.status).toBe('failed'));
        expect(bodies[0].messages[0].attachments).toEqual([FILE]);
        await waitFor(() => expect(result.current.files).toEqual([FILE]));
    });

    it('does not replace an attachment-only draft with an initial search', async () => {
        const { result } = await session();
        await act(async () => result.current.startSearch('payments', { initial: true }));
        expect(result.current.files).toEqual([FILE]);
        expect(result.current.turns).toEqual([]);
        expect(bodies).toHaveLength(0);
    });
});

