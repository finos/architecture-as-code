import * as vscode from 'vscode';
import { isCalmDocument } from './calm-document';

function uniqueIds(value: unknown, ids = new Set<string>()): Set<string> {
    if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
            if (key === 'unique-id' && typeof child === 'string') ids.add(child);
            else uniqueIds(child, ids);
        }
    }
    return ids;
}

/** Shows the CALM `unique-id` under the cursor, at its definition and at each reference. */
export class CalmHoverProvider implements vscode.HoverProvider {
    provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
        const range = document.getWordRangeAtPosition(position, /"(?:[^"\\]|\\.)*"/);
        if (!range || !isCalmDocument(document)) return undefined;

        try {
            const value = JSON.parse(document.getText(range));
            if (!uniqueIds(JSON.parse(document.getText())).has(value)) return undefined;
            return new vscode.Hover(new vscode.MarkdownString().appendText(`CALM id: ${value}`), range);
        } catch {
            return undefined;
        }
    }
}
