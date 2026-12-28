import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { EditorSelectionSync } from './editor-selection-sync';

const text = '{"nodes":[{"unique-id":"a"},{"unique-id":"b"}]}';
const uri = vscode.Uri.file('/model.json');
const editorFor = (cursor: number, documentUri = uri) => ({
    document: { uri: documentUri, getText: () => text, offsetAt: (p: { offset: number }) => p.offset, positionAt: (offset: number) => ({ line: 0, offset }) },
    selection: { active: { line: 0, offset: cursor } },
    visibleRanges: [{ start: { line: 0 }, end: { line: 0 } }],
    setDecorations: vi.fn(),
    revealRange: vi.fn(),
});

let move: (event: unknown) => void;
const select = vi.fn();
let sync: EditorSelectionSync;
beforeEach(() => {
    vi.useFakeTimers();
    select.mockClear();
    vi.spyOn(vscode.window, 'onDidChangeTextEditorSelection').mockImplementation((listener) => {
        move = listener as typeof move;
        return { dispose: () => {} };
    });
    sync = new EditorSelectionSync(() => uri, select);
});
afterEach(() => {
    sync.dispose();
    vscode.window.visibleTextEditors = [];
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const moveCursor = (editor: ReturnType<typeof editorFor>, kind: number | undefined) => {
    move({ textEditor: editor, selections: [editor.selection], kind });
    vi.runAllTimers();
};

describe('EditorSelectionSync', () => {
    it('selects the element that the user moves the cursor into', () => {
        moveCursor(editorFor(text.indexOf('"b"')), 1);

        expect(select).toHaveBeenCalledWith({ kind: 'nodes', id: 'b' });
    });

    it('ignores a move by an edit, and a move in another file', () => {
        moveCursor(editorFor(text.indexOf('"b"')), undefined);
        moveCursor(editorFor(text.indexOf('"b"'), vscode.Uri.file('/other.json')), 1);

        expect(select).not.toHaveBeenCalled();
    });

    it('highlights and scrolls to a revealed element', () => {
        const editor = editorFor(0);
        vscode.window.visibleTextEditors = [editor] as never;

        sync.reveal({ kind: 'nodes', id: 'b' });

        expect(editor.setDecorations.mock.calls[0]![1]).toHaveLength(1);
        expect(editor.revealRange).toHaveBeenCalledOnce();
    });

    it('scrolls back to an element whose cursor is out of view', () => {
        const editor = { ...editorFor(text.indexOf('"b"')), visibleRanges: [{ start: { line: 5 }, end: { line: 9 } }] };
        vscode.window.visibleTextEditors = [editor] as never;

        sync.reveal({ kind: 'nodes', id: 'b' });

        expect(editor.revealRange).toHaveBeenCalledOnce();
    });

    it('does not scroll when the cursor is in view in the element, and clears with no element', () => {
        const editor = editorFor(text.indexOf('"b"'));
        vscode.window.visibleTextEditors = [editor] as never;

        sync.reveal({ kind: 'nodes', id: 'b' });
        sync.reveal(undefined);

        expect(editor.revealRange).not.toHaveBeenCalled();
        expect(editor.setDecorations.mock.calls.map((call) => call[1])).toEqual([expect.objectContaining({ length: 1 }), []]);
    });

    const click = (id: string) => {
        const editor = editorFor(text.indexOf(`"${id}"`));
        move({ textEditor: editor, selections: [editor.selection], kind: 1 });
    };

    it.each([
        ['another element', { kind: 'nodes' as const, id: 'b' }],
        ['nothing', undefined],
    ])('drops a cursor move that waits when the canvas selects %s (#4305)', (_, element) => {
        click('a');
        vi.runAllTimers();
        select.mockClear();
        click('a');

        sync.reveal(element ?? undefined);
        vi.runAllTimers();

        expect(select).not.toHaveBeenCalled();
    });

    it('keeps a newer cursor move when the canvas shows what the editor selected', () => {
        click('a');
        vi.runAllTimers();
        click('b');

        sync.reveal({ kind: 'nodes', id: 'a' });
        vi.runAllTimers();

        expect(select).toHaveBeenLastCalledWith({ kind: 'nodes', id: 'b' });
    });
});
