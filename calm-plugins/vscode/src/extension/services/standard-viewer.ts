import * as vscode from 'vscode';

const SCHEME = 'calm-standard';

/** Shows a Standard from CALM Hub in an editor that cannot be changed. */
export class StandardViewer implements vscode.TextDocumentContentProvider {
    private readonly contents = new Map<string, string>();
    private registered = false;

    constructor(private readonly subscriptions: vscode.Disposable[]) {}

    provideTextDocumentContent(uri: vscode.Uri): string {
        return this.contents.get(uri.toString()) ?? '';
    }

    /** `key` tells Standards apart: its parts are the Hub, the names and the version. */
    async show(key: string[], title: string, content: unknown, column?: vscode.ViewColumn): Promise<void> {
        if (!this.registered) {
            this.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider(SCHEME, this));
            this.registered = true;
        }
        const uri = vscode.Uri.parse(`${SCHEME}:/${key.map(encodeURIComponent).join('/')}/${encodeURIComponent(title)}.json`);
        this.contents.set(uri.toString(), JSON.stringify(content, null, 2));
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), column);
    }
}
