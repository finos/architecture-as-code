import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import type { HubClient } from './hub-client';
import { checkDocument, type ValidationInput } from './validation-check';
import { DEFAULT_DELAY_MS, TYPING_DELAY_MS, ValidationDiagnostics, type StandardControls } from './validation-diagnostics';

const node = { 'unique-id': 'api', 'node-type': 'service', name: 'API', description: 'd' };
const other = { ...node, 'unique-id': 'db' };
const link = (destination: string) => ({
    'unique-id': 'r',
    'relationship-type': { connects: { source: { node: 'api' }, destination: { node: destination } } },
});
const architecture = (destination = 'db', extra: object = {}) =>
    JSON.stringify({ nodes: [node, other], relationships: [link(destination)], ...extra }, null, 2);

interface FakeDocument {
    uri: vscode.Uri;
    text: string;
    getText(): string;
    positionAt(offset: number): number;
}

let folder: string;
let events: Record<string, (event: any) => void>;
let collection: vscode.DiagnosticCollection;
let service: ValidationDiagnostics;

const runner = { run: async (input: ValidationInput) => checkDocument(input), dispose: () => {} };

function start(hubStandardNodes: () => StandardControls[] = () => []): void {
    service = new ValidationDiagnostics(() => {}, hubStandardNodes, runner);
    service.start();
}

// An offset stands in for a position, so a range is `startLine` to `startCharacter`.
function open(text: string, name = 'a.calm.json', scheme = 'file'): FakeDocument {
    const uri = Object.assign(vscode.Uri.file(path.join(folder, name)), { scheme });
    const document = { uri, text, getText: () => document.text, positionAt: (offset: number) => offset };
    (vscode.workspace.textDocuments as unknown[]).push(document);
    (vscode.window.tabGroups.all as unknown[]).push({ tabs: [{ input: new (vscode as any).TabInputText(uri) }] });
    events.open!(document);
    return document;
}

const settle = () => vi.waitFor(async () => {
    await vi.advanceTimersByTimeAsync(TYPING_DELAY_MS);
});

async function results(document: FakeDocument) {
    await settle();
    return collection.get(document.uri as vscode.Uri) as vscode.Diagnostic[] | undefined;
}

const messages = async (document: FakeDocument) => (await results(document))?.map((d) => d.message);

const underlined = (document: FakeDocument, range: any) => document.text.slice(range.startLine, range.startCharacter);

function change(document: FakeDocument, text: string) {
    document.text = text;
    events.change!({ document, contentChanges: [{}] });
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'calm-diagnostics-')));
    events = {};
    const on = (name: string) => (listener: (event: any) => void) => {
        events[name] = listener;
        return { dispose: () => {} };
    };
    Object.assign(vscode.workspace, {
        workspaceFolders: [{ uri: vscode.Uri.file(folder) }],
        textDocuments: [],
        onDidOpenTextDocument: on('open'),
        onDidChangeTextDocument: on('change'),
        onDidCloseTextDocument: on('close'),
        onDidSaveTextDocument: on('save'),
        onDidChangeConfiguration: on('configuration'),
    });
    (vscode.window.tabGroups.all as unknown[]).length = 0;
    Object.assign(vscode.window.tabGroups, { onDidChangeTabs: on('tabs') });
    Object.assign(vscode.window, { onDidChangeActiveTextEditor: on('editor') });
    const create = vscode.languages.createDiagnosticCollection;
    vi.spyOn(vscode.languages, 'createDiagnosticCollection').mockImplementation((name) => (collection = create(name)));

    start();
});

afterEach(() => {
    service.dispose();
    fs.rmSync(folder, { recursive: true, force: true });
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('ValidationDiagnostics', () => {
    it('reports the reference to an unknown node, and underlines it', async () => {
        const document = open(architecture('nope'));

        const [error] = (await results(document))!;

        expect(error).toMatchObject({ severity: vscode.DiagnosticSeverity.Error, source: 'CALM' });
        expect(error!.message).toContain('references unknown node "nope"');
        expect(underlined(document, error!.range)).toBe('"nope"');
    });

    it('links a duplicate unique-id to its first use', async () => {
        const document = open(JSON.stringify({ nodes: [node, node] }));

        const duplicate = (await results(document))!.find((d) => d.message.startsWith('Duplicate'))!;

        expect(underlined(document, duplicate.relatedInformation![0]!.location.range)).toBe('"api"');
    });

    it('validates documents that are open at the start', async () => {
        const document = open(architecture('nope'));
        service.dispose();
        start();

        expect(await messages(document)).not.toHaveLength(0);
    });

    it('waits for a pause in typing', async () => {
        const document = open(architecture());
        await settle();

        change(document, architecture('nope'));
        await vi.advanceTimersByTimeAsync(TYPING_DELAY_MS - 1);
        expect(collection.get(document.uri as vscode.Uri)).toEqual([]);

        expect((await messages(document))![0]).toContain('unknown node');
    });

    it('keeps the last results while the text does not parse, and clears them for no text', async () => {
        const document = open(architecture('nope'));
        const before = await messages(document);

        change(document, '{ "nodes": [');
        expect(await messages(document)).toEqual(before);

        change(document, '');
        expect(await messages(document)).toBeUndefined();
    });

    it.each([
        ['a pattern', JSON.stringify({ type: 'object', properties: { nodes: {} } })],
        ['a timeline', JSON.stringify({ moments: [] })],
        ['a list', '[]'],
    ])('does not report %s', async (_name, text) => {
        expect(await results(open(text))).toBeUndefined();
    });

    it.each([
        ['JSON that is not CALM', '{ "name": "app" }', 'package.json', 'file'],
        ['the old side of a diff', architecture('nope'), 'a.calm.json', 'git'],
    ])('does not validate %s', async (_name, text, name, scheme) => {
        expect(await results(open(text, name, scheme))).toBeUndefined();
    });

    it('validates a file with CALM content, whatever its name, until the content changes', async () => {
        const document = open(architecture('nope'), 'system.json');
        expect(await messages(document)).not.toHaveLength(0);

        change(document, '{ "name": "app" }');

        expect(await results(document)).toBeUndefined();
    });

    it('does not validate a file that is not CALM when its text parses again', async () => {
        const text = '{ "nodes": [ { "name": "storage" } ] }';
        const document = open(text, 'data.json');
        await settle();

        change(document, text.slice(0, -1));
        await vi.advanceTimersByTimeAsync(DEFAULT_DELAY_MS);
        change(document, text);

        expect(await messages(document)).toBeUndefined();
    });

    it('clears the results when the last tab closes, and does not bring them back', async () => {
        const document = open(architecture('nope'));
        await settle();

        (vscode.window.tabGroups.all as unknown[]).length = 0;
        events.tabs!({ closed: [{ input: new (vscode as any).TabInputText(document.uri) }] });
        events.save!({ uri: vscode.Uri.file('/x/pattern.json') });

        expect(await results(document)).toBeUndefined();
    });

    it('clears the results when the document closes', async () => {
        const document = open(architecture('nope'));
        await settle();

        events.close!(document);

        expect(await results(document)).toBeUndefined();
    });

    it('validates against the release of the pattern, and again when a file changes', async () => {
        const pattern = path.join(folder, 'p.json');
        const write = (release: string) => fs.writeFileSync(pattern, JSON.stringify({
            $schema: `https://calm.finos.org/release/${release}/meta/calm.json`,
        }));
        const warning = 'Cannot get a CALM release';
        const document = open(architecture('db', { $schema: './p.json' }));
        await vi.waitFor(async () => expect((await messages(document))?.[0]).toContain(warning));

        write('1.4');
        events.save!({ uri: vscode.Uri.file(pattern) });

        await vi.waitFor(async () => expect(await messages(document)).toEqual([]));
    });

    it('checks the config of a control against its local requirement', async () => {
        fs.writeFileSync(path.join(folder, 'tls.requirement.json'), JSON.stringify({
            type: 'object', title: 'TLS', properties: { version: { enum: ['1.3'] } },
        }));
        const controls = { tls: { description: 'd', requirements: [{ 'requirement-url': 'tls.requirement.json', config: { version: '1.0' } }] } };
        const document = open(architecture('db', { controls }));

        await vi.waitFor(async () => expect(await messages(document))
            .toEqual(['Control "tls" on the architecture: property "version" must be one of: 1.3']));
        expect(underlined(document, (await results(document))![0]!.range)).toBe('"config"');
    });

    it('checks the config of the second requirement of a control', async () => {
        const schema = (version: string) => JSON.stringify({ type: 'object', title: 'TLS', properties: { version: { enum: [version] } } });
        fs.writeFileSync(path.join(folder, 'tls.requirement.json'), schema('1.3'));
        fs.writeFileSync(path.join(folder, 'mtls.requirement.json'), schema('2.0'));
        const requirements = [
            { 'requirement-url': 'tls.requirement.json', config: { version: '1.3' } },
            { 'requirement-url': 'mtls.requirement.json', config: { version: '1.0' } },
        ];
        const document = open(architecture('db', { controls: { tls: { description: 'd', requirements } } }));

        await vi.waitFor(async () => expect(await messages(document))
            .toEqual(['Control "tls" on the architecture: property "version" must be one of: 2.0']));
        expect((await results(document))![0]!.range).toMatchObject({ startLine: document.text.lastIndexOf('"config"') });
    });

    it('drops a slow result for text that has since changed', async () => {
        let answer: (schema: unknown) => void = () => {};
        const hub = {
            getBaseUrl: () => 'https://hub.example.com',
            getDocument: () => new Promise((resolve) => (answer = resolve)),
        } as unknown as HubClient;
        service.setHubClient(hub);
        const document = open(architecture('nope', { $schema: 'https://hub.example.com/p' }));
        await vi.advanceTimersByTimeAsync(DEFAULT_DELAY_MS);

        change(document, architecture('db'));
        await vi.advanceTimersByTimeAsync(TYPING_DELAY_MS);
        answer({ $schema: 'https://calm.finos.org/release/1.4/meta/calm.json' });

        await vi.waitFor(async () => expect(await messages(document)).toEqual([]));
    });

    it('drops the first result of a file that no longer has CALM content', async () => {
        let answer = () => {};
        vi.spyOn(runner, 'run').mockImplementation((input) => new Promise((resolve) => (answer = () => resolve(checkDocument(input)))));
        const document = open(architecture('nope'), 'system.json');
        await vi.waitFor(() => expect(runner.run).toHaveBeenCalled());

        change(document, '{ "name": "app" }');
        answer();

        expect(await results(document)).toBeUndefined();
    });

    it('reports a validation that does not end, and does not count the document as checked', async () => {
        vi.spyOn(runner, 'run').mockRejectedValue(new Error('too slow'));
        const document = open(architecture('nope'));

        expect(await messages(document)).toEqual(['too slow']);
        expect(service.resultFor(document.uri as vscode.Uri)!.canvas).toMatchObject({ warnings: 1, checked: { nodes: 0, controls: 0 } });
    });

    it('keeps the results of the canvas document when it has no tab', async () => {
        const document = open(architecture('nope'));
        service.setCanvasDocument(document as unknown as vscode.TextDocument);
        await settle();

        (vscode.window.tabGroups.all as unknown[]).length = 0;
        events.tabs!({ closed: [{ input: new (vscode as any).TabInputText(document.uri) }] });
        // VS Code removes a document that it closes.
        (vscode.workspace.textDocuments as unknown[]).length = 0;
        events.close!(document);
        expect(await messages(document)).not.toHaveLength(0);

        service.setCanvasDocument(undefined);
        expect(await results(document)).toBeUndefined();
    });

    it('tells listeners about each result', async () => {
        const listener = vi.fn();
        service.onDidValidate(listener);

        const document = open(architecture());
        await settle();

        expect(listener).toHaveBeenCalledWith(document.uri);
        expect(service.resultFor(document.uri as vscode.Uri)).toEqual({
            issues: [], canvas: { nodes: {}, errors: 0, warnings: 0, checked: { nodes: 2, controls: 0 } },
        });
    });

    it.each([
        ['an object', { 'source-standard-node': 'std' }],
        ['a list', [{ cost: 'x' }, { 'source-standard-node': 'std' }]],
    ])('checks the controls that a node with %s of metadata inherits, against the node', async (_shape, metadata) => {
        const standard = {
            id: 'std',
            controls: { tls: { description: 'd', requirements: [{ 'requirement-url': 'tls.requirement.json' }] } },
        };
        fs.writeFileSync(path.join(folder, 'tls.requirement.json'), JSON.stringify({ type: 'object', title: 'TLS', properties: { version: {} }, required: ['version'] }));
        service.dispose();
        start(() => [standard]);

        const inheriting = { ...node, metadata };
        const document = open(JSON.stringify({ nodes: [inheriting, other], relationships: [link('db')] }, null, 2));

        await vi.waitFor(async () => expect(await messages(document))
            .toEqual(['Control "tls" on "API": property "version" is required (inherited from standard node "std")']));
        expect(underlined(document, (await results(document))![0]!.range)).toBe('"api"');
    });

    it.each([
        ['a workspace file', {}, ['Control "tls" on "API": property "version" is required (inherited from standard node "std")']],
        ['only a Hub Standard of that name', { namespace: 'acme' }, []],
    ])('takes the controls of a plain definition-id from %s', async (_name, origin, expected) => {
        const standard = {
            id: 'std',
            ...origin,
            controls: { tls: { description: 'd', requirements: [{ 'requirement-url': 'tls.requirement.json' }] } },
        };
        fs.writeFileSync(path.join(folder, 'tls.requirement.json'), JSON.stringify({ type: 'object', title: 'TLS', properties: { version: {} }, required: ['version'] }));
        service.dispose();
        start(() => [standard]);

        const document = open(JSON.stringify({ nodes: [{ ...node, 'definition-id': 'std' }, other], relationships: [link('db')] }));
        await settle();

        await vi.waitFor(async () => expect(await messages(document)).toEqual(expected));
    });

    it('takes the controls of the older key from a Hub Standard', async () => {
        const standard = {
            id: 'std',
            namespace: 'acme',
            controls: { tls: { description: 'd', requirements: [{ 'requirement-url': 'tls.requirement.json' }] } },
        };
        fs.writeFileSync(path.join(folder, 'tls.requirement.json'), JSON.stringify({ type: 'object', title: 'TLS', properties: { version: {} }, required: ['version'] }));
        service.dispose();
        start(() => [standard]);

        const document = open(JSON.stringify({ nodes: [{ ...node, metadata: { 'source-standard-node': 'std' } }, other], relationships: [link('db')] }));

        await vi.waitFor(async () => expect(await messages(document)).toHaveLength(1));
    });

    it('puts the problems of a relationship on the nodes it connects, and counts those with no node', async () => {
        const typo = { 'unique-id': 'typo', 'relationship-type': { conects: {} } };
        const document = open(JSON.stringify({ nodes: [node, other], relationships: [link('nope'), { ...link('api'), 'unique-id': 'self' }, { ...link('db'), 'unique-id': 'ok' }, typo] }));
        await settle();

        const { canvas } = service.resultFor(document.uri as vscode.Uri)!;

        expect(canvas.nodes.api!.errors).toContainEqual(expect.stringContaining('unknown node "nope"'));
        expect(canvas.nodes.api!.warnings).toEqual([expect.stringContaining('connects a node to itself')]);
        expect(canvas.nodes.db).toBeUndefined();
        expect(canvas.errors).toBe((await results(document))!.filter((d) => d.severity === vscode.DiagnosticSeverity.Error).length);
    });
});
