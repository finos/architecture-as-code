import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import SHARED from '../../../../calm-hub/src/test/resources/extensions-test/chat-attachments.json' with { type: 'json' };
import { ChatAttachment, ChatAttachmentRules } from '../../model/extensions.js';
import { checkFile } from '../forms/formRules.js';
import { ChatComposer } from './ChatComposer.js';
import { attachmentsError, chatAttachments, chatMessages, ChatTurn } from './chatSession.js';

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

function Composer({ attachments, onSend }: { attachments?: ChatAttachmentRules; onSend: (question: string, files: ChatAttachment[]) => void }) {
    const [question, setQuestion] = useState('');
    const [files, setFiles] = useState<ChatAttachment[]>([]);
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
