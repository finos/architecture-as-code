import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import manifest from '../../package.json';

const revealed: string[] = [];

vi.mock('./webview/canvas-panel', () => ({
    CanvasPanel: class {
        onDispose(): void {}
        reveal(document: vscode.TextDocument): void {
            revealed.push(document.uri.fsPath);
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

    // A project that sets the Hub URL could get the token of the user's own Hub.
    it('takes the Hub URL from the user settings only', () => {
        expect(manifest.contributes.configuration.properties['calm.hub.url']).toMatchObject({ scope: 'application' });
    });
});
