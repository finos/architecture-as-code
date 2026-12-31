import { once } from 'events';
import * as path from 'path';
import { Worker } from 'worker_threads';
import type { HostIssue } from '../../webview/utils/validation';
import type { ValidationInput } from './validation-check';

const TIME_LIMIT_MS = 10_000;

/**
 * Validates in another thread. A project supplies the control requirements and the local schemas, and one of
 * them can take hours, for example with a slow regular expression. Only a thread can be stopped.
 */
export class ValidationRunner {
    private worker: Worker | undefined;
    private queue: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly script = path.join(__dirname, 'validation-worker.js'),
        private readonly timeLimitMs = TIME_LIMIT_MS,
    ) {}

    /**
     * Runs one check at a time, so that the time limit is for one document. Skips a check that nobody needs now.
     * Rejects if the check does not end.
     */
    run(input: ValidationInput, isNeeded: () => boolean): Promise<HostIssue[]> {
        const result = this.queue.then(() => (isNeeded() ? this.check(input) : []));
        this.queue = result.catch(() => {});
        return result;
    }

    dispose(): void {
        void this.worker?.terminate();
        this.worker = undefined;
    }

    private start(): Worker {
        const worker = new Worker(this.script);
        // An error can arrive after its check has ended. With no listener, it would be an exception in this thread.
        worker.on('error', () => {});
        worker.once('exit', () => {
            if (this.worker === worker) this.worker = undefined;
        });
        return worker;
    }

    private async check(input: ValidationInput): Promise<HostIssue[]> {
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), this.timeLimitMs);
        try {
            const worker = (this.worker ??= this.start());
            worker.postMessage(input);
            // `once` also rejects on an error in the worker.
            const [issues] = await Promise.race([
                once(worker, 'message', { signal: stop.signal }),
                once(worker, 'exit', { signal: stop.signal }).then(() => { throw new Error('the validation thread stopped'); }),
            ]);
            return issues;
        } catch (err) {
            this.dispose();
            throw stop.signal.aborted
                ? new Error(`Validation stopped after ${this.timeLimitMs / 1000} seconds, so this document is not checked. A control requirement or a local schema is too slow.`)
                : new Error(`Cannot validate this document: ${(err as Error).message}`, { cause: err });
        } finally {
            clearTimeout(timer);
            stop.abort();
        }
    }
}
