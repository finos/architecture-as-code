import * as vscode from 'vscode';

const CALM_META_SCHEMA = /^https:\/\/calm\.finos\.org\/.+\/meta\/calm\.json#?$/;

/** The same default as `calm.files.globs` in package.json. */
const DEFAULT_GLOBS = ['**/*.calm.json', '**/*.architecture.json'];

function calmFileGlobs(): string[] {
    const globs = vscode.workspace.getConfiguration('calm').get<unknown>('files.globs', DEFAULT_GLOBS);
    // Workspace settings are hand-written, so the value can have any shape
    return Array.isArray(globs) ? globs.filter((glob) => typeof glob === 'string') : DEFAULT_GLOBS;
}

function matchesCalmGlobs(document: vscode.TextDocument): boolean {
    const folders = vscode.workspace.workspaceFolders ?? [];
    return calmFileGlobs().some((glob) =>
        // The plain string covers files outside the workspace
        [glob, ...folders.map((folder) => new vscode.RelativePattern(folder, glob))].some(
            (pattern) => vscode.languages.match({ pattern }, document) > 0
        )
    );
}

/**
 * Entries must have a `unique-id`, because other JSON formats also have `nodes`.
 * A pattern can name the meta-schema too, but it is a JSON Schema with `properties`.
 */
function hasCalmContent(text: string): boolean | undefined {
    if (!text.trim()) return false;
    let document: Record<string, unknown>;
    try {
        document = Object(JSON.parse(text));
    } catch {
        return undefined;
    }

    const hasElements = ['nodes', 'relationships', 'flows'].some((key) => {
        const elements = document[key];
        return Array.isArray(elements) && elements.some((element) => !!element?.['unique-id']);
    });
    const schema = document['$schema'];
    return (
        hasElements ||
        (typeof schema === 'string' && CALM_META_SCHEMA.test(schema) && !document['properties'])
    );
}

/**
 * True for a `.json` file that `calm.files.globs` names, or that has CALM content.
 * Undefined when the content decides and does not parse, as during an edit.
 */
export function calmStatus(document: vscode.TextDocument): boolean | undefined {
    if (!document.uri.fsPath.endsWith('.json')) return false;
    return matchesCalmGlobs(document) || hasCalmContent(document.getText());
}

/**
 * True for a file that the canvas can open from another file and then edit. A project can put any file in
 * `calm.files.globs`, also one that is not its own, so only the default names count.
 */
export function isCalmFile(document: vscode.TextDocument): boolean {
    return /\.(calm|architecture)\.json$/i.test(document.uri.fsPath) || hasCalmContent(document.getText()) === true;
}

export function isCalmDocument(document: vscode.TextDocument): boolean {
    return calmStatus(document) === true;
}

/** Context key with the paths of the known CALM documents, for the `when` clauses in package.json. */
export const CALM_DOCUMENTS_CONTEXT_KEY = 'calm.documentPaths';

/**
 * Publishes the known CALM documents to the menus: the open ones, and the files that
 * `calm.files.globs` names, because the Explorer menu cannot read a file.
 * Calls `onFirstFound` once, when there is at least one, and `onRulesChanged` when the
 * globs or the folders that they start from can have changed.
 */
export function trackCalmDocuments(
    context: vscode.ExtensionContext,
    onFirstFound: () => void,
    onRulesChanged: () => void
): void {
    let workspaceFiles: string[] = [];
    let watchers: vscode.FileSystemWatcher[] = [];
    let found = false;
    let latestScan = 0;

    // A document that does not parse keeps its last status, so menus do not flicker
    const statuses = new WeakMap<vscode.TextDocument, boolean>();
    const refresh = (document: vscode.TextDocument): boolean => {
        const status = calmStatus(document) ?? statuses.get(document) ?? false;
        statuses.set(document, status);
        return status;
    };

    const send = () => {
        const open = vscode.workspace.textDocuments.filter((d) => statuses.get(d)).map((d) => d.uri.fsPath);
        const paths = [...new Set([...workspaceFiles, ...open])];
        void vscode.commands.executeCommand('setContext', CALM_DOCUMENTS_CONTEXT_KEY, paths);
        if (!found && paths.length > 0) {
            found = true;
            onFirstFound();
        }
    };
    const publish = () => {
        vscode.workspace.textDocuments.forEach(refresh);
        send();
    };

    const scan = async () => {
        const thisScan = ++latestScan;
        const results = await Promise.all(
            calmFileGlobs().map((glob) => vscode.workspace.findFiles(glob, '**/node_modules/**'))
        );
        if (thisScan !== latestScan) return;
        workspaceFiles = results
            .flat()
            .map((uri) => uri.fsPath)
            .filter((fsPath) => fsPath.endsWith('.json'));
        publish();
    };

    const unwatch = () => watchers.forEach((watcher) => watcher.dispose());
    const watch = () => {
        unwatch();
        onRulesChanged();
        // VS Code matches a plain string against the absolute path, so `models/*.json` would
        // never match. A RelativePattern resolves it from the folder, as `findFiles` does.
        watchers = (vscode.workspace.workspaceFolders ?? []).flatMap((folder) =>
            calmFileGlobs().map((glob) => {
                const pattern = new vscode.RelativePattern(folder, glob);
                const watcher = vscode.workspace.createFileSystemWatcher(pattern, false, true, false);
                watcher.onDidCreate(() => void scan());
                watcher.onDidDelete(() => void scan());
                return watcher;
            })
        );
        void scan();
    };

    publish();
    watch();
    context.subscriptions.push(
        vscode.workspace.onDidOpenTextDocument(publish),
        vscode.workspace.onDidSaveTextDocument(publish),
        vscode.workspace.onDidCloseTextDocument(publish),
        // Only the edited document is parsed again
        vscode.workspace.onDidChangeTextDocument(({ document }) => {
            const before = statuses.get(document) ?? false;
            if (refresh(document) !== before) send();
        }),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration('calm.files.globs')) watch();
        }),
        vscode.workspace.onDidChangeWorkspaceFolders(watch),
        // A folder rename moves files without a create or delete event for each
        vscode.workspace.onDidRenameFiles(() => void scan()),
        { dispose: unwatch }
    );
}
