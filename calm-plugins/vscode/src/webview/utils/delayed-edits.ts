import { flushSync } from 'react-dom';

const waiting = new Set<() => void>();

/** `setTimeout` for an edit of the user, so that a save can write it at once. Returns the cancel function. */
export function delayEdit(edit: () => void, delayMs: number): () => void {
    const cancel = () => {
        clearTimeout(timer);
        waiting.delete(run);
    };
    const run = () => {
        cancel();
        edit();
    };
    const timer = setTimeout(run, delayMs);
    waiting.add(run);
    return cancel;
}

// The canvas draws each edit before the next, which can build on it
const runWaiting = () => [...waiting].forEach((run) => flushSync(run));

/** Runs the delayed edits now, then `done`. */
export function writeDelayedEdits(done: () => void): void {
    runWaiting();
    // The canvas writes an edit in a 0 ms timer, and that write can also be delayed
    setTimeout(() => {
        runWaiting();
        done();
    }, 0);
}
