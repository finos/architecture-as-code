import * as vscode from 'vscode';
import { createHash } from 'crypto';

const SCHEME = 'calm-standard';

/** Shows a Standard from CALM Hub in an editor that cannot be changed. */
export class StandardViewer implements vscode.TextDocumentContentProvider {
    private readonly contents = new Map<string, string>();
    private readonly changed = new vscode.EventEmitter<vscode.Uri>();
    readonly onDidChange = this.changed.event;

    constructor(subscriptions: vscode.Disposable[]) {
        subscriptions.push(this.changed, vscode.workspace.registerTextDocumentContentProvider(SCHEME, this));
    }

    provideTextDocumentContent(uri: vscode.Uri): string {
        // A tab that was restored, for example
        return this.contents.get(uri.toString()) ?? 'Double-click the node in CALM Canvas to load its Standard again.';
    }

    /** `key` tells Standards apart: its parts are the Hub, the names and the version. */
    async show(key: string[], title: string, content: unknown, column?: vscode.ViewColumn): Promise<void> {
        // `Uri` decodes `%2F`, so encoded parts could give two Standards one URI
        const id = createHash('sha256').update(JSON.stringify(key)).digest('hex').slice(0, 16);
        const uri = vscode.Uri.parse(`${SCHEME}:/${id}/${encodeURIComponent(title)}.json`);
        this.contents.set(uri.toString(), JSON.stringify(content, null, 2));
        // VS Code keeps the text of an open document until it hears of a change
        this.changed.fire(uri);
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), column);
    }
}
