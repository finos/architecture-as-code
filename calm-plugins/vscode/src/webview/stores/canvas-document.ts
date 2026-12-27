import { setLastParsedArch } from '../transforms/calm-editor-transformer';
import { useCanvasStore } from './canvas-store';
import { acceptEdit } from './schema-guard';
import { notifyCanvasChanged } from './sync-bridge';

const UNDO_LIMIT = 50;
/** How long a change of the file is taken to be the echo of a write by the canvas. */
const SUPPRESS_ECHO_MS = 1200;

/** The text of the document that the canvas shows, and its undo and redo steps. */
export function createCanvasDocument() {
    let text: string | null = null;
    let past: string[] = [];
    let future: string[] = [];
    let echoUntil = 0;

    /** Keeps a document that the canvas got, and shows it to the Model pane. */
    const show = (json: string | null) => {
        text = json;
        useCanvasStore.setState({ documentText: json ?? '' });
    };

    /** Sends a document that the canvas made. The next write builds on it, not on the last one loaded. */
    const commit = (json: string) => {
        const base = text ?? '';
        show(json);
        setLastParsedArch(json.trim() ? JSON.parse(json) : null);
        notifyCanvasChanged(json, base);
        echoUntil = Date.now() + SUPPRESS_ECHO_MS;
    };

    const addUndoStep = () => {
        if (text === null) return;
        past.push(text);
        if (past.length > UNDO_LIMIT) past.shift();
        future = [];
    };

    const move = (from: string[], to: string[]) => {
        const json = from.pop();
        if (json === undefined) return null;
        if (text) to.push(text);
        commit(json);
        return json;
    };

    return {
        get text() { return text; },
        show,
        addUndoStep,
        /**
         * Changes the document as one undo step. With `check`, false when the schema guard refuses it.
         * The caller draws the canvas again if the change did not come from the drawing.
         */
        changeDocument(json: string, { check = false } = {}): boolean {
            if (json === text) return true;
            if (check && !acceptEdit(text, json)) return false;
            addUndoStep();
            commit(json);
            return true;
        },
        /** The document to draw, or null when there is no step. */
        undo: () => move(past, future),
        redo: () => move(future, past),
        forgetSteps() {
            past = [];
            future = [];
        },
        isEcho: () => Date.now() < echoUntil,
        expectFile() { echoUntil = 0; },
    };
}
