import * as vscode from 'vscode';
import { createHash } from 'crypto';

const SCHEME = 'calm-standard';

/** Shows a Standard from CALM Hub in an editor that cannot be changed. */
export class StandardViewer implements vscode.TextDocumentContentProvider {
    private readonly contents = new Map<string, string>();
    private registered = false;

    constructor(private readonly subscriptions: vscode.Disposable[]) {}

    provideTextDocumentContent(uri: vscode.Uri): string {
        // A tab that was restored, for example
        return this.contents.get(uri.toString()) ?? 'Double-click the node in CALM Canvas to load its Standard again.';
    }

    /** `key` tells Standards apart: its parts are the Hub, the names and the version. */
    async show(key: string[], title: string, content: unknown, column?: vscode.ViewColumn): Promise<void> {
        if (!this.registered) {
            this.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider(SCHEME, this));
            this.registered = true;
        }
        // `Uri` decodes `%2F`, so encoded parts could give two Standards one URI
        const id = createHash('sha256').update(JSON.stringify(key)).digest('hex').slice(0, 16);
        const uri = vscode.Uri.parse(`${SCHEME}:/${id}/${encodeURIComponent(title)}.json`);
        this.contents.set(uri.toString(), JSON.stringify(content, null, 2));
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), column);
    }
}
