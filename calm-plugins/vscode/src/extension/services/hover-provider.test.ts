import { describe, expect, it } from 'vitest';
import * as vscode from 'vscode';
import { CalmHoverProvider } from './hover-provider';

const model = JSON.stringify({
    nodes: [{ 'unique-id': 'svc.a', name: 'Service' }],
    relationships: [{ 'unique-id': 'r', 'relationship-type': { interacts: { nodes: ['svc.a'] } } }],
});

function hover(text: string, token: string | undefined, fsPath = '/w/system.json') {
    const document = {
        uri: vscode.Uri.file(fsPath),
        getText: (range?: unknown) => (range ? token : text),
        getWordRangeAtPosition: () => (token === undefined ? undefined : {}),
    } as unknown as vscode.TextDocument;
    const result = new CalmHoverProvider().provideHover(document, {} as vscode.Position);
    return (result?.contents as unknown as vscode.MarkdownString | undefined)?.value;
}

describe('CalmHoverProvider', () => {
    it('shows the id under the cursor', () => {
        expect(hover(model, '"svc.a"')).toBe('CALM id: svc.a');
    });

    it.each([
        ['a string that is not an id', model, '"Service"'],
        ['no string at the position', model, undefined],
        ['a document that is not CALM', '{"unique-id":"x"}', '"x"'],
    ])('shows nothing for %s', (_reason, text, token) => {
        expect(hover(text, token)).toBeUndefined();
    });

    it('shows nothing while the document does not parse', () => {
        expect(hover('{ nope', '"svc.a"', '/w/a.calm.json')).toBeUndefined();
    });
});
