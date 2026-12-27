import { flushSync } from 'react-dom';

/** Writes the canvas to the file. `reload` draws the canvas again from what was written. */
type Write = (reload: boolean) => void;

/**
 * The one write of the canvas that can be waiting. Edits are on the canvas already, so the write
 * holds no data: it can move later, or run early, and writes the canvas as it then is.
 *
 * `whenReady` is pending while a write must not run.
 */
export function createPendingWrite(whenReady: () => Promise<void> | undefined) {
    let job: { write: Write; reload: boolean; held: boolean; timer?: ReturnType<typeof setTimeout> } | null = null;

    const run = () => {
        const due = job;
        if (!due) return;
        clearTimeout(due.timer);
        const ready = whenReady();
        if (!ready) {
            job = null;
            due.write(due.reload);
        } else if (!due.held) {
            due.held = true;
            void ready.then(() => {
                due.held = false;
                if (job === due) runAndDraw();
            });
        }
    };

    // A write can draw the canvas again, and an action must see that drawing
    const runAndDraw = () => flushSync(run);

    const request = (write: Write, reload: boolean) => {
        job ??= { write, reload: false, held: false };
        clearTimeout(job.timer);
        job.write = write;
        job.reload ||= reload;
        return job;
    };

    return {
        now(write: Write, reload = false) {
            request(write, reload);
            run();
        },
        later(write: Write, delayMs: number, reload = false) {
            request(write, reload).timer = setTimeout(run, delayMs);
        },
        cancel() {
            clearTimeout(job?.timer);
            job = null;
        },
        /**
         * Runs `action` after the write of each edit made before this call. Use it for each
         * action that reads or replaces the document.
         */
        after(action: () => void) {
            // An edit asks for its write in a 0 ms timer, which this one must follow
            setTimeout(() => {
                runAndDraw();
                // Wait only for a write that is held back
                const ready = job && whenReady();
                if (ready) void ready.then(action);
                else action();
            }, 0);
        },
    };
}
