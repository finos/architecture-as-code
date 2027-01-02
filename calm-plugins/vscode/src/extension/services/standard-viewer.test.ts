import { afterEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { StandardViewer } from './standard-viewer';

describe('StandardViewer', () => {
    afterEach(() => vi.restoreAllMocks());

    /** As VS Code does: an open document keeps its text, and reads it again only on a change. */
    function openViewer() {
        const texts = new Map<string, string>();
        const subscriptions: vscode.Disposable[] = [];
        const register = vi.spyOn(vscode.workspace, 'registerTextDocumentContentProvider');
        const viewer = new StandardViewer(subscriptions);
        const read = (uri: vscode.Uri) =>
            texts.set(uri.toString(), viewer.provideTextDocumentContent(uri));
        viewer.onDidChange((uri) => {
            if (texts.has(uri.toString())) read(uri);
        });
        vi.spyOn(vscode.workspace, 'openTextDocument').mockImplementation((async (uri: vscode.Uri) => {
            if (!texts.has(uri.toString())) read(uri);
            return { uri };
        }) as never);
        return { viewer, texts, register, subscriptions };
    }

    it('updates a tab that is open with the placeholder', async () => {
        const first = openViewer();
        await first.viewer.show(['hub', 'finos', 'api', '1'], 'api', { a: 1 });
        const [uri] = [...first.texts.keys()];
        const { viewer, texts } = openViewer();
        // A restored tab: VS Code asks before the Standard is loaded
        texts.set(uri!, viewer.provideTextDocumentContent(vscode.Uri.parse(uri!)));
        expect(texts.get(uri!)).toContain('Double-click the node');

        await viewer.show(['hub', 'finos', 'api', '1'], 'api', { a: 2 });

        expect(texts.get(uri!)).toContain('"a": 2');
    });

    it('updates an open Standard when its content changes, as a snapshot can', async () => {
        const { viewer, texts } = openViewer();
        await viewer.show(['hub', 'finos', 'api', '1.0.0-SNAPSHOT'], 'api', { a: 1 });
        await viewer.show(['hub', 'finos', 'api', '1.0.0-SNAPSHOT'], 'api', { a: 2 });

        expect([...texts.values()]).toEqual([expect.stringContaining('"a": 2')]);
    });

    it('registers one provider, when it is made', async () => {
        const { viewer, register, subscriptions } = openViewer();
        await viewer.show(['a'], 'a', {});
        await viewer.show(['b'], 'b', {});

        expect(register).toHaveBeenCalledTimes(1);
        expect(register).toHaveBeenCalledWith('calm-standard', viewer);
        expect(subscriptions).toHaveLength(2);
    });
});
