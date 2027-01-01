import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { CanvasPanel } from './canvas-panel';
import { StandardViewer } from '../services/standard-viewer';
import type { HubClient } from '../services/hub-client';
import { ShaCacheService } from '../services/sha-cache-service';
import type { ExtToWebviewMessage, WebviewToExtMessage } from '../types/messages';

describe('CanvasPanel current integration', () => {
    it('sends standard nodes using the current message contract', () => {
        const nodes = [{ id: 'svc', name: 'Service', controls: {} }];
        const postMessage = vi.fn();
        const harness = {
            assetService: { getStandardNodes: () => nodes, getPatterns: () => [] },
            log: { appendLine: vi.fn() },
            postMessage,
        };
        Reflect.apply(Reflect.get(CanvasPanel.prototype, 'sendAssets'), harness, []);
        expect(postMessage).toHaveBeenCalledWith({ type: 'standardNodesLoaded', nodes });
    });

    it('exports flows through the production pattern save handler', async () => {
        vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('Checkout');
        const handleSavePattern = vi.fn();
        const flows = [{
            'unique-id': 'checkout', name: 'Checkout', description: '',
            transitions: [{ 'relationship-unique-id': 'request', 'sequence-number': 1, description: 'Call' }],
        }];
        await Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleExportPattern'), { handleSavePattern }, [
            JSON.stringify({ nodes: [], relationships: [], flows }),
        ]);
        expect(handleSavePattern).toHaveBeenCalledWith('checkout.pattern.json', expect.any(String));
        const pattern = JSON.parse(handleSavePattern.mock.calls[0][1]);
        expect(pattern.required).toContain('flows');
        expect(pattern.properties.flows.prefixItems[0].properties['unique-id'].const).toBe('checkout');
    });

    it('reports invalid pattern JSON instead of saving it', async () => {
        vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('Checkout');
        const error = vi.spyOn(vscode.window, 'showErrorMessage');
        const handleSavePattern = vi.fn();
        await Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleExportPattern'), { handleSavePattern }, ['invalid']);
        expect(error).toHaveBeenCalledWith('Cannot export pattern: invalid document JSON');
        expect(handleSavePattern).not.toHaveBeenCalled();
    });

    it('keeps canvas edits unsaved and preserves the submitted flow JSON', () => {
        const applyEdit = vi.spyOn(vscode.workspace, 'applyEdit');
        const save = vi.fn();
        const json = JSON.stringify({ nodes: [], relationships: [], flows: [{ 'unique-id': 'flow' }] });
        const harness = {
            currentDocument: { uri: vscode.Uri.file('model.calm.json'), getText: () => '{}', positionAt: () => ({ line: 0, character: 0 }), save },
            syncCoordinator: { canvasChanged: () => true },
            pendingCanvasEdits: [],
            applyPendingCanvasEdits: Reflect.get(CanvasPanel.prototype, 'applyPendingCanvasEdits'),
        };
        Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleCanvasChanged'), harness, [json, '{}']);
        expect(applyEdit).toHaveBeenCalledOnce();
        expect(save).not.toHaveBeenCalled();
    });

    it('does not write over text that is not valid JSON', () => {
        const applyEdit = vi.spyOn(vscode.workspace, 'applyEdit');
        const warning = vi.spyOn(vscode.window, 'showWarningMessage');
        const harness = {
            currentDocument: { uri: vscode.Uri.file('model.calm.json'), getText: () => '{ "nodes": [', positionAt: () => 0 },
            syncCoordinator: { canvasChanged: () => true },
            pendingCanvasEdits: [],
            applyPendingCanvasEdits: Reflect.get(CanvasPanel.prototype, 'applyPendingCanvasEdits'),
        };
        Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleCanvasChanged'), harness, ['{}', '{}']);
        expect(applyEdit).not.toHaveBeenCalled();
        expect(warning).toHaveBeenCalledOnce();
    });

    it('does not write over text that the canvas has not seen, and shows it', () => {
        const applyEdit = vi.spyOn(vscode.workspace, 'applyEdit');
        const postMessage = vi.fn();
        const harness = {
            currentDocument: { uri: vscode.Uri.file('model.calm.json'), getText: () => '{"name":"typed"}', positionAt: () => 0 },
            syncCoordinator: { canvasChanged: () => true },
            pendingCanvasEdits: [],
            applyPendingCanvasEdits: Reflect.get(CanvasPanel.prototype, 'applyPendingCanvasEdits'),
            log: { appendLine: () => undefined },
            postMessage,
        };
        Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleCanvasChanged'), harness, ['{"name":"old","x":1}', '{"name":"old"}']);
        expect(applyEdit).not.toHaveBeenCalled();
        expect(postMessage).toHaveBeenCalledWith({ type: 'modelUpdated', json: '{"name":"typed"}', source: 'text-editor' });
    });

    it('sends unsaved editor changes once the typing stops, but not its own writes', () => {
        vi.useFakeTimers();
        const postMessage = vi.fn();
        let text = '{}';
        const document = { uri: vscode.Uri.file('model.calm.json'), getText: () => text };
        const harness = { currentDocument: document, currentReadonly: false, applyingCanvasEdits: true, postMessage };
        const change = () => Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleTextChanged'), harness, [document]);

        change();
        harness.applyingCanvasEdits = false;
        change();
        text = '{"nodes":[]}';
        change();
        vi.runAllTimers();
        vi.useRealTimers();

        expect(postMessage.mock.calls).toEqual([[{ type: 'modelUpdated', json: text, source: 'text-editor' }]]);
    });
});

function makeDoc(filePath: string, initialText: string) {
    let text = initialText;
    return {
        uri: vscode.Uri.file(filePath),
        getText: () => text,
        setText: (next: string) => {
            text = next;
        },
        positionAt: (offset: number) => offset,
    };
}

describe('CanvasPanel Generate Spec', () => {
    afterEach(() => {
        vscode.workspace.workspaceFolders = [];
        vi.restoreAllMocks();
    });

    it('warns when the workspace prompt is missing', async () => {
        vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file('/workspace') }];
        vi.spyOn(vscode.workspace, 'findFiles').mockResolvedValue([]);
        const warning = vi.spyOn(vscode.window, 'showWarningMessage');
        const execute = vi.spyOn(vscode.commands, 'executeCommand');

        await Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleGenerateSpec'), {
            currentDocument: { uri: vscode.Uri.file('/workspace/architecture.calm.json') },
        }, []);

        expect(warning).toHaveBeenCalledWith(expect.stringContaining('.github/agents/calm-prompts/solution-design-creation.md'));
        expect(execute).not.toHaveBeenCalled();
    });

    it('opens standard Copilot Chat with the workspace prompt path', async () => {
        const workspaceUri = vscode.Uri.file('/workspace');
        const promptPath = '/workspace/.github/agents/calm-prompts/solution-design-creation.md';
        vscode.workspace.workspaceFolders = [{ uri: workspaceUri }];
        vi.spyOn(vscode.workspace, 'findFiles').mockResolvedValue([vscode.Uri.file(promptPath)]);
        vi.spyOn(vscode.commands, 'getCommands').mockResolvedValue(['workbench.action.chat.open']);
        const execute = vi.spyOn(vscode.commands, 'executeCommand');

        await Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleGenerateSpec'), {
            currentDocument: { uri: vscode.Uri.file('/workspace/architecture.calm.json') },
        }, []);

        expect(execute).toHaveBeenCalledWith('workbench.action.chat.open', expect.objectContaining({
            query: expect.stringContaining(promptPath),
        }));
        const request = execute.mock.calls[0]?.[1] as { query: string };
        expect(request.query).not.toContain('@CALM');
    });
});

describe('CanvasPanel detailed-architecture navigation (#3654)', () => {
    let tmpDir: string;
    let parentPath: string;
    let childPath: string;
    let standardNodePath: string;
    let docs: Map<string, ReturnType<typeof makeDoc>>;
    let shownDocs: Array<{ uri: string; column: vscode.ViewColumn | undefined }>;
    let appliedEdits: Array<{ uri: string; newText: string }>;
    let postedMessages: ExtToWebviewMessage[];
    let messageHandler: ((msg: WebviewToExtMessage) => void) | undefined;
    let saveListeners: Array<(doc: { uri: vscode.Uri }) => void>;
    let panel: CanvasPanel;
    let standardViewer: StandardViewer;

    const parentContent = JSON.stringify({
        nodes: [
            {
                'unique-id': 'calm-hub',
                'node-type': 'service',
                name: 'CALM Hub API',
                description: 'Hub service',
                details: {
                    'detailed-architecture': 'calm-hub-detail.architecture.json',
                },
            },
        ],
        relationships: [],
    });

    const childContent = JSON.stringify({
        nodes: [
            {
                'unique-id': 'calm-hub-resources',
                'node-type': 'service',
                name: 'REST Resources Layer',
                description: 'JAX-RS resources',
            },
        ],
        relationships: [],
    });

    const standardNodeContent = JSON.stringify({
        nodes: [
            {
                'unique-id': 'std-svc',
                'node-type': 'service',
                name: 'Standard Service',
                description: 'Standard node',
            },
        ],
        relationships: [],
    });

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-canvas-panel-'));
        const sandboxDir = path.join(tmpDir, 'sandbox');
        const stdDir = path.join(tmpDir, 'standard-nodes');
        fs.mkdirSync(sandboxDir, { recursive: true });
        fs.mkdirSync(stdDir, { recursive: true });

        // Write files before resolving real paths so macOS /var -> /private/var matches
        fs.writeFileSync(path.join(sandboxDir, 'calm-3.architecture.json'), parentContent);
        fs.writeFileSync(path.join(sandboxDir, 'calm-hub-detail.architecture.json'), childContent);
        fs.writeFileSync(path.join(stdDir, 'std-svc.calm.json'), standardNodeContent);

        parentPath = fs.realpathSync(path.join(sandboxDir, 'calm-3.architecture.json'));
        childPath = fs.realpathSync(path.join(sandboxDir, 'calm-hub-detail.architecture.json'));
        standardNodePath = fs.realpathSync(path.join(stdDir, 'std-svc.calm.json'));

        docs = new Map([
            [parentPath, makeDoc(parentPath, parentContent)],
            [childPath, makeDoc(childPath, childContent)],
            [standardNodePath, makeDoc(standardNodePath, standardNodeContent)],
        ]);
        shownDocs = [];
        appliedEdits = [];
        postedMessages = [];
        messageHandler = undefined;
        saveListeners = [];
        vscode.window.visibleTextEditors = [];
        vscode.window.activeTextEditor = undefined;

        vscode.workspace.onDidSaveTextDocument = (cb: (doc: { uri: vscode.Uri }) => void) => {
            saveListeners.push(cb);
            return { dispose: () => {} };
        };

        vscode.workspace.workspaceFolders = [
            { uri: vscode.Uri.file(fs.realpathSync(tmpDir)) },
        ];

        vscode.workspace.openTextDocument = async (uri: vscode.Uri) => {
            const existing = docs.get(uri.fsPath);
            if (existing) return existing;
            const diskText = fs.readFileSync(uri.fsPath, 'utf-8');
            const created = makeDoc(uri.fsPath, diskText);
            docs.set(uri.fsPath, created);
            return created;
        };

        vscode.workspace.fs.readFile = async (uri: vscode.Uri) =>
            Buffer.from(fs.readFileSync(uri.fsPath, 'utf-8'));

        vscode.workspace.applyEdit = async (edit: vscode.WorkspaceEdit) => {
            for (const entry of edit.edits) {
                const uri = (entry.uri as vscode.Uri).fsPath;
                const doc = docs.get(uri);
                // The mock Range stores the two offsets in its first two fields
                const { startLine: start, startCharacter: end } = entry.range as unknown as {
                    startLine: number;
                    startCharacter: number;
                };
                const text = doc?.getText() ?? '';
                const newText = text.slice(0, start) + entry.newText + text.slice(end);
                appliedEdits.push({ uri, newText });
                doc?.setText(newText);
            }
            return true;
        };

        (vscode.window as unknown as { showTextDocument: unknown }).showTextDocument = async (
            doc: { uri: vscode.Uri },
            column?: vscode.ViewColumn
        ) => {
            shownDocs.push({ uri: doc.uri.fsPath, column });
            return undefined;
        };

        (vscode.window as unknown as { createWebviewPanel: unknown }).createWebviewPanel = () => ({
            webview: {
                html: '',
                cspSource: 'vscode-webview:',
                asWebviewUri: (uri: vscode.Uri) => uri,
                postMessage: async (msg: ExtToWebviewMessage) => {
                    postedMessages.push(msg);
                    return true;
                },
                onDidReceiveMessage: (cb: (msg: WebviewToExtMessage) => void) => {
                    messageHandler = cb;
                    return { dispose: () => {} };
                },
            },
            reveal: () => {},
            onDidDispose: () => ({ dispose: () => {} }),
            dispose: () => {},
        });

        const context = {
            subscriptions: [],
            extensionUri: vscode.Uri.file('/tmp/ext'),
        } as unknown as vscode.ExtensionContext;

        standardViewer = new StandardViewer(context.subscriptions);
        panel = new CanvasPanel(
            context,
            vscode.window.createOutputChannel('test'),
            standardViewer
        );
    });

    afterEach(() => {
        panel.dispose();
        fs.rmSync(tmpDir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it.each([
        { groups: 1, applied: 1 },
        { groups: 2, applied: 0 },
    ])('sizes the columns once when the canvas loads with $groups editor group(s)', ({ groups, applied }) => {
        const execute = vi.spyOn(vscode.commands, 'executeCommand');
        const layouts = () => execute.mock.calls.filter(([command]) => command === 'vscode.setEditorLayout');
        vi.spyOn(vscode.window.tabGroups, 'all', 'get').mockReturnValue(
            Array.from({ length: groups }, () => ({ tabs: [] })) as unknown as typeof vscode.window.tabGroups.all,
        );
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);
        expect(layouts()).toHaveLength(0);

        messageHandler!({ type: 'ready' });
        messageHandler!({ type: 'ready' });

        expect(layouts()).toHaveLength(applied);
    });

    it.each([
        { tabs: 1, locks: 1 },
        { tabs: 2, locks: 0 },
    ])('locks the canvas group only when the canvas is alone in it ($tabs tabs)', async ({ tabs, locks }) => {
        const execute = vi.spyOn(vscode.commands, 'executeCommand');
        const webviewPanel = vscode.window.createWebviewPanel('calmCanvas', '', vscode.ViewColumn.One) as vscode.WebviewPanel;
        vscode.window.createWebviewPanel = () => Object.assign(webviewPanel, { active: true });
        vi.spyOn(vscode.window.tabGroups, 'activeTabGroup', 'get').mockReturnValue(
            { tabs: Array.from({ length: tabs }) } as unknown as vscode.TabGroup,
        );
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);

        messageHandler!({ type: 'ready' });
        messageHandler!({ type: 'ready' });

        await vi.waitFor(() => expect(
            execute.mock.calls.filter(([command]) => command === 'workbench.action.lockEditorGroup'),
        ).toHaveLength(locks));
    });

    it('tells the user when an action of the canvas fails (#4337)', async () => {
        const error = vi.spyOn(vscode.window, 'showErrorMessage');
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);
        vi.spyOn(vscode.commands, 'executeCommand').mockRejectedValue(new Error('EROFS: read-only file system'));

        messageHandler!({ type: 'requestImportBundle' });

        await vi.waitFor(() => expect(error).toHaveBeenCalledWith('CALM Canvas: EROFS: read-only file system'));
    });

    it('names the panel after the file that it shows', async () => {
        const webviewPanel = vscode.window.createWebviewPanel('calmCanvas', '', vscode.ViewColumn.One) as vscode.WebviewPanel;
        vscode.window.createWebviewPanel = () => webviewPanel;
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);

        messageHandler!({ type: 'drillInto', label: 'CALM Hub API', path: 'calm-hub-detail.architecture.json', calmType: 'service' });
        await vi.waitFor(() => expect(webviewPanel.title).toBe(`CALM Canvas — ${path.basename(childPath)}`));

        messageHandler!({ type: 'drillUp', index: 0 });
        await vi.waitFor(() => expect(webviewPanel.title).toBe(`CALM Canvas — ${path.basename(parentPath)}`));
    });

    it('opens the child detailed-architecture in the editor and applies subsequent canvas edits to the child, not the parent', async () => {
        const parentDoc = docs.get(parentPath)!;
        panel.reveal(parentDoc as unknown as vscode.TextDocument);

        messageHandler!({
            type: 'drillInto',
            label: 'CALM Hub API',
            path: 'calm-hub-detail.architecture.json',
            calmType: 'service',
        });

        await vi.waitFor(() => {
            expect(
                postedMessages.some((m) => m.type === 'drillResult')
            ).toBe(true);
        });

        expect(shownDocs).toEqual([
            { uri: childPath, column: vscode.ViewColumn.One },
        ]);

        const drillMsg = postedMessages.find((m) => m.type === 'drillResult');
        expect(drillMsg).toEqual({
            type: 'drillResult',
            json: childContent,
            label: 'CALM Hub API',
            filePath: childPath,
            readonly: false,
        });

        // Simulate ReactFlow layout/canvasChanged emission while viewing the child architecture
        const updatedChildJson = JSON.stringify({
            ...JSON.parse(childContent),
            metadata: { _layout: { 'calm-hub-resources': { x: 10, y: 20 } } },
        });
        messageHandler!({
            type: 'canvasChanged',
            json: updatedChildJson,
            base: childContent,
        });

        expect(appliedEdits).toEqual([
            { uri: childPath, newText: updatedChildJson },
        ]);
        expect(docs.get(parentPath)!.getText()).toBe(parentContent);
        expect(docs.get(childPath)!.getText()).toBe(updatedChildJson);
    });

    it('restores the parent document in the editor and canvas when drilling back up to Root', async () => {
        const parentDoc = docs.get(parentPath)!;
        panel.reveal(parentDoc as unknown as vscode.TextDocument);

        messageHandler!({
            type: 'drillInto',
            label: 'CALM Hub API',
            path: 'calm-hub-detail.architecture.json',
            calmType: 'service',
        });

        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true);
        });

        postedMessages.length = 0;
        shownDocs.length = 0;

        messageHandler!({
            type: 'drillUp',
            index: 0,
        });

        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(true);
        });

        expect(shownDocs).toEqual([
            { uri: parentPath, column: vscode.ViewColumn.One },
        ]);
        expect(postedMessages).toContainEqual({
            type: 'modelUpdated',
            json: parentContent,
            source: 'file',
            drillLevel: 0,
        });

        // Edits after drilling back to Root apply to the parent document
        const updatedParentJson = JSON.stringify({
            ...JSON.parse(parentContent),
            metadata: { _layout: { 'calm-hub': { x: 50, y: 60 } } },
        });
        messageHandler!({
            type: 'canvasChanged',
            json: updatedParentJson,
            base: parentContent,
        });

        expect(appliedEdits).toEqual([
            { uri: parentPath, newText: updatedParentJson },
        ]);
        expect(docs.get(parentPath)!.getText()).toBe(updatedParentJson);
        expect(docs.get(childPath)!.getText()).toBe(childContent);
    });

    it('applies canvas edits one at a time so quick successive changes leave valid JSON (#3972)', async () => {
        const parentDoc = docs.get(parentPath)!;
        panel.reveal(parentDoc as unknown as vscode.TextDocument);

        // Like VS Code, apply each edit asynchronously and only to the range it was given.
        // The canvas builds the range from two offsets, which the vscode mock Range stores
        // in its first two fields.
        const editRanges: Array<{ start: number; end: number }> = [];
        vscode.workspace.applyEdit = async (edit: vscode.WorkspaceEdit) => {
            await new Promise((r) => setTimeout(r, 5));
            const { edits } = edit as unknown as {
                edits: Array<{ uri: vscode.Uri; range: { startLine: number; startCharacter: number }; newText: string }>;
            };
            for (const entry of edits) {
                const range = entry.range;
                const start = range.startLine;
                const end = range.startCharacter;
                editRanges.push({ start, end });
                const doc = docs.get(entry.uri.fsPath)!;
                const text = doc.getText();
                doc.setText(text.slice(0, start) + entry.newText + text.slice(end));
            }
            return true;
        };

        const base = JSON.parse(parentContent);
        const longerJson = JSON.stringify(
            { ...base, metadata: { _layout: { 'calm-hub': { x: 10, y: 20, w: 400, h: 200 } } } },
            null,
            2
        );
        const intermediateJson = JSON.stringify({ ...base, metadata: { step: 'intermediate' } });
        const finalJson = JSON.stringify({ ...base, metadata: { step: 'final' } });

        messageHandler!({ type: 'canvasChanged', json: longerJson, base: parentContent });
        messageHandler!({ type: 'canvasChanged', json: intermediateJson, base: longerJson });
        messageHandler!({ type: 'canvasChanged', json: finalJson, base: intermediateJson });

        await vi.waitFor(() => {
            expect(docs.get(parentPath)!.getText().trimEnd()).toBe(finalJson);
        });
        expect(() => JSON.parse(docs.get(parentPath)!.getText())).not.toThrow();
        // The intermediate change is superseded by the final one while the first edit is in flight
        expect(editRanges).toHaveLength(2);
    });

    it.each([
        ['a node Standard in the editor', { default: { 'node-type': 'service' } }, 'editor'],
        ['a file with both forms in the editor', { default: { 'node-type': 'service' }, nodes: [{ 'node-type': 'service' }] }, 'editor'],
        ['a one-node file on the canvas', { nodes: [{ 'node-type': 'service' }] }, 'canvas'],
    ])('opens the file that the palette has: %s', async (_name, content, where) => {
        const folder = path.join(fs.realpathSync(tmpDir), 'standards');
        fs.mkdirSync(folder);
        const file = path.join(folder, 'std-svc.json');
        fs.writeFileSync(file, JSON.stringify(content));
        docs.set(file, makeDoc(file, JSON.stringify(content)));
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);
        const { assetService } = panel as unknown as { assetService: { getStandardNodes: () => unknown[] } };
        assetService.getStandardNodes = () => [{ id: 'std-svc', filePath: file }];

        messageHandler!({
            type: 'drillInto',
            label: 'Standard Service',
            path: 'standard-nodes/std-svc.calm.json',
            calmType: 'standard-node:std-svc',
        });

        if (where === 'editor') {
            await vi.waitFor(() => expect(shownDocs.map((d) => d.uri)).toEqual([file]));
            expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(false);
        } else {
            await vi.waitFor(() => expect(postedMessages.find((m) => m.type === 'drillResult'))
                .toMatchObject({ filePath: file, readonly: true }));
            expect(shownDocs).toEqual([]);
        }
    });

    const withPalette = (entry: { id: string; filePath: string }) => {
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);
        const { assetService } = panel as unknown as { assetService: { getStandardNodes: () => unknown[] } };
        assetService.getStandardNodes = () => [entry];
    };

    it('warns when the file of a palette entry cannot be opened', async () => {
        const warn = vi.spyOn(vscode.window, 'showWarningMessage');
        withPalette({ id: 'gone', filePath: path.join(tmpDir, 'standards', 'gone.json') });

        messageHandler!({ type: 'drillInto', label: 'Gone', path: 'standard-nodes/gone.calm.json', calmType: 'standard-node:gone' });

        await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('Cannot open')));
        expect(shownDocs).toEqual([]);
        expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(false);
    });

    it('follows a detailed-architecture link, whatever the palette has', async () => {
        withPalette({ id: 'service', filePath: standardNodePath });

        messageHandler!({ type: 'drillInto', label: 'Child', path: 'standard-nodes/service.calm.json', calmType: 'service' });
        messageHandler!({ type: 'drillInto', label: 'Child', path: 'calm-hub-detail.architecture.json', calmType: 'service' });

        await vi.waitFor(() => expect(postedMessages.find((m) => m.type === 'drillResult')).toMatchObject({ filePath: childPath }));
    });

    it('keeps standard-node drill-in read-only and blocks canvasChanged writes', async () => {
        const parentDoc = docs.get(parentPath)!;
        panel.reveal(parentDoc as unknown as vscode.TextDocument);

        messageHandler!({
            type: 'drillInto',
            label: 'Standard Service',
            path: 'standard-nodes/std-svc.calm.json',
            calmType: 'standard-node:std-svc',
        });

        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true);
        });

        expect(shownDocs).toEqual([]);
        const drillMsg = postedMessages.find((m) => m.type === 'drillResult');
        expect(drillMsg).toEqual({
            type: 'drillResult',
            json: standardNodeContent,
            label: 'Standard Service',
            filePath: standardNodePath,
            readonly: true,
        });

        messageHandler!({
            type: 'canvasChanged',
            json: standardNodeContent,
            base: parentContent,
        });

        expect(appliedEdits).toEqual([]);
        expect(docs.get(parentPath)!.getText()).toBe(parentContent);

        // Saving the parent document while viewing a read-only standard node does not overwrite the canvas view
        postedMessages.length = 0;
        for (const listener of saveListeners) {
            listener({ uri: vscode.Uri.file(parentPath) });
        }
        await new Promise((r) => setTimeout(r, 10));
        expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(false);
    });

    it('says nothing about the document of Export Bundle when the canvas shows it', async () => {
        const inform = vi.spyOn(vscode.window, 'showInformationMessage');
        inform.mockClear();
        const execute = vi.spyOn(vscode.commands, 'executeCommand');
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);

        messageHandler!({ type: 'requestExportBundle' });

        await vi.waitFor(() => expect(execute).toHaveBeenCalledWith('calm.exportBundle', docs.get(parentPath)!.uri));
        expect(inform).not.toHaveBeenCalled();
    });

    it('says which folder Export Bundle starts from while the canvas shows a node definition', async () => {
        const inform = vi.spyOn(vscode.window, 'showInformationMessage');
        const execute = vi.spyOn(vscode.commands, 'executeCommand');
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);
        messageHandler!({ type: 'drillInto', label: 'Std', path: 'standard-nodes/std-svc.calm.json', calmType: 'standard-node:std-svc' });
        await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true));

        messageHandler!({ type: 'requestExportBundle' });

        await vi.waitFor(() => expect(execute).toHaveBeenCalledWith('calm.exportBundle', docs.get(parentPath)!.uri));
        expect(inform).toHaveBeenCalledWith(`Export Bundle starts from the folder of ${path.basename(parentPath)}.`);
    });

    it('leaves no link in the Export Bundle message when the file name has brackets', async () => {
        const inform = vi.spyOn(vscode.window, 'showInformationMessage');
        const document = { ...docs.get(parentPath)!, uri: vscode.Uri.file('/workspace/[a](b).calm.json') };
        panel.reveal(document as unknown as vscode.TextDocument);
        messageHandler!({ type: 'drillInto', label: 'Std', path: 'standard-nodes/std-svc.calm.json', calmType: 'standard-node:std-svc' });
        await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true));

        messageHandler!({ type: 'requestExportBundle' });

        await vi.waitFor(() => expect(inform).toHaveBeenCalledWith('Export Bundle starts from the folder of a(b).calm.json.'));
    });

    it('reuses the root editor viewColumn when drilling in and back up', async () => {
        const parentDoc = docs.get(parentPath)!;
        vscode.window.visibleTextEditors = [
            { document: { uri: parentDoc.uri }, viewColumn: vscode.ViewColumn.Two },
        ];
        panel.reveal(parentDoc as unknown as vscode.TextDocument);

        messageHandler!({
            type: 'drillInto',
            label: 'CALM Hub API',
            path: 'calm-hub-detail.architecture.json',
            calmType: 'service',
        });
        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true);
        });

        expect(shownDocs).toEqual([
            { uri: childPath, column: vscode.ViewColumn.Two },
        ]);

        // Simulate user moving the child editor tab to ViewColumn.One before drilling back up
        vscode.window.visibleTextEditors = [
            { document: { uri: vscode.Uri.file(childPath) }, viewColumn: vscode.ViewColumn.One },
        ];

        shownDocs.length = 0;
        postedMessages.length = 0;
        messageHandler!({
            type: 'drillUp',
            index: 0,
        });
        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(true);
        });

        expect(shownDocs).toEqual([
            { uri: parentPath, column: vscode.ViewColumn.One },
        ]);
    });

    describe('when the canvas is the only editor group', () => {
        /** Opens the canvas beside the file, then closes the tab of the file: the canvas moves to the first column. */
        function openCanvasOnly() {
            const create = vscode.window.createWebviewPanel as unknown as () => vscode.WebviewPanel;
            const webviewPanel = create();
            vi.spyOn(vscode.window, 'createWebviewPanel').mockReturnValue(webviewPanel);
            const parentDoc = docs.get(parentPath)!;
            vscode.window.visibleTextEditors = [
                { document: { uri: parentDoc.uri }, viewColumn: vscode.ViewColumn.One },
            ];
            panel.reveal(parentDoc as unknown as vscode.TextDocument);
            vscode.window.visibleTextEditors = [];
            Object.assign(webviewPanel, { viewColumn: vscode.ViewColumn.One });
        }

        it('opens the files beside the canvas when drilling in and back up', async () => {
            openCanvasOnly();

            messageHandler!({
                type: 'drillInto',
                label: 'CALM Hub API',
                path: 'calm-hub-detail.architecture.json',
                calmType: 'service',
            });
            await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true));
            expect(shownDocs).toEqual([{ uri: childPath, column: vscode.ViewColumn.Beside }]);

            // The user closes that tab too
            shownDocs.length = 0;
            messageHandler!({ type: 'drillUp', index: 0 });
            await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(true));
            expect(shownDocs).toEqual([{ uri: parentPath, column: vscode.ViewColumn.Beside }]);
        });

        it('goes back up in the group that the detailed architecture opened in', async () => {
            openCanvasOnly();
            messageHandler!({
                type: 'drillInto',
                label: 'CALM Hub API',
                path: 'calm-hub-detail.architecture.json',
                calmType: 'service',
            });
            await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true));
            vscode.window.visibleTextEditors = [
                { document: { uri: vscode.Uri.file(childPath) }, viewColumn: vscode.ViewColumn.Two },
            ];

            shownDocs.length = 0;
            messageHandler!({ type: 'drillUp', index: 0 });
            await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(true));
            expect(shownDocs).toEqual([{ uri: parentPath, column: vscode.ViewColumn.Two }]);
        });

        it.each([
            { type: 'saveStandardNode' as const, folder: 'standards', filename: 'gateway.json' },
            { type: 'savePattern' as const, folder: 'patterns', filename: 'web.pattern.json' },
        ])('opens the file of $type beside the canvas', async ({ type, folder, filename }) => {
            openCanvasOnly();
            const file = path.join(fs.realpathSync(tmpDir), folder, filename);
            docs.set(file, makeDoc(file, '{}'));
            vi.spyOn(vscode.workspace.fs, 'writeFile').mockResolvedValue(undefined);
            Object.assign(vscode.workspace.fs, {
                createDirectory: async () => {},
                stat: async () => { throw new Error('ENOENT'); },
            });

            messageHandler!({ type, filename, content: '{}' });

            await vi.waitFor(() => expect(shownDocs).toEqual([{ uri: file, column: vscode.ViewColumn.Beside }]));
        });
    });

    it('restores an intermediate detailed-architecture when drilling up to level > 0, and falls back to root if missing', async () => {
        const parentDoc = docs.get(parentPath)!;
        panel.reveal(parentDoc as unknown as vscode.TextDocument);

        // Drill into child architecture (level 1), then standard node (level 2)
        messageHandler!({
            type: 'drillInto',
            label: 'CALM Hub API',
            path: 'calm-hub-detail.architecture.json',
            calmType: 'service',
        });
        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true);
        });

        postedMessages.length = 0;
        messageHandler!({
            type: 'drillInto',
            label: 'Standard Service',
            path: 'standard-nodes/std-svc.calm.json',
            calmType: 'standard-node:std-svc',
        });
        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true);
        });

        postedMessages.length = 0;
        shownDocs.length = 0;

        // Drill up to level 1 (child architecture) — host ignores spoofed extra fields in message
        messageHandler!({
            type: 'drillUp',
            index: 1,
            filePath: path.join(tmpDir, 'spoofed-outside.json'),
            readonly: true,
        } as WebviewToExtMessage);
        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(true);
        });

        expect(shownDocs).toEqual([
            { uri: childPath, column: vscode.ViewColumn.One },
        ]);
        expect(postedMessages).toContainEqual({
            type: 'modelUpdated',
            json: childContent,
            source: 'file',
            drillLevel: 1,
        });

        // The child is missing: both sides go back to the root, with no breadcrumb left
        docs.delete(childPath);
        fs.unlinkSync(childPath);
        postedMessages.length = 0;
        shownDocs.length = 0;
        messageHandler!({
            type: 'drillUp',
            index: 1,
        });
        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(true);
        });

        expect(shownDocs).toEqual([
            { uri: parentPath, column: vscode.ViewColumn.One },
        ]);
        expect(postedMessages).toContainEqual({
            type: 'modelUpdated',
            json: parentContent,
            source: 'file',
            drillLevel: 0,
        });

        // The next file that opens is at level 1
        postedMessages.length = 0;
        messageHandler!({
            type: 'drillInto',
            label: 'Standard Service',
            path: 'standard-nodes/std-svc.calm.json',
            calmType: 'standard-node:std-svc',
        });
        messageHandler!({ type: 'drillUp', index: 1 });
        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(true);
        });
        expect(postedMessages).toContainEqual({
            type: 'modelUpdated',
            json: standardNodeContent,
            source: 'file',
            drillLevel: 1,
        });
    });

    /** Makes the child open only when `finish` runs. `started` ends when the canvas asks for the child. */
    function delayChild() {
        const open = vscode.workspace.openTextDocument as (uri: vscode.Uri) => Promise<vscode.TextDocument>;
        const started = Promise.withResolvers<void>();
        const wait = Promise.withResolvers<void>();
        vscode.workspace.openTextDocument = (async (uri: vscode.Uri) => {
            if (uri.fsPath === childPath) {
                started.resolve();
                await wait.promise;
            }
            return open(uri);
        }) as typeof vscode.workspace.openTextDocument;
        return { started: started.promise, finish: wait.resolve, fail: () => wait.reject(new Error('too late')) };
    }
    const openChild: WebviewToExtMessage = {
        type: 'drillInto', label: 'CALM Hub API', path: 'calm-hub-detail.architecture.json', calmType: 'service',
    };
    const openStandardNode: WebviewToExtMessage = {
        type: 'drillInto', label: 'Standard Service', path: 'standard-nodes/std-svc.calm.json', calmType: 'standard-node:std-svc',
    };
    const navigated = () => Reflect.get(panel, 'navigation') as Promise<void>;
    const shown = () => postedMessages.flatMap((m) => (m.type === 'drillResult' || m.type === 'modelUpdated' ? [m.json] : []));
    /** The file that a canvas edit now goes to. */
    const editedFile = (base: string) => {
        messageHandler!({ type: 'canvasChanged', json: '{"nodes":[]}', base });
        return appliedEdits.at(-1)?.uri;
    };

    it('shows the root last when the user goes back before a slow file opens', async () => {
        const { finish } = delayChild();
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);

        messageHandler!(openChild);
        messageHandler!({ type: 'drillUp', index: 0 });
        finish();
        await navigated();

        expect(shown()).toEqual([childContent, parentContent]);
        expect(editedFile(parentContent)).toBe(parentPath);
    });

    it.each([
        { event: 'loads again', end: 'finish', json: parentContent },
        { event: 'loads again', end: 'fail', json: parentContent },
        { event: 'opens another document', end: 'finish', json: standardNodeContent },
    ] as const)('forgets each click made before the canvas $event (slow file: $end)', async ({ event, end, json }) => {
        const warning = vi.spyOn(vscode.window, 'showWarningMessage');
        const child = delayChild();
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);

        messageHandler!(openChild);
        messageHandler!(openStandardNode);
        messageHandler!({ type: 'drillInto', label: 'x', path: 'missing.architecture.json', calmType: 'service' });
        messageHandler!({ type: 'drillUp', index: 0 });
        await child.started;
        if (event === 'opens another document') panel.reveal(docs.get(standardNodePath)! as unknown as vscode.TextDocument);
        else messageHandler!({ type: 'ready' });
        child[end]();
        await navigated();
        if (event === 'opens another document') messageHandler!({ type: 'ready' });

        expect(shown()).toEqual([json]);
        expect(shownDocs).toEqual([]);
        expect(warning).not.toHaveBeenCalled();
        expect(editedFile(json)).toBe(event === 'opens another document' ? standardNodePath : parentPath);
    });

    it.each([
        { text: '{"scripts":{}}', kind: 'is not CALM' },
        { text: '{ // comment\n "tasks": [] }', kind: 'does not parse' },
    ])('does not open for editing a JSON file that $kind', async ({ text }) => {
        const warning = vi.spyOn(vscode.window, 'showWarningMessage');
        // A project can name any file here
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
            get: (key: string, defaultValue?: unknown) => (key === 'files.globs' ? ['**/*.json'] : defaultValue),
            inspect: () => undefined,
        } as never);
        fs.writeFileSync(path.join(path.dirname(parentPath), 'package.json'), text);
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);

        messageHandler!({ type: 'drillInto', label: 'x', path: 'package.json', calmType: 'service' });
        await navigated();

        expect(warning).toHaveBeenCalledWith(expect.stringContaining('not a CALM architecture'));
        expect(shown()).toEqual([]);
        expect(shownDocs).toEqual([]);
        expect(editedFile(parentContent)).toBe(parentPath);
    });

    it('opens an architecture that does not parse, so that the user can repair it', async () => {
        docs.get(childPath)!.setText('{ "nodes": [');
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);

        messageHandler!(openChild);
        await navigated();

        expect(shown()).toEqual(['{ "nodes": [']);
    });

    it('resets the host drill stack when a recreated webview sends ready', async () => {
        const parentDoc = docs.get(parentPath)!;
        panel.reveal(parentDoc as unknown as vscode.TextDocument);

        messageHandler!({
            type: 'drillInto',
            label: 'CALM Hub API',
            path: 'calm-hub-detail.architecture.json',
            calmType: 'service',
        });
        await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true));

        // Webview reloads (for example moved to a new window) and starts with an empty stack
        postedMessages.length = 0;
        messageHandler!({ type: 'ready' });

        // Drill twice after reload: level 1 = standard node, level 2 = child
        postedMessages.length = 0;
        messageHandler!({
            type: 'drillInto',
            label: 'Standard Service',
            path: 'standard-nodes/std-svc.calm.json',
            calmType: 'standard-node:std-svc',
        });
        await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true));

        postedMessages.length = 0;
        messageHandler!({
            type: 'drillInto',
            label: 'CALM Hub API',
            path: 'calm-hub-detail.architecture.json',
            calmType: 'service',
        });
        await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'drillResult')).toBe(true));

        // Crumb 1 must open the standard node from the post-reload stack, not the stale pre-reload child
        postedMessages.length = 0;
        messageHandler!({ type: 'drillUp', index: 1 });
        await vi.waitFor(() => expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(true));
        expect(postedMessages).toContainEqual({
            type: 'modelUpdated',
            json: standardNodeContent,
            source: 'file',
            drillLevel: 1,
        });
    });

    it('ignores arbitrary file paths sent in drillUp when the stack has no matching entry', async () => {
        const outsidePath = path.join(tmpDir, 'outside-secret.json');
        fs.writeFileSync(outsidePath, '{"secret":"do-not-read"}');
        const parentDoc = docs.get(parentPath)!;
        panel.reveal(parentDoc as unknown as vscode.TextDocument);

        postedMessages.length = 0;
        shownDocs.length = 0;
        messageHandler!({
            type: 'drillUp',
            index: 1,
            filePath: outsidePath,
            readonly: true,
        } as WebviewToExtMessage);
        await vi.waitFor(() => {
            expect(postedMessages.some((m) => m.type === 'modelUpdated')).toBe(true);
        });

        expect(postedMessages).toContainEqual({
            type: 'modelUpdated',
            json: parentContent,
            source: 'file',
            drillLevel: 0,
        });
        expect(postedMessages.some((m) => JSON.stringify(m).includes('do-not-read'))).toBe(false);
    });

    it('saves valid filenames and rejects non-CALM or nested filenames in saveStandardNode and savePattern', async () => {
        const error = vi.spyOn(vscode.window, 'showErrorMessage');
        const writeFile = vi.spyOn(vscode.workspace.fs, 'writeFile').mockResolvedValue(undefined);
        panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);

        messageHandler!({ type: 'saveStandardNode', filename: 'hook.sh', content: '#!/bin/sh' });
        messageHandler!({ type: 'saveStandardNode', filename: 'sub/node.json', content: '{}' });
        messageHandler!({ type: 'savePattern', filename: 'script.js', content: 'console.log(1)' });
        messageHandler!({ type: 'savePattern', filename: 'sub/p.pattern.json', content: '{}' });

        await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(4));
        expect(writeFile).not.toHaveBeenCalled();

        const stdFile = path.join(fs.realpathSync(tmpDir), 'standards', 'gateway.json');
        const patFile = path.join(fs.realpathSync(tmpDir), 'patterns', 'web.pattern.json');
        docs.set(stdFile, makeDoc(stdFile, '{}'));
        docs.set(patFile, makeDoc(patFile, '{}'));
        Object.assign(vscode.workspace.fs, {
            createDirectory: async () => {},
            stat: async () => { throw new Error('ENOENT'); },
        });

        messageHandler!({ type: 'saveStandardNode', filename: 'gateway.json', content: '{}' });
        messageHandler!({ type: 'savePattern', filename: 'web.pattern.json', content: '{}' });

        await vi.waitFor(() => expect(writeFile).toHaveBeenCalledTimes(2));
        expect(writeFile.mock.calls.map(([uri]) => uri.fsPath).sort()).toEqual([patFile, stdFile]);
    });

    describe('reading the Standards of a pattern', () => {
        const base = 'https://hub.example.com';
        const url = `${base}/calm/namespaces/finos/standards/gw/versions/1.0.0`;
        const results = () => postedMessages.filter((m) => m.type === 'standardsResult') as unknown as { standards: unknown[] }[];
        const ask = (urls: unknown) => messageHandler!({ type: 'requestStandards', requestId: 'r1', urls } as never);
        const connect = async (getStandardByName: ReturnType<typeof vi.fn>, getResourceAtVersion = vi.fn()) => {
            panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);
            await panel.setHubConnection({
                getBaseUrl: () => base,
                getNamespaces: vi.fn().mockResolvedValue([]),
                getResources: vi.fn().mockResolvedValue([]),
                getStandardByName,
                getResourceAtVersion,
            } as unknown as HubClient);
        };

        it('returns the default of a node Standard with its reference', async () => {
            const get = vi.fn().mockResolvedValue({ default: { 'node-type': 'service', name: 'GW' } });
            await connect(get);
            ask([url]);

            await vi.waitFor(() => expect(results()).toHaveLength(1));
            expect(results()[0]!.standards).toEqual([
                { url, node: { 'node-type': 'service', name: 'GW' }, definitionId: 'finos:standards:gw@1.0.0' },
            ]);
        });

        it('keeps the folder and variant of a `/calm/` URL in the definition-id', async () => {
            const byName = vi.fn().mockResolvedValue({ default: { 'node-type': 'service' } });
            await connect(byName);
            ask([`${url}?path=team&variant=dev`]);

            await vi.waitFor(() => expect(results()).toHaveLength(1));
            expect(results()[0]!.standards).toEqual([
                expect.objectContaining({ definitionId: 'finos:standards:gw@1.0.0?path=team&variant=dev' }),
            ]);
            expect(byName).toHaveBeenCalledWith('finos', 'gw', '1.0.0', { path: 'team', variant: 'dev' });
        });

        it('reads an `/api/calm/` URL by storage ID, and keeps the URL as the definition-id', async () => {
            const byName = vi.fn();
            const byId = vi.fn().mockResolvedValue({ default: { 'node-type': 'service' } });
            await connect(byName, byId);
            const idUrl = `${base}/api/calm/namespaces/finos/standards/7/versions/1.0.0`;
            ask([idUrl]);

            await vi.waitFor(() => expect(results()).toHaveLength(1));
            expect(results()[0]!.standards).toEqual([{ url: idUrl, node: { 'node-type': 'service' }, definitionId: idUrl }]);
            expect(byId).toHaveBeenCalledWith('finos', 'standards', '7', '1.0.0', undefined);
            expect(byName).not.toHaveBeenCalled();
        });

        it.each([
            ['another host', 'https://other.example.com/calm/namespaces/finos/standards/gw/versions/1.0.0', {}],
            ['no version', `${base}/calm/namespaces/finos/standards/gw`, {}],
            ['not a node Standard', url, { properties: {} }],
        ])('returns nothing and warns for %s', async (_case, asked, content) => {
            const warn = vi.spyOn(vscode.window, 'showWarningMessage');
            warn.mockClear();
            const get = vi.fn().mockResolvedValue({ default: { 'node-type': 'service' }, ...content });
            if ('properties' in content) get.mockResolvedValue(content);
            await connect(get);
            ask([asked]);

            await vi.waitFor(() => expect(results()).toHaveLength(1));
            expect(results()[0]!.standards).toEqual([]);
            if (!('properties' in content)) expect(get).not.toHaveBeenCalled();
            expect(warn).toHaveBeenCalledWith('Cannot read a Standard that the pattern names. See the CALM Canvas output.');
        });

        it('returns the Standards that it can read when another fails', async () => {
            const get = vi.fn((_ns: string, name: string) => (name === 'gw'
                ? Promise.resolve({ default: { 'node-type': 'service' } })
                : Promise.reject(new Error('404'))));
            await connect(get as never);
            ask([url, url.replace('/gw/', '/gone/')]);

            await vi.waitFor(() => expect(results()).toHaveLength(1));
            expect(results()[0]!.standards).toHaveLength(1);
            expect(get).toHaveBeenCalledWith('finos', 'gw', '1.0.0', undefined);
        });

        it('answers without a CALM Hub, and with input that is not a list', async () => {
            panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);
            ask([url]);
            ask('x');

            await vi.waitFor(() => expect(results()).toHaveLength(2));
        });

        it('limits the number of requests', async () => {
            const get = vi.fn().mockResolvedValue({ default: { 'node-type': 'service' } });
            await connect(get);
            ask(Array.from({ length: 80 }, (_, i) => `${base}/calm/namespaces/finos/standards/s${i}/versions/1.0.0`));

            await vi.waitFor(() => expect(results()).toHaveLength(1));
            expect(get).toHaveBeenCalledTimes(50);
        });
    });

    describe('saving a node Standard', () => {
        let writeFile: ReturnType<typeof vi.spyOn>;
        const written = () => path.join(fs.realpathSync(tmpDir), 'standards', 'gateway.json');
        const save = (filename = 'gateway.json') => messageHandler!({ type: 'saveStandardNode', filename, content: '{}' });

        beforeEach(() => {
            writeFile = vi.spyOn(vscode.workspace.fs, 'writeFile').mockResolvedValue(undefined);
            panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);
            docs.set(written(), makeDoc(written(), '{}'));
            Object.assign(vscode.workspace.fs, { createDirectory: async () => {}, stat: async () => ({}) });
        });

        it.each(['Gateway.json', '3scale.json', 'gateway.calm.json', 'a b.json', '[a](b).json'])('rejects the name %s', async (filename) => {
            const error = vi.spyOn(vscode.window, 'showErrorMessage');
            error.mockClear();
            save(filename);
            await vi.waitFor(() => expect(error).toHaveBeenCalledWith('Invalid standard node filename.'));
            expect(writeFile).not.toHaveBeenCalled();
        });

        it.each(['Cancel', undefined])('keeps the existing file when the answer is %s', async (answer) => {
            const warn = vi.spyOn(vscode.window, 'showWarningMessage').mockResolvedValue(answer as never);
            save();
            await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(
                'standards/gateway.json already exists. Overwrite the whole file?', 'Overwrite', 'Cancel'));
            await new Promise((resolve) => setImmediate(resolve));
            expect(writeFile).not.toHaveBeenCalled();
        });

        it.each([
            ['takes the place of', () => written(), ['/old/gateway.calm.json'], 'in place of another file'],
            ['loses to', () => '/other/gateway.json', undefined, 'does not use the saved file'],
        ])('says so when the saved file %s another file', async (_case, filePath, hides, message) => {
            Object.assign(vscode.workspace.fs, { stat: async () => { throw new Error('ENOENT'); } });
            (panel as unknown as { assetService: object }).assetService = {
                scanAll: async () => {},
                getStandardNodes: () => [{ id: 'gateway', filePath: filePath(), hides }],
                getPatterns: () => [],
                getControls: () => [],
                dispose: () => {},
            };
            const warn = vi.spyOn(vscode.window, 'showWarningMessage');
            warn.mockClear();
            save();
            await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining(message)));
        });

        it('replaces the file when the user agrees', async () => {
            vi.spyOn(vscode.window, 'showWarningMessage').mockResolvedValue('Overwrite' as never);
            save();
            await vi.waitFor(() => expect(writeFile).toHaveBeenCalledTimes(1));
        });
    });

    describe('Hub string resource ids', () => {
        const tags = { path: 'aws/prod', variant: 'markdown' };

        function hubClientFixture(standardId = 'aws/prod/gw'): HubClient {
            return {
                getBaseUrl: () => 'https://hub.example.com',
                getNamespaces: vi.fn().mockResolvedValue([{ name: 'finos' }]),
                getResources: vi.fn().mockImplementation((_ns: string, type: string) =>
                    Promise.resolve(type === 'standards'
                        ? [{ uniqueId: 'api-gateway', name: 'Gateway', id: standardId, tags: { path: 'aws/prod' } }]
                        : [])
                ),
                getVersions: vi.fn().mockResolvedValue(['v1']),
                getResourceAtVersion: vi.fn().mockResolvedValue({ nodes: [{ 'node-type': 'service', controls: {} }] }),
                getStandardByName: vi.fn().mockResolvedValue({ nodes: [{ 'node-type': 'service', controls: {} }] }),
                getDomains: vi.fn().mockResolvedValue([]),
                getControlsForDomain: vi.fn().mockResolvedValue([]),
                resolveControlId: vi.fn(),
                getRequirementVersions: vi.fn().mockResolvedValue(['v1']),
                getRequirementAtVersion: vi.fn().mockResolvedValue({ properties: {} }),
            } as unknown as HubClient;
        }

        beforeEach(() => {
            panel.reveal(docs.get(parentPath)! as unknown as vscode.TextDocument);
            vi.spyOn(ShaCacheService.prototype, 'getPalette').mockResolvedValue(null);
            vi.spyOn(ShaCacheService.prototype, 'putPalette').mockResolvedValue(undefined);
            vi.spyOn(ShaCacheService.prototype, 'get').mockResolvedValue(null);
            vi.spyOn(ShaCacheService.prototype, 'put').mockResolvedValue(undefined);
        });

        it('uses the supplied Hub id and tags for requirement versions', async () => {
            const client = hubClientFixture();
            await panel.setHubConnection(client);
            messageHandler!({
                type: 'requestControlVersions', requestId: 'r1',
                domain: 'security', controlName: 'seg',
                hubId: 'aws/prod/seg', ...tags,
            });
            await vi.waitFor(() => {
                expect(postedMessages.some((m) => m.type === 'controlVersionsResult')).toBe(true);
            });
            expect(client.getRequirementVersions).toHaveBeenCalledWith('security', 'aws/prod/seg', tags);
            expect(client.resolveControlId).not.toHaveBeenCalled();
        });

        it('uses the supplied Hub id and tags when resolving a control', async () => {
            const client = hubClientFixture();
            await panel.setHubConnection(client);
            messageHandler!({
                type: 'requestControlResolve', requestId: 'r2',
                ref: 'security:controls:seg',
                hubId: 'aws/prod/seg', ...tags,
            });
            await vi.waitFor(() => {
                expect(postedMessages.some((m) => m.type === 'controlResolveResult')).toBe(true);
            });
            expect(client.getRequirementVersions).toHaveBeenCalledWith('security', 'aws/prod/seg', tags);
            expect(client.getRequirementAtVersion).toHaveBeenCalledWith('security', 'aws/prod/seg', 'v1', tags);
            expect(client.resolveControlId).not.toHaveBeenCalled();
        });

        it('appends path and variant to the Hub UI detail link', async () => {
            const client = hubClientFixture();
            await panel.setHubConnection(client);
            const openExternal = vi.fn();
            (vscode as unknown as { env: unknown }).env = { openExternal };
            (vscode.Uri as unknown as { parse: (value: string) => unknown }).parse = (value: string) => value;
            try {
                messageHandler!({
                    type: 'openControlInHub', ref: 'security:controls:seg',
                    hubId: 'aws/prod/seg', ...tags,
                });
                await vi.waitFor(() => expect(openExternal).toHaveBeenCalled());
                const url = openExternal.mock.calls[0][0] as string;
                expect(url).toBe(
                    'https://hub.example.com/#/security/controls/aws%2Fprod%2Fseg/detail?path=aws%2Fprod&variant=markdown'
                );
            } finally {
                delete (vscode as unknown as { env?: unknown }).env;
                delete (vscode.Uri as unknown as { parse?: unknown }).parse;
            }
        });

        it('uses tags returned by resolveControlId when the picker sends none', async () => {
            const client = hubClientFixture();
            (client.resolveControlId as any).mockResolvedValue({ id: 'aws/prod/seg', domain: 'security', tags });
            await panel.setHubConnection(client);
            messageHandler!({
                type: 'requestControlVersions', requestId: 'r3',
                domain: 'security', controlName: 'seg',
            });
            await vi.waitFor(() => expect(client.getRequirementVersions).toHaveBeenCalled());
            expect(client.resolveControlId).toHaveBeenCalledWith('security', 'seg', undefined);
            expect(client.getRequirementVersions).toHaveBeenCalledWith('security', 'aws/prod/seg', tags);
        });

        it('uses resolved tags in the Hub link when no identity is supplied', async () => {
            const client = hubClientFixture();
            (client.resolveControlId as any).mockResolvedValue({ id: 'aws/prod/seg', domain: 'security', tags });
            await panel.setHubConnection(client);
            const openExternal = vi.fn();
            (vscode as unknown as { env: unknown }).env = { openExternal };
            (vscode.Uri as unknown as { parse: (value: string) => unknown }).parse = (value: string) => value;
            try {
                messageHandler!({
                    type: 'openControlInHub', ref: 'security:controls:seg',
                });
                await vi.waitFor(() => expect(openExternal).toHaveBeenCalled());
                expect(openExternal.mock.calls[0][0]).toBe(
                    'https://hub.example.com/#/security/controls/aws%2Fprod%2Fseg/detail?path=aws%2Fprod&variant=markdown'
                );
            } finally {
                delete (vscode as unknown as { env?: unknown }).env;
                delete (vscode as unknown as { parse?: unknown }).parse;
            }
        });

        it('asks the Hub by name, and caches under a hash', async () => {
            const client = hubClientFixture();
            await panel.setHubConnection(client);
            const cacheGet = vi.spyOn(ShaCacheService.prototype, 'get');
            const cachePut = vi.spyOn(ShaCacheService.prototype, 'put');

            messageHandler!({
                type: 'resolveDefinitionId', nodeId: 'n1',
                curie: 'finos:standards:api-gateway@v1',
            });
            await vi.waitFor(() => {
                expect(postedMessages.some((m) => m.type === 'definitionResolved')).toBe(true);
            });
            expect(client.getStandardByName).toHaveBeenCalledWith('finos', 'api-gateway', 'v1', undefined);
            // A hash of the name, folder and variant
            expect(cacheGet.mock.calls[0][3]).toMatch(/^[0-9a-f]{64}$/);
            expect(cachePut.mock.calls[0][3]).toBe(cacheGet.mock.calls[0][3]);
        });

        it.each(['before the Hub is ready', 'while the cache answers', 'while the Hub answers'])('drops a definition when the user disconnects %s', async (moment) => {
            const client = hubClientFixture();
            const cachePut = vi.spyOn(ShaCacheService.prototype, 'put');
            const cacheGet = vi.spyOn(ShaCacheService.prototype, 'get');
            const answer = Promise.withResolvers<never>();
            if (moment === 'before the Hub is ready') {
                vi.mocked(client.getNamespaces).mockReturnValue(answer.promise);
                void panel.setHubConnection(client);
            } else {
                await panel.setHubConnection(client);
                vi.mocked(client.getStandardByName).mockClear();
            }
            if (moment === 'while the Hub answers') vi.mocked(client.getStandardByName).mockReturnValue(answer.promise);
            if (moment === 'while the cache answers') cacheGet.mockClear().mockReturnValue(answer.promise);

            messageHandler!({ type: 'resolveDefinitionId', nodeId: 'n1', curie: 'finos:standards:api-gateway@v1' });
            if (moment === 'while the Hub answers') await vi.waitFor(() => expect(client.getStandardByName).toHaveBeenCalled());
            if (moment === 'while the cache answers') await vi.waitFor(() => expect(cacheGet).toHaveBeenCalled());
            await panel.setHubConnection(undefined);
            answer.resolve((moment === 'before the Hub is ready' ? [] : { nodes: [] }) as never);

            await vi.waitFor(() => expect(postedMessages).toContainEqual({
                type: 'definitionResolutionFailed', nodeId: 'n1', error: 'The CALM Hub connection changed',
            }));
            expect(cachePut).not.toHaveBeenCalled();
            expect(client.getStandardByName).toHaveBeenCalledTimes(moment === 'while the Hub answers' ? 1 : 0);
        });

        it.each(['resolveControlId', 'getRequirementVersions'] as const)('drops the versions of a control when the user disconnects during %s', async (step) => {
            const client = hubClientFixture();
            vi.mocked(client.resolveControlId).mockResolvedValue({ id: 'seg', domain: 'security' } as never);
            await panel.setHubConnection(client);
            const answer = Promise.withResolvers<never>();
            vi.mocked(client[step]).mockClear().mockReturnValue(answer.promise);

            messageHandler!({ type: 'requestControlVersions', requestId: 'r1', domain: 'security', controlName: 'seg' });
            await vi.waitFor(() => expect(client[step]).toHaveBeenCalled());
            await panel.setHubConnection(undefined);
            answer.resolve((step === 'resolveControlId' ? { id: 'seg', domain: 'security' } : ['v1']) as never);

            await vi.waitFor(() => expect(postedMessages).toContainEqual({
                type: 'controlVersionsResult', requestId: 'r1', ok: false, error: 'The CALM Hub connection changed',
            }));
            expect(client.getRequirementVersions).toHaveBeenCalledTimes(step === 'resolveControlId' ? 0 : 1);
        });

        async function sameStemClient(): Promise<HubClient> {
            const client = hubClientFixture();
            (client.getResources as ReturnType<typeof vi.fn>).mockImplementation((_ns: string, type: string) =>
                Promise.resolve(type === 'standards'
                    ? [
                        { uniqueId: 'api', name: 'Api', id: 'standards/api', tags: { path: 'standards' } },
                        { uniqueId: 'api', name: 'Api', id: 'standards/team/api', tags: { path: 'standards/team' } },
                    ]
                    : [])
            );
            (client.getVersions as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, _type: string, id: string) =>
                    Promise.resolve([id === 'standards/team/api' ? 'sha2' : 'sha1'])
            );
            await panel.setHubConnection(client);
            return client;
        }

        /** Resolves a `definition-id` and returns the client, after the reply of the panel. */
        async function resolve(curie: string, identity: object = {}, client?: HubClient): Promise<HubClient> {
            const hub = client ?? await sameStemClient();
            postedMessages.length = 0;
            messageHandler!({ type: 'resolveDefinitionId', nodeId: 'n1', curie, ...identity });
            await vi.waitFor(() => expect(postedMessages.some((m) => m.type.startsWith('definitionResol'))).toBe(true));
            return hub;
        }

        const hubUrl = 'https://hub.example.com';

        it.each([
            ['a name', 'finos:standards:api@sha1', {}, 'api', undefined],
            ['a name that ends in digits', 'finos:standards:iso-27001@sha1', {}, 'iso-27001', undefined],
            ['a name with digits in it', 'finos:standards:oauth2-client@sha1', {}, 'oauth2-client', undefined],
            ['a name and a query', 'finos:standards:api@sha1?path=standards/team', {}, 'api', { path: 'standards/team' }],
            ['empty selectors', 'finos:standards:api@sha1?path=&variant=', {}, 'api', { path: '', variant: '' }],
            ['a query, over a `hub-identity` that disagrees', 'finos:standards:api@sha1?path=standards/team',
                { hubId: 'standards/api', path: 'standards' }, 'api', { path: 'standards/team' }],
            ['a `/calm/` URL, whatever `hub-identity` says', `${hubUrl}/calm/namespaces/finos/standards/api/versions/sha1?path=standards/team`,
                { hubId: 'standards/api', path: 'standards' }, 'api', { path: 'standards/team' }],
            ['a `/calm/` URL of digits', `${hubUrl}/calm/namespaces/finos/standards/7/versions/sha1`, {}, '7', undefined],
        ])('asks the Hub by name for %s', async (_case, curie, identity, name, tags) => {
            const client = await resolve(curie, identity);

            expect(client.getStandardByName).toHaveBeenLastCalledWith('finos', name, 'sha1', tags);
            expect(client.getResourceAtVersion).not.toHaveBeenCalledWith('finos', 'standards', expect.anything(), 'sha1', tags);
        });

        it.each([
            ['an `/api/calm/` URL', `${hubUrl}/api/calm/namespaces/finos/standards/7/versions/sha9`, {}, '7', undefined],
            ['an `/api/calm/` URL with a query', `${hubUrl}/api/calm/namespaces/finos/standards/api/versions/sha9?path=standards/team`,
                {}, 'api', { path: 'standards/team' }],
            ['a reference of digits, as a person can write for a Standard with no name', 'finos:standards:7@sha9', {}, '7', undefined],
            ['the `hub-identity` of an older file', 'finos:standards:api@sha9',
                { hubId: 'standards/team/api', path: 'standards/team' }, 'standards/team/api', { path: 'standards/team' }],
        ])('asks the Hub by storage ID for %s', async (_case, curie, identity, id, tags) => {
            const client = await resolve(curie, identity);

            expect(client.getResourceAtVersion).toHaveBeenLastCalledWith('finos', 'standards', id, 'sha9', tags);
            expect(client.getStandardByName).not.toHaveBeenCalled();
        });

        it('says why when CALM Hub does not give the Standard', async () => {
            const client = await sameStemClient();
            vi.mocked(client.getStandardByName).mockRejectedValue(new Error('ambiguous'));

            await resolve('finos:standards:api@sha2', {}, client);

            expect(postedMessages).toContainEqual(expect.objectContaining({
                type: 'definitionResolutionFailed',
                error: expect.stringContaining('ambiguous'),
            }));
        });

        it('fetches nothing for a URL that is not on the connected Hub', async () => {
            const client = await sameStemClient();
            vi.mocked(client.getResourceAtVersion).mockClear();

            // Would read as a CALM Reference, if the refusal let it through
            await resolve('https://evil.test:1/x@v', {}, client);

            expect(postedMessages).toContainEqual(expect.objectContaining({
                type: 'definitionResolutionFailed',
                error: expect.stringContaining('connected CALM Hub'),
            }));
            expect(client.getResourceAtVersion).not.toHaveBeenCalled();
            expect(client.getStandardByName).not.toHaveBeenCalled();
        });

        it('shows the Standard of a definition-id in a read-only document', async () => {
            const client = await sameStemClient();
            const opened: vscode.Uri[] = [];
            vscode.workspace.openTextDocument = (async (uri: vscode.Uri) => {
                opened.push(uri);
                return makeDoc(uri.fsPath, '');
            }) as never;

            const message = { type: 'openDefinition', curie: 'finos:standards:api@sha1?path=standards/team' };
            messageHandler!(message);
            await vi.waitFor(() => expect(shownDocs).toHaveLength(1));
            messageHandler!(message);
            await vi.waitFor(() => expect(shownDocs).toHaveLength(2));

            expect(opened[0]!.toString()).toMatch(/^calm-standard:\/[0-9a-f]{16}\/api\.json$/);
            expect(opened[1]!.toString()).toBe(opened[0]!.toString());
            expect(standardViewer.provideTextDocumentContent(opened[0]!)).toContain('"node-type": "service"');
            expect(client.getStandardByName).toHaveBeenLastCalledWith('finos', 'api', 'sha1', { path: 'standards/team' });
        });

        it.each([
            ['https://evil.test/calm/namespaces/finos/standards/api/versions/1', 'connected CALM Hub'],
            ['finos:standards:api', 'needs a version'],
        ])('warns, and opens nothing, for %s', async (curie, warning) => {
            const warn = vi.spyOn(vscode.window, 'showWarningMessage');
            const client = await sameStemClient();
            vi.mocked(client.getResourceAtVersion).mockClear();

            messageHandler!({ type: 'openDefinition', curie });

            await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining(warning)));
            // The value is from the file, so it stays out of the notification
            expect(warn).not.toHaveBeenCalledWith(expect.stringContaining(curie));
            expect(client.getResourceAtVersion).not.toHaveBeenCalled();
            expect(client.getStandardByName).not.toHaveBeenCalled();
            expect(shownDocs).toEqual([]);
        });

        it('gives each Standard its own document, and reads an older hub-identity', async () => {
            const client = await sameStemClient();
            const opened: string[] = [];
            vscode.workspace.openTextDocument = (async (uri: vscode.Uri) => {
                opened.push(uri.toString());
                return makeDoc(uri.fsPath, '');
            }) as never;

            messageHandler!({ type: 'openDefinition', curie: 'finos:standards:api@sha1', hubId: 'standards/team/api', path: 'standards/team' });
            await vi.waitFor(() => expect(opened).toHaveLength(1));
            expect(client.getResourceAtVersion).toHaveBeenLastCalledWith(
                'finos', 'standards', 'standards/team/api', 'sha1', { path: 'standards/team' }
            );
            messageHandler!({ type: 'openDefinition', curie: 'finos:standards:api@sha1?path=standards' });
            await vi.waitFor(() => expect(opened).toHaveLength(2));
            messageHandler!({ type: 'openDefinition', curie: 'finos:standards:api@sha2?path=standards' });
            await vi.waitFor(() => expect(opened).toHaveLength(3));

            expect(new Set(opened).size).toBe(3);
        });

        it('warns when no Hub is connected', async () => {
            const warn = vi.spyOn(vscode.window, 'showWarningMessage');

            messageHandler!({ type: 'openDefinition', curie: 'finos:standards:api@sha1' });

            await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('Connect to CALM Hub')));
        });

        it('warns when the Hub cannot give the Standard', async () => {
            const warn = vi.spyOn(vscode.window, 'showWarningMessage');
            const client = await sameStemClient();
            vi.mocked(client.getStandardByName).mockRejectedValue(new Error('offline'));

            messageHandler!({ type: 'openDefinition', curie: 'finos:standards:api@sha1' });

            await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('Cannot open')));
            expect(shownDocs).toEqual([]);
        });

        it('opens by storage ID what an `/api/calm/` URL names', async () => {
            const client = await sameStemClient();

            messageHandler!({ type: 'openDefinition', curie: `${hubUrl}/api/calm/namespaces/finos/standards/7/versions/sha9` });

            await vi.waitFor(() => expect(client.getResourceAtVersion).toHaveBeenLastCalledWith(
                'finos', 'standards', '7', 'sha9', undefined
            ));
            expect(client.getStandardByName).not.toHaveBeenCalled();
        });

        it.each([
            ['folders that differ in a `/` and a `_`', 'finos:standards:api@sha1?path=team/a', 'finos:standards:api@sha1?path=team_a'],
            ['names', 'finos:standards:api@sha1?path=team', 'finos:standards:gateway@sha1?path=team'],
            ['variants', 'finos:standards:api@sha1?path=team&variant=dev', 'finos:standards:api@sha1?path=team&variant=test'],
            ['an empty folder and none', 'finos:standards:api@sha1', 'finos:standards:api@sha1?path='],
            ['a name and a storage ID that look alike', `${hubUrl}/calm/namespaces/finos/standards/7/versions/sha1`, 'finos:standards:7@sha1'],
        ])('keeps apart the cached controls of %s, and reads them back', async (_difference, first, second) => {
            const client = await sameStemClient();
            let reads = 0;
            const answer = async () => {
                const control = `read ${++reads}`;
                return { default: { 'node-type': 'service', controls: { [control]: { description: control, requirements: [] } } } };
            };
            vi.mocked(client.getResourceAtVersion).mockClear().mockImplementation(answer);
            vi.mocked(client.getStandardByName).mockImplementation(answer);
            // The real cache, in a folder of this test
            (panel as unknown as { shaCache: ShaCacheService }).shaCache = new ShaCacheService(path.join(tmpDir, 'cache'));
            vi.mocked(ShaCacheService.prototype.get).mockRestore();
            vi.mocked(ShaCacheService.prototype.put).mockRestore();
            const put = vi.spyOn(ShaCacheService.prototype, 'put');
            const read = async (curie: string) => {
                await resolve(curie, {}, client);
                const found = postedMessages.find((m) => m.type === 'definitionResolved') as unknown as { controls: object };
                // The panel does not await its write to the cache, so the next read must
                await Promise.all(put.mock.results.map((result) => result.value));
                return Object.keys(found.controls);
            };

            expect(await read(first)).toEqual(['read 1']);
            expect(await read(second)).toEqual(['read 2']);
            expect(await read(first)).toEqual(['read 1']);
            expect(reads).toBe(2);
        });
    });
});

describe('CanvasPanel pattern $schema', () => {
    const SCHEMA = 'https://calm.finos.org/release/1.2/meta/calm.json';
    let dir: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-pattern-'));
        fs.mkdirSync(path.join(dir, 'drilled'));
        fs.writeFileSync(path.join(dir, 'drilled', 'my.pattern.json'), JSON.stringify({ $schema: SCHEMA }));
    });

    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    async function request(currentReadonly: boolean) {
        const harness = {
            currentDocument: { uri: vscode.Uri.file(path.join(dir, 'root.calm.json')) },
            currentReadonly,
            readonlyPath: path.join(dir, 'drilled', 'child.calm.json'),
            hubClient: undefined,
            log: { appendLine: vi.fn() },
            postMessage: vi.fn(),
        };
        await Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleSchemas'), harness, ['req-1', 'my.pattern.json']);
        return harness;
    }

    it('resolves the pattern from the folder of a read-only drilled document', async () => {
        const { postMessage } = await request(true);
        expect(postMessage).toHaveBeenCalledWith({ type: 'schemasResult', requestId: 'req-1', patternSchema: SCHEMA, localSchemas: [] });
    });

    it('replies with no schema and logs why when the pattern cannot load', async () => {
        const { postMessage, log } = await request(false);
        expect(postMessage).toHaveBeenCalledWith({ type: 'schemasResult', requestId: 'req-1', patternSchema: undefined, localSchemas: [] });
        expect(log.appendLine).toHaveBeenCalledWith(expect.stringContaining('my.pattern.json'));
    });
});
