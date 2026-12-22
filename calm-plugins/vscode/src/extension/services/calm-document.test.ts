import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { calmStatus, isCalmDocument, trackCalmDocuments } from './calm-document';

const metaSchema = 'https://calm.finos.org/release/1.2/meta/calm.json';
const element = { 'unique-id': 'a' };

function textDocument(fsPath: string, text = ''): vscode.TextDocument {
    return { uri: vscode.Uri.file(fsPath), getText: () => text } as unknown as vscode.TextDocument;
}

describe('calmStatus by content', () => {
    it.each([
        ['nodes', { nodes: [element] }],
        ['relationships', { relationships: [element] }],
        ['flows', { flows: [element] }],
        ['the CALM meta-schema', { $schema: metaSchema }],
    ])('accepts a document with %s', (_reason, content) => {
        expect(calmStatus(textDocument('/w/a.json', JSON.stringify(content)))).toBe(true);
    });

    it.each([
        ['an empty file', ''],
        ['null', 'null'],
        ['a package manifest', '{"name":"app"}'],
        ['another graph format', '{"nodes":[{"id":"a"},null]}'],
        ['a pattern', JSON.stringify({ $schema: metaSchema, properties: { nodes: {} } })],
        ['another meta-schema', '{"$schema":"https://json-schema.org/draft/2020-12/schema"}'],
    ])('rejects %s', (_reason, text) => {
        expect(calmStatus(textDocument('/w/a.json', text))).toBe(false);
    });

    it('cannot tell for JSON that does not parse', () => {
        expect(calmStatus(textDocument('/w/a.json', '{ nope'))).toBeUndefined();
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
        trackCalmDocuments({ subscriptions: [] } as never, () => {}, () => {});

        expect(patterns).toEqual([new vscode.RelativePattern(folder, 'models/*.json')]);
    });

    it.each(['create', 'delete', 'rename', 'folders'])('scans again on the %s event', async (event) => {
        const findFiles = vi.spyOn(vscode.workspace, 'findFiles').mockResolvedValue([]);
        trackCalmDocuments({ subscriptions: [] } as never, () => {}, () => {});
        findFiles.mockResolvedValue([vscode.Uri.file('/w/models/new.json')]);
        const execute = vi.spyOn(vscode.commands, 'executeCommand');

        events[event]!();

        await vi.waitFor(() =>
            expect(execute).toHaveBeenCalledWith('setContext', 'calm.documentPaths', ['/w/models/new.json'])
        );
    });
});

describe('trackCalmDocuments on an edit', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        (vscode.workspace as { textDocuments: unknown[] }).textDocuments = [];
    });

    function setUp() {
        let text = '{}';
        const document = { uri: vscode.Uri.file('/w/system.json'), getText: () => text };
        const other = { uri: vscode.Uri.file('/w/other.json'), getText: vi.fn(() => '{}') };
        (vscode.workspace as { textDocuments: unknown[] }).textDocuments = [document, other];
        let change: (event: { document: unknown }) => void = () => {};
        vi.spyOn(vscode.workspace, 'onDidChangeTextDocument').mockImplementation((listener) => {
            change = listener;
            return { dispose: () => {} };
        });
        const execute = vi.spyOn(vscode.commands, 'executeCommand');
        trackCalmDocuments({ subscriptions: [] } as never, () => {}, () => {});
        other.getText.mockClear();
        execute.mockClear();
        const edit = (next: string) => {
            text = next;
            change({ document });
        };
        return { edit, execute, other };
    }

    const architecture = '{"nodes":[{"unique-id":"a"}]}';

    it('updates the menus without a save, and parses only the edited file', () => {
        const { edit, execute, other } = setUp();

        edit(architecture);
        expect(execute).toHaveBeenLastCalledWith('setContext', 'calm.documentPaths', ['/w/system.json']);

        edit('{}');
        expect(execute).toHaveBeenLastCalledWith('setContext', 'calm.documentPaths', []);
        expect(other.getText).not.toHaveBeenCalled();
    });

    it('keeps the status while the text does not parse', () => {
        const { edit, execute } = setUp();
        edit(architecture);
        execute.mockClear();

        edit('{"nodes":[');

        expect(execute).not.toHaveBeenCalled();
    });
});
