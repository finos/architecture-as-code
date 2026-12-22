import * as vscode from 'vscode';
import { isCalmDocument } from './calm-document';

/**
 * Adds inline "View in CALM Canvas" CodeLens entries above CALM
 * documents (and above each node) so users can open the canvas without hunting
 * for the editor-title action. Mirrors the affordance provided by the Svelte
 * calm-canvas, adapted to the canvas' single command surface.
 */
export class CalmCanvasCodeLensProvider implements vscode.CodeLensProvider {
    private readonly changed = new vscode.EventEmitter<void>();
    readonly onDidChangeCodeLenses = this.changed.event;

    /** The node ids of each CALM document at its last successful parse. */
    private readonly nodeIds = new WeakMap<vscode.TextDocument, string[] | undefined>();

    refresh(): void {
        this.changed.fire();
    }

    provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
        const text = document.getText();
        // While the text does not parse, keep the lenses so that they do not flicker
        try {
            const parsed: { nodes?: unknown } = Object(JSON.parse(text));
            const nodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
            this.nodeIds.set(
                document,
                isCalmDocument(document)
                    ? nodes.map((node) => node?.['unique-id']).filter((id) => typeof id === 'string')
                    : undefined
            );
        } catch {
            if (!text.trim()) this.nodeIds.delete(document);
        }
        const nodeIds = this.nodeIds.get(document);
        if (!nodeIds) return [];

        const lenses: vscode.CodeLens[] = [];
        const topRange = new vscode.Range(0, 0, 0, 0);

        lenses.push(
            new vscode.CodeLens(topRange, {
                title: '$(symbol-structure) View in CALM Canvas',
                command: 'calm.openCanvas',
                arguments: [document.uri],
            })
        );

        for (const uniqueId of nodeIds) {
            const match = text.indexOf(`"unique-id": "${uniqueId}"`);
            if (match < 0) continue;
            const pos = document.positionAt(match);
            const range = new vscode.Range(pos.line, 0, pos.line, 0);
            lenses.push(
                new vscode.CodeLens(range, {
                    title: '$(symbol-structure) View in CALM Canvas',
                    command: 'calm.openCanvas',
                    arguments: [document.uri],
                })
            );
        }

        return lenses;
    }
}
