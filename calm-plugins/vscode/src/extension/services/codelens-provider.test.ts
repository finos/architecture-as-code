import { describe, it, expect } from 'vitest';
import * as vscode from 'vscode';
import { CalmCanvasCodeLensProvider } from './codelens-provider';

function fakeDoc(text: string, fsPath = '/ws/arch.calm.json'): vscode.TextDocument {
    return {
        getText: () => text,
        positionAt: (offset: number) => ({
            line: text.slice(0, offset).split('\n').length - 1,
            character: 0,
        }),
        uri: vscode.Uri.file(fsPath),
    } as unknown as vscode.TextDocument;
}

describe('CalmCanvasCodeLensProvider', () => {
    const provider = new CalmCanvasCodeLensProvider();

    it('returns no lenses for invalid JSON', () => {
        expect(provider.provideCodeLenses(fakeDoc('{ not json'))).toEqual([]);
    });

    it('returns no lenses for a file that is not CALM', () => {
        expect(provider.provideCodeLenses(fakeDoc('{"foo":1}', '/ws/package.json'))).toEqual([]);
    });

    it('adds a lens to a document with only flows', () => {
        const doc = fakeDoc('{"flows":[{"unique-id":"f"}]}', '/ws/system.json');

        expect(provider.provideCodeLenses(doc)).toHaveLength(1);
    });

    it.each(['null', '{"nodes":{}}', '{"nodes":[null,{"unique-id":1}]}'])('skips bad entries in %s', (text) => {
        expect(provider.provideCodeLenses(fakeDoc(text))).toHaveLength(1);
    });

    it('adds a top-level "View in Canvas" lens for a CALM document', () => {
        const doc = fakeDoc(JSON.stringify({ nodes: [] }, null, 2));
        const lenses = provider.provideCodeLenses(doc);

        expect(lenses).toHaveLength(1);
        expect(lenses[0].command?.command).toBe('calm.openCanvas');
        expect(lenses[0].command?.title).toContain('View in CALM Canvas');
        expect(lenses[0].command?.arguments?.[0]).toBe(doc.uri);
    });

    it('adds one node-level lens per node with a unique-id', () => {
        const text = JSON.stringify(
            {
                nodes: [
                    { 'unique-id': 'svc-a' },
                    { 'unique-id': 'svc-b' },
                    { name: 'no-id' },
                ],
            },
            null,
            2
        );
        const lenses = provider.provideCodeLenses(fakeDoc(text));

        // 1 top-level + 2 node lenses (the node without unique-id is skipped)
        expect(lenses).toHaveLength(3);
        expect(
            lenses.every(
                (l) => l.command?.command === 'calm.openCanvas'
            )
        ).toBe(true);

        // The node lens is anchored on the line containing its unique-id.
        const svcALine =
            text.slice(0, text.indexOf('"unique-id": "svc-a"')).split('\n')
                .length - 1;
        const nodeLens = lenses[1] as unknown as {
            range: { startLine: number };
        };
        expect(nodeLens.range.startLine).toBe(svcALine);
    });

    it('keeps the lenses, at their new lines, while the text does not parse', () => {
        const provider = new CalmCanvasCodeLensProvider();
        let text = '{"nodes":[\n{"unique-id": "a"}]}';
        const doc = {
            uri: vscode.Uri.file('/ws/system.json'),
            getText: () => text,
            positionAt: (offset: number) => ({ line: text.slice(0, offset).split('\n').length - 1 }),
        } as unknown as vscode.TextDocument;
        const lines = () =>
            provider.provideCodeLenses(doc).map((lens) => (lens.range as unknown as { startLine: number }).startLine);
        expect(lines()).toEqual([0, 1]);

        text = '{"nodes":[\n\n{"unique-id": "a"}';
        expect(lines()).toEqual([0, 2]);

        text = '';
        expect(lines()).toEqual([]);
    });

    it('tells VS Code to ask again on refresh', () => {
        const provider = new CalmCanvasCodeLensProvider();
        let fired = 0;
        provider.onDidChangeCodeLenses(() => fired++);

        provider.refresh();

        expect(fired).toBe(1);
    });
});
