import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { hasCalmContent, isCalmDocument, trackCalmDocuments } from './calm-document';

const metaSchema = 'https://calm.finos.org/release/1.2/meta/calm.json';
const element = { 'unique-id': 'a' };

function textDocument(fsPath: string, text = ''): vscode.TextDocument {
    return { uri: vscode.Uri.file(fsPath), getText: () => text } as unknown as vscode.TextDocument;
}

describe('hasCalmContent', () => {
    it.each([
        ['nodes', { nodes: [element] }],
        ['relationships', { relationships: [element] }],
        ['flows', { flows: [element] }],
        ['the CALM meta-schema', { $schema: metaSchema }],
    ])('accepts a document with %s', (_reason, content) => {
        expect(hasCalmContent(JSON.stringify(content))).toBe(true);
    });

    it.each([
        ['invalid JSON', '{ nope'],
        ['null', 'null'],
        ['a package manifest', '{"name":"app"}'],
        ['another graph format', '{"nodes":[{"id":"a"},null]}'],
        ['a pattern', JSON.stringify({ $schema: metaSchema, properties: { nodes: {} } })],
        ['another meta-schema', '{"$schema":"https://json-schema.org/draft/2020-12/schema"}'],
    ])('rejects %s', (_reason, text) => {
        expect(hasCalmContent(text)).toBe(false);
    });
});

describe('isCalmDocument', () => {
    afterEach(() => vi.restoreAllMocks());

    it.each(['/w/a.calm.json', '/w/deep/a.architecture.json'])('accepts %s by default', (fsPath) => {
        expect(isCalmDocument(textDocument(fsPath))).toBe(true);
    });

    it.each([{ value: 'a string' }, { value: null }])('uses the defaults for the setting $value', ({ value }) => {
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({ get: () => value } as never);

        expect(isCalmDocument(textDocument('/w/a.calm.json'))).toBe(true);
    });

    it('rejects a file that is not .json', () => {
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({ get: () => ['**/*', 1] } as never);

        expect(isCalmDocument(textDocument('/w/README.md'))).toBe(false);
    });

    it('rejects other files without CALM content', () => {
        expect(isCalmDocument(textDocument('/w/a.json', '{}'))).toBe(false);
    });

    it('accepts the files that calm.files.globs names', () => {
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
            get: () => ['**/models/*.json'],
        } as never);

        expect(isCalmDocument(textDocument('/w/models/a.json'))).toBe(true);
        expect(isCalmDocument(textDocument('/w/a.calm.json'))).toBe(false);
    });
});

describe('trackCalmDocuments', () => {
    const folder = { uri: vscode.Uri.file('/w') };
    let events: Record<string, () => void>;
    let patterns: unknown[];

    beforeEach(() => {
        events = {};
        patterns = [];
        const on = (name: string) => (listener: () => void) => {
            events[name] = listener;
            return { dispose: () => {} };
        };
        (vscode.workspace as { workspaceFolders: unknown }).workspaceFolders = [folder];
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({ get: () => ['models/*.json'] } as never);
        vi.spyOn(vscode.workspace, 'createFileSystemWatcher').mockImplementation(((pattern: unknown) => {
            patterns.push(pattern);
            return { onDidCreate: on('create'), onDidDelete: on('delete'), dispose: () => {} };
        }) as never);
        vi.spyOn(vscode.workspace, 'onDidRenameFiles').mockImplementation(on('rename'));
        vi.spyOn(vscode.workspace, 'onDidChangeWorkspaceFolders').mockImplementation(on('folders'));
    });

    afterEach(() => {
        vi.restoreAllMocks();
        (vscode.workspace as { workspaceFolders: unknown }).workspaceFolders = [];
    });

    it('watches each glob from the workspace folder', () => {
        trackCalmDocuments({ subscriptions: [] } as never, () => {});

        expect(patterns).toEqual([new vscode.RelativePattern(folder, 'models/*.json')]);
    });

    it.each(['create', 'delete', 'rename', 'folders'])('scans again on the %s event', async (event) => {
        const findFiles = vi.spyOn(vscode.workspace, 'findFiles').mockResolvedValue([]);
        trackCalmDocuments({ subscriptions: [] } as never, () => {});
        findFiles.mockResolvedValue([vscode.Uri.file('/w/models/new.json')]);
        const execute = vi.spyOn(vscode.commands, 'executeCommand');

        events[event]!();

        await vi.waitFor(() =>
            expect(execute).toHaveBeenCalledWith('setContext', 'calm.documentPaths', ['/w/models/new.json'])
        );
    });
});
