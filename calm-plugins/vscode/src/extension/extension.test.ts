import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import manifest from '../../package.json';

const revealed: string[] = [];
const canvasHubs: unknown[] = [];
const canvases: { viewer: unknown; close: () => void }[] = [];

vi.mock('./webview/canvas-panel', () => ({
    CanvasPanel: class {
        private close = () => {};
        constructor(_context: unknown, _log: unknown, viewer: unknown) {
            canvases.push({ viewer, close: () => this.close() });
        }
        onDispose(callback: () => void): void {
            this.close = callback;
        }
        reveal(document: vscode.TextDocument): void {
            revealed.push(document.uri.fsPath);
        }
        async setHubConnection(client: unknown): Promise<void> {
            canvasHubs.push(client);
        }
    },
}));
import {
    activate,
    disconnectFromHub,
    hubMenuItems,
} from './extension';
import { CALM_DOCUMENTS_CONTEXT_KEY } from './services/calm-document';
import { HubClient } from './services/hub-client';
import { HubAuthService } from './services/hub-auth-service';
import { ValidationDiagnostics } from './services/validation-diagnostics';

interface ConfigUpdate {
    section: string;
    key: string;
    value: unknown;
}

type CommandCallback = (...args: unknown[]) => unknown;

const registeredCommands = new Map<string, CommandCallback>();
const configUpdates: ConfigUpdate[] = [];

function context(): vscode.ExtensionContext {
    return {
        subscriptions: [],
        extensionUri: vscode.Uri.file('/tmp/extension'),
        secrets: {
            get: async () => undefined,
            store: async () => {},
            delete: async () => {},
            onDidChange: () => ({ dispose: () => {} }),
        },
    } as unknown as vscode.ExtensionContext;
}

beforeEach(() => {
    registeredCommands.clear();
    configUpdates.length = 0;

    (vscode.commands as unknown as { registerCommand: unknown }).registerCommand = (
        command: string,
        callback: CommandCallback
    ) => {
        registeredCommands.set(command, callback);
        return { dispose: () => {} };
    };

    (vscode.workspace as unknown as { getConfiguration: unknown }).getConfiguration = (
        section?: string
    ) => ({
        get: <T>(key: string, defaultValue?: T): T | undefined => {
            if (key === 'url') return 'https://calmhub.example.com' as unknown as T;
            // Keep activate() from starting a real connectToHub in every test.
            if (key === 'autoConnect') return false as unknown as T;
            return defaultValue;
        },
        update: async (key: string, value: unknown) => {
            configUpdates.push({ section: section ?? '', key, value });
        },
    });

    activate(context());
});

describe('the Standard viewer', () => {
    afterEach(() => vi.restoreAllMocks());

    it('has one provider for the extension, also when you open Canvas again', async () => {
        const register = vi.spyOn(vscode.workspace, 'registerTextDocumentContentProvider');
        const file = { uri: vscode.Uri.file('/w/a.calm.json'), getText: () => '{}' };
        vi.spyOn(vscode.workspace, 'openTextDocument').mockResolvedValue(file as never);
        activate(context());
        const openCanvas = () => registeredCommands.get('calm.openCanvas')!(file.uri);
        canvases.length = 0;

        await openCanvas();
        canvases[0]!.close();
        await openCanvas();

        expect(register).toHaveBeenCalledTimes(1);
        expect(canvases).toHaveLength(2);
        expect(canvases[1]!.viewer).toBe(canvases[0]!.viewer);
    });
});

describe('disconnecting from CALM Hub', () => {
    it('keeps the saved URL so the status bar can reconnect', async () => {
        await disconnectFromHub();

        expect(configUpdates).toEqual([]);
    });

    it('keeps the saved URL when the disconnect command runs', async () => {
        const disconnect = registeredCommands.get('calm.disconnectFromHub');
        expect(disconnect).toBeDefined();

        await disconnect!();

        expect(configUpdates).toEqual([]);
    });

    it('forgets the saved URL only for Clear URL', async () => {
        await disconnectFromHub({ clearUrl: true });

        expect(configUpdates).toEqual([
            { section: 'calm.hub', key: 'url', value: undefined },
        ]);
    });
});

describe('CALM Hub menu', () => {
    it('offers Disconnect, and no Clear URL, while connected', () => {
        expect(hubMenuItems('connected').map((item) => item.action)).toEqual([
            'namespaces',
            'refresh',
            'change',
            'disconnect',
        ]);
    });

    it('offers Clear URL, and no Disconnect, after a failed connection', () => {
        expect(hubMenuItems('error').map((item) => item.action)).toEqual([
            'change',
            'retry',
            'clearUrl',
        ]);
    });
});

describe('the Clear URL menu item', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('does not connect while autoConnect is off', async () => {
        const fetchStub = vi.fn();
        vi.stubGlobal('fetch', fetchStub);

        // The stub in beforeEach reports autoConnect: false, so activating the
        // extension must not send a request of its own.
        activate(context());
        // activate() starts auto-connect without awaiting it, so give that path
        // the chance to reach the network before asserting it never did.
        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(fetchStub).not.toHaveBeenCalled();
    });

    it('forgets the saved URL when the status bar is in its error state', async () => {
        // A failed connection leaves the status bar in its error state, which is
        // the only state that offers "Clear URL".
        const fetchStub = vi.fn().mockRejectedValue(new Error('offline'));
        vi.stubGlobal('fetch', fetchStub);

        const connect = registeredCommands.get('calm.connectToHub');
        expect(connect).toBeDefined();

        await connect!();
        expect(fetchStub).toHaveBeenCalled();

        const placeholders: string[] = [];
        (vscode.window as unknown as { showQuickPick: unknown }).showQuickPick = async (
            items: vscode.QuickPickItem[] & { action?: string }[],
            options?: vscode.QuickPickOptions
        ) => {
            placeholders.push(options?.placeHolder ?? '');
            return (items as unknown as { action: string }[]).find(
                (item) => item.action === 'clearUrl'
            );
        };

        await connect!();

        expect(placeholders[0]).toContain('Failed to connect');
        expect(configUpdates).toEqual([
            { section: 'calm.hub', key: 'url', value: undefined },
        ]);
    });
});

describe('a CALM Hub connection', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const connect = () => registeredCommands.get('calm.connectToHub')!();

    /** Opens the canvas and connects it. Returns the client that the canvas and the validation got. */
    const connectCanvas = async () => {
        const file = { uri: vscode.Uri.file('/w/a.calm.json'), getText: () => '{}' };
        vi.spyOn(vscode.workspace, 'openTextDocument').mockResolvedValue(file as never);
        vi.spyOn(HubClient.prototype, 'getNamespaces').mockResolvedValue([]);
        await registeredCommands.get('calm.openCanvas')!(file.uri);
        const validation = vi.spyOn(ValidationDiagnostics.prototype, 'setHubClient');
        const auth = vi.spyOn(HubAuthService.prototype, 'discoverAndAuthenticate').mockResolvedValue(true);
        return { validation, auth };
    };
    const refreshFromMenu = () => vi.spyOn(vscode.window, 'showQuickPick').mockImplementation((async (items: { action: string }[]) =>
        items.find((item) => item.action === 'refresh')) as never);
    /** A sign-in that ends only when the test ends it. */
    const slowSignIn = () => {
        const { promise, resolve, reject } = Promise.withResolvers<boolean>();
        return { promise, resolve, reject };
    };

    it.each([
        ['fails', () => Promise.reject(new Error('offline'))],
        ['is cancelled', () => Promise.resolve(false)],
    ])('that %s takes the earlier Hub from the canvas and the validation', async (_end, signIn) => {
        const signOut = vi.spyOn(HubAuthService.prototype, 'signOut');
        const { validation, auth } = await connectCanvas();
        await connect();
        expect(canvasHubs.at(-1)).toBeInstanceOf(HubClient);
        expect(validation.mock.lastCall![0]).toBe(canvasHubs.at(-1));

        refreshFromMenu();
        auth.mockImplementation(signIn);
        await connect();

        expect(canvasHubs.at(-1)).toBeUndefined();
        expect(validation.mock.lastCall![0]).toBeUndefined();
        await disconnectFromHub();
        expect(signOut).toHaveBeenCalledOnce();
    });

    it('is not undone by an earlier connection that fails later', async () => {
        const error = vi.spyOn(vscode.window, 'showErrorMessage');
        const { validation, auth } = await connectCanvas();
        const slow = slowSignIn();
        auth.mockReturnValueOnce(slow.promise);

        const first = connect();
        await vi.waitFor(() => expect(auth).toHaveBeenCalledOnce());
        const stop = vi.spyOn(HubAuthService.prototype, 'stop');
        await connect();
        expect(stop.mock.contexts).toEqual([auth.mock.contexts[0]]);
        const client = canvasHubs.at(-1);
        slow.reject(new Error('offline'));
        await first;

        expect(client).toBeInstanceOf(HubClient);
        expect(canvasHubs.at(-1)).toBe(client);
        expect(validation.mock.lastCall![0]).toBe(client);
        expect(error).not.toHaveBeenCalled();
    });

    it.each(['initialize', 'discoverAndAuthenticate'] as const)('asks the Hub for nothing after a disconnect during %s', async (step) => {
        const { validation, auth } = await connectCanvas();
        const answer = Promise.withResolvers<never>();
        const waiting = vi.spyOn(HubAuthService.prototype, step).mockReturnValueOnce(answer.promise);

        const connecting = connect();
        await vi.waitFor(() => expect(waiting).toHaveBeenCalledOnce());
        await disconnectFromHub();
        answer.resolve(true as never);
        await connecting;

        expect(HubClient.prototype.getNamespaces).not.toHaveBeenCalled();
        expect(auth).toHaveBeenCalledTimes(step === 'initialize' ? 0 : 1);
        expect(canvasHubs.at(-1)).toBeUndefined();
        expect(validation.mock.lastCall![0]).toBeUndefined();
    });

    it('stays closed after a disconnect while it reads the namespaces', async () => {
        const { validation } = await connectCanvas();
        const answer = Promise.withResolvers<never>();
        const namespaces = vi.mocked(HubClient.prototype.getNamespaces).mockReturnValueOnce(answer.promise);

        const connecting = connect();
        await vi.waitFor(() => expect(namespaces).toHaveBeenCalledOnce());
        await disconnectFromHub();
        answer.resolve([] as never);
        await connecting;

        expect(canvasHubs.at(-1)).toBeUndefined();
        expect(validation.mock.lastCall![0]).toBeUndefined();
    });

    it('checks the URL that the user types before it is saved', async () => {
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({ get: () => undefined } as never);
        const input = vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue(undefined);

        await connect();

        const { validateInput } = input.mock.calls[0]![0] as { validateInput: (value: string) => unknown };
        expect(validateInput('https://hub.example.com')).toBeUndefined();
        expect(validateInput('https://user:secret@hub.example.com')).toBe('CALM Hub URL must not contain credentials, query or fragment');
    });
});

describe('CALM documents with other file names (#3678)', () => {
    const architecture = '{"nodes":[{"unique-id":"a"}]}';

    function textDocument(fsPath: string, text: string) {
        return { uri: vscode.Uri.file(fsPath), getText: () => text };
    }

    beforeEach(() => {
        revealed.length = 0;
    });

    afterEach(() => {
        vi.restoreAllMocks();
        (vscode.workspace as { textDocuments: unknown[] }).textDocuments = [];
    });

    async function open(text: string): Promise<void> {
        vi.spyOn(vscode.workspace, 'openTextDocument').mockImplementation(
            (async (uri: vscode.Uri) => textDocument(uri.fsPath, text)) as never
        );
        activate(context());
        await registeredCommands.get('calm.openCanvas')!(vscode.Uri.file('/w/system.json'));
    }

    it('opens the canvas for a CALM architecture', async () => {
        await open(architecture);

        expect(revealed).toEqual(['/w/system.json']);
    });

    it('warns for JSON that is not CALM', async () => {
        const warn = vi.spyOn(vscode.window, 'showWarningMessage');

        await open('{"name":"app"}');

        expect(revealed).toEqual([]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('calm.files.globs'));
    });

    it('does not fall back to the active editor for another file', async () => {
        (vscode.window as { activeTextEditor: unknown }).activeTextEditor = {
            document: textDocument('/w/open.calm.json', architecture),
        };

        await open('{}');
        (vscode.window as { activeTextEditor: unknown }).activeTextEditor = undefined;

        expect(revealed).toEqual([]);
    });

    it('publishes the files that match the globs, open or not', async () => {
        vi.spyOn(vscode.workspace, 'findFiles').mockResolvedValue([vscode.Uri.file('/w/a.calm.json')]);
        const execute = vi.spyOn(vscode.commands, 'executeCommand');

        activate(context());

        await vi.waitFor(() =>
            expect(execute).toHaveBeenCalledWith('setContext', CALM_DOCUMENTS_CONTEXT_KEY, ['/w/a.calm.json'])
        );
    });

    it('publishes the open CALM documents to the menus', () => {
        (vscode.workspace as { textDocuments: unknown[] }).textDocuments = [
            textDocument('/w/system.json', architecture),
            textDocument('/w/package.json', '{}'),
        ];
        const execute = vi.spyOn(vscode.commands, 'executeCommand');

        activate(context());

        expect(execute).toHaveBeenCalledWith('setContext', CALM_DOCUMENTS_CONTEXT_KEY, ['/w/system.json']);
    });

    it.each([
        ['with', architecture, 1],
        ['without', '{}', 0],
    ])('starts the Hub in a project %s a CALM document', (_with, text, times) => {
        const item = { show: vi.fn(), dispose: () => {} };
        vi.spyOn(vscode.window, 'createStatusBarItem').mockReturnValue(item as never);
        // autoConnect is on, so the status item shows again while it connects
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
            get: (key: string, defaultValue?: unknown) => (key === 'url' ? 'http://127.0.0.1:1' : defaultValue),
        } as never);
        const connect = vi.spyOn(HubClient.prototype, 'getNamespaces').mockResolvedValue([]);
        const auth = vi.spyOn(HubAuthService.prototype, 'discoverAndAuthenticate').mockResolvedValue(false);
        vi.spyOn(HubAuthService.prototype, 'initialize').mockResolvedValue(undefined);
        (vscode.workspace as { textDocuments: unknown[] }).textDocuments = [textDocument('/w/a.json', text)];

        activate(context());

        return vi.waitFor(() => {
            expect(auth).toHaveBeenCalledTimes(times);
            expect(item.show.mock.calls.length > 0).toBe(times > 0);
            expect(connect).not.toHaveBeenCalled();
        });
    });

    it('shows only the status bar when an automatic connection fails', async () => {
        const item = { text: '', show: () => {}, dispose: () => {} };
        vi.spyOn(vscode.window, 'createStatusBarItem').mockReturnValue(item as never);
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
            get: (key: string, defaultValue?: unknown) => (key === 'url' ? 'http://127.0.0.1:1' : defaultValue),
        } as never);
        vi.spyOn(HubAuthService.prototype, 'discoverAndAuthenticate').mockRejectedValue(new Error('offline'));
        const error = vi.spyOn(vscode.window, 'showErrorMessage');
        (vscode.workspace as { textDocuments: unknown[] }).textDocuments = [textDocument('/w/a.json', architecture)];

        activate(context());

        await vi.waitFor(() => expect(item.text).toContain('error'));
        expect(error).not.toHaveBeenCalled();
    });

    // A project must not choose the Hub or widen local file and schema paths.
    it.each([
        'calm.hub.url',
        'calm.hub.autoConnect',
        'calm.externalAssetsPath',
        'calm.schemas.additionalFolders',
    ])('takes %s from user settings only', (setting) => {
        const properties = manifest.contributes.configuration.properties as Record<string, { scope?: string }>;
        expect(properties[setting]).toMatchObject({ scope: 'application' });
    });
});
