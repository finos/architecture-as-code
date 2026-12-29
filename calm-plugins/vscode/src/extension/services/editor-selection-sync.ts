import * as vscode from 'vscode';
import type { ModelElement } from '../types/messages';
import { elementAt, locateElement } from './element-location';

const CURSOR_DELAY_MS = 150;

const same = (a: ModelElement | undefined, b: ModelElement | undefined) => a?.kind === b?.kind && a?.id === b?.id;

/**
 * Links the canvas selection and the editor cursor. The canvas selection is shown as a highlight,
 * which does not move the cursor or take the focus, and only in an editor that is already visible.
 */
export class EditorSelectionSync {
    private readonly highlight = vscode.window.createTextEditorDecorationType({
        backgroundColor: new vscode.ThemeColor('editor.rangeHighlightBackground'),
        isWholeLine: true,
    });
    private readonly listener: vscode.Disposable;
    private timer: ReturnType<typeof setTimeout> | undefined;
    /** What the editor has told the canvas to select and the canvas has not sent back yet, oldest first. */
    private sent: ModelElement[] = [];

    constructor(
        private readonly shownUri: () => vscode.Uri | undefined,
        select: (element: ModelElement) => void,
    ) {
        this.listener = vscode.window.onDidChangeTextEditorSelection(({ textEditor, selections, kind }) => {
            // No kind: an edit moved the cursor, not the user
            if (kind === undefined || !this.shows(textEditor)) return;
            textEditor.setDecorations(this.highlight, []);
            clearTimeout(this.timer);
            this.timer = setTimeout(() => {
                if (!this.shows(textEditor)) return;
                const { document } = textEditor;
                const element = elementAt(document.getText(), document.offsetAt(selections[0]!.active));
                if (!element) return;
                if (!same(element, this.sent.at(-1))) this.sent.push(element);
                select(element);
            }, CURSOR_DELAY_MS);
        });
    }

    reveal(element: ModelElement | undefined): void {
        // The canvas sends back what the editor selected, which can be late. Anything else is a choice on
        // the canvas, which a cursor move that still waits must not replace.
        const answered = this.sent.findIndex((sent) => same(sent, element));
        if (answered < 0) {
            clearTimeout(this.timer);
            this.sent = [];
        } else {
            // The canvas has passed over the older ones
            this.sent.splice(0, answered + 1);
            // The editor has moved on from this one
            if (this.sent.length) return;
        }
        for (const editor of vscode.window.visibleTextEditors) {
            if (!this.shows(editor)) continue;
            const { document } = editor;
            const span = element && locateElement(document.getText(), element);
            const range = span && new vscode.Range(
                document.positionAt(span.offset),
                document.positionAt(span.offset + span.length),
            );
            editor.setDecorations(this.highlight, range ? [range] : []);
            if (!span || !range) continue;
            // Do not scroll away from a cursor that the user can see in the element
            const { active } = editor.selection;
            const cursor = document.offsetAt(active);
            const atCursor = cursor >= span.offset && cursor <= span.offset + span.length
                && editor.visibleRanges.some(({ start, end }) => active.line >= start.line && active.line <= end.line);
            if (!atCursor) editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        }
    }

    dispose(): void {
        clearTimeout(this.timer);
        this.listener.dispose();
        this.highlight.dispose();
    }

    private shows(editor: vscode.TextEditor): boolean {
        return editor.document.uri.toString() === this.shownUri()?.toString();
    }
}
