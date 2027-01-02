// Minimal VS Code API mock for unit-testing the canvas extension's pure logic.
// Only the surface touched by the code under test is implemented; tests may
// reassign the mutable `workspace.*` members to control behaviour.

import { matchesGlob } from 'node:path';

export class Uri {
    private constructor(public readonly fsPath: string) {}
    static file(p: string): Uri {
        return new Uri(p);
    }
    static parse(value: string): Uri {
        return new Uri(value);
    }
    static joinPath(base: Uri, ...parts: string[]): Uri {
        return new Uri([base.fsPath.replace(/\/$/, ''), ...parts].join('/'));
    }
    toString(): string {
        return this.fsPath;
    }
}

export class Range {
    constructor(
        public readonly startLine: number,
        public readonly startCharacter: number,
        public readonly endLine: number,
        public readonly endCharacter: number
    ) {}
}

export interface Command {
    title: string;
    command: string;
    arguments?: unknown[];
}

export enum DiagnosticSeverity {
    Error = 0,
    Warning = 1,
    Information = 2,
    Hint = 3,
}

export class Location {
    constructor(
        public readonly uri: Uri,
        public readonly range: Range
    ) {}
}

export class DiagnosticRelatedInformation {
    constructor(
        public readonly location: Location,
        public readonly message: string
    ) {}
}

export class Diagnostic {
    source?: string;
    relatedInformation?: DiagnosticRelatedInformation[];
    constructor(
        public readonly range: Range,
        public readonly message: string,
        public readonly severity: DiagnosticSeverity
    ) {}
}

export class TabInputText {
    constructor(public readonly uri: Uri) {}
}

const disposable = () => ({ dispose: () => {} });

export class CodeLens {
    constructor(
        public readonly range: Range,
        public readonly command?: Command
    ) {}
}

export class RelativePattern {
    constructor(
        public readonly base: unknown,
        public readonly pattern: string
    ) {}
}

export class ThemeColor {
    constructor(public readonly id: string) {}
}

export enum ViewColumn {
    Active = -1,
    Beside = -2,
    One = 1,
    Two = 2,
}

export enum StatusBarAlignment {
    Left = 1,
    Right = 2,
}

export enum ConfigurationTarget {
    Global = 1,
    Workspace = 2,
    WorkspaceFolder = 3,
}

interface WorkspaceFolder {
    uri: Uri;
}

export class WorkspaceEdit {
    private _edits: Array<{ uri: unknown; range: unknown; newText: string }> = [];
    replace(uri: unknown, range: unknown, newText: string): void {
        this._edits.push({ uri, range, newText });
    }
    get edits(): ReadonlyArray<{ uri: unknown; range: unknown; newText: string }> {
        return this._edits;
    }
}

export const workspace: {
    workspaceFolders: WorkspaceFolder[] | undefined;
    fs: {
        readFile: (uri: Uri) => Promise<Uint8Array>;
        writeFile: (uri: Uri, content: Uint8Array) => Promise<void>;
    };
    getConfiguration: (section?: string) => {
        get: <T>(key: string, defaultValue?: T) => T | undefined;
        inspect: <T>(key: string) => {
            defaultValue?: T;
            globalValue?: T;
            workspaceValue?: T;
            workspaceFolderValue?: T;
        } | undefined;
        update: (key: string, value: unknown, target?: ConfigurationTarget) => Promise<void>;
    };
    findFiles: (...args: unknown[]) => Promise<Uri[]>;
    applyEdit: (edit: WorkspaceEdit) => Promise<boolean>;
    openTextDocument: (uri: Uri) => Promise<unknown>;
    createFileSystemWatcher: (...args: unknown[]) => {
        onDidChange: () => { dispose: () => void };
        onDidCreate: () => { dispose: () => void };
        onDidDelete: () => { dispose: () => void };
        dispose: () => void;
    };
    onDidSaveTextDocument: (listener?: unknown) => { dispose: () => void };
    onDidOpenTextDocument: (listener?: unknown) => { dispose: () => void };
    onDidCloseTextDocument: (listener?: unknown) => { dispose: () => void };
    textDocuments: unknown[];
    onDidChangeConfiguration: (listener?: unknown) => { dispose: () => void };
    onDidChangeWorkspaceFolders: (listener: () => void) => { dispose: () => void };
    onDidRenameFiles: (listener: () => void) => { dispose: () => void };
    onDidChangeTextDocument: (listener: (event: { document: unknown }) => void) => { dispose: () => void };
    registerTextDocumentContentProvider: (scheme: string, provider: unknown) => { dispose: () => void };
} = {
    workspaceFolders: [],
    fs: {
        readFile: async () => {
            throw new Error('ENOENT');
        },
        writeFile: async () => {},
    },
    getConfiguration: () => ({
        get: (_key: string, defaultValue?: unknown) => defaultValue,
        inspect: () => undefined,
        update: async () => {},
    }),
    findFiles: async () => [],
    applyEdit: async () => true,
    openTextDocument: async (uri: Uri) => ({
        uri,
        getText: () => '{}',
        positionAt: (offset: number) => offset,
    }),
    createFileSystemWatcher: () => ({
        onDidChange: () => ({ dispose: () => {} }),
        onDidCreate: () => ({ dispose: () => {} }),
        onDidDelete: () => ({ dispose: () => {} }),
        dispose: () => {},
    }),
    onDidSaveTextDocument: () => ({ dispose: () => {} }),
    onDidOpenTextDocument: () => ({ dispose: () => {} }),
    onDidCloseTextDocument: () => ({ dispose: () => {} }),
    textDocuments: [],
    onDidChangeConfiguration: () => ({ dispose: () => {} }),
    onDidChangeWorkspaceFolders: () => ({ dispose: () => {} }),
    onDidRenameFiles: () => ({ dispose: () => {} }),
    onDidChangeTextDocument: () => ({ dispose: () => {} }),
    registerTextDocumentContentProvider: () => ({ dispose: () => {} }),
};

export interface StatusBarItem {
    text: string;
    tooltip: string | undefined;
    command: string | undefined;
    backgroundColor: ThemeColor | undefined;
    show: () => void;
    hide: () => void;
    dispose: () => void;
}

function createMockStatusBarItem(): StatusBarItem {
    return {
        text: '',
        tooltip: undefined,
        command: undefined,
        backgroundColor: undefined,
        show: () => {},
        hide: () => {},
        dispose: () => {},
    };
}

export const window = {
    onDidChangeActiveTextEditor: (_listener: unknown) => disposable(),
    onDidChangeTextEditorSelection: (_listener: unknown) => disposable(),
    createTextEditorDecorationType: (_options: unknown) => disposable(),
    tabGroups: {
        all: [] as Array<{ tabs: Array<{ input: unknown }> }>,
        activeTabGroup: { tabs: [] as Array<{ input: unknown }> },
        onDidChangeTabs: (_listener: unknown) => disposable(),
    },
    visibleTextEditors: [] as Array<{ document: { uri: Uri }; viewColumn?: ViewColumn }>,
    activeTextEditor: undefined as { document: { uri: Uri }; viewColumn?: ViewColumn } | undefined,
    showWarningMessage: () => Promise.resolve(undefined),
    showErrorMessage: () => Promise.resolve(undefined),
    showInformationMessage: () => Promise.resolve(undefined),
    showInputBox: () => Promise.resolve(undefined),
    showOpenDialog: async () => undefined,
    showSaveDialog: async () => undefined,
    showQuickPick: async (_items: unknown, _options?: unknown): Promise<string | undefined> => undefined,
    showTextDocument: async (_doc: unknown, _column?: ViewColumn) => undefined,
    createWebviewPanel: () => ({
        webview: {
            html: '',
            cspSource: 'vscode-webview:',
            asWebviewUri: (uri: Uri) => uri,
            postMessage: async () => true,
            onDidReceiveMessage: () => ({ dispose: () => {} }),
        },
        reveal: () => {},
        onDidDispose: () => ({ dispose: () => {} }),
        dispose: () => {},
    }),
    createStatusBarItem: (_alignment?: StatusBarAlignment, _priority?: number): StatusBarItem =>
        createMockStatusBarItem(),
    createOutputChannel: (_name: string) => ({
        appendLine: () => {},
        append: () => {},
        clear: () => {},
        show: () => {},
        hide: () => {},
        dispose: () => {},
    }),
};

export enum TextEditorRevealType {
    Default = 0,
    InCenter = 1,
    InCenterIfOutsideViewport = 2,
}

export const commands = {
    registerCommand: (_command: string, _callback: (...args: unknown[]) => unknown) => ({
        dispose: () => {},
    }),
    getCommands: async () => [] as string[],
    executeCommand: async () => undefined,
};

export class EventEmitter<T> {
    private listeners: Array<(value: T) => void> = [];
    event = (listener: (value: T) => void) => {
        this.listeners.push(listener);
        return { dispose: () => {} };
    };
    fire(value: T): void {
        this.listeners.forEach((listener) => listener(value));
    }
    dispose(): void {
        this.listeners = [];
    }
}

export class MarkdownString {
    value = '';
    appendText(text: string): this {
        this.value += text;
        return this;
    }
}

export class Hover {
    constructor(
        public readonly contents: unknown,
        public readonly range?: unknown
    ) {}
}

export const languages = {
    match: (selector: { pattern: string | RelativePattern }, document: { uri: Uri }): number => {
        const { pattern } = selector;
        const glob = typeof pattern === 'string' ? pattern : pattern.pattern;
        return matchesGlob(document.uri.fsPath, glob) ? 10 : 0;
    },
    registerHoverProvider: (_selector: unknown, _provider: unknown) => ({
        dispose: () => {},
    }),
    createDiagnosticCollection: (_name: string) => {
        const entries = new Map<string, unknown[]>();
        return {
            set: (uri: Uri, diagnostics: unknown[]) => void entries.set(uri.toString(), diagnostics),
            get: (uri: Uri) => entries.get(uri.toString()),
            has: (uri: Uri) => entries.has(uri.toString()),
            delete: (uri: Uri) => void entries.delete(uri.toString()),
            dispose: () => entries.clear(),
        };
    },
    registerCodeLensProvider: (_selector: unknown, _provider: unknown) => ({
        dispose: () => {},
    }),
};
