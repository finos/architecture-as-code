import { Worker } from 'worker_threads';
import type { ValidationReply, ValidationRequest } from './request-validator';
import type { ValidationWorkerData } from './validation-worker';

// Two, so that one slow request does not hold up the others. Each worker takes about 100 MB.
const MAX_WORKERS = 2;
// A small request can give millions of validation errors, which would fill the memory before the time limit.
const MAX_WORKER_HEAP_MB = 512;

interface Job {
    request: ValidationRequest;
    resolve: (reply: ValidationReply) => void;
    reject: (error: Error) => void;
    timer: NodeJS.Timeout;
}

export class ValidationTimeoutError extends Error {
    constructor(timeoutMs: number) {
        super(`Validation did not finish within ${timeoutMs} ms`);
    }
}

/**
 * Validates requests in worker threads. A caller's pattern can hold a regular expression that runs for
 * hours, and only another thread can stop it. The time limit includes the time that a request waits for a
 * worker, so many slow requests at the same time can also stop the requests that wait behind them.
 */
export class ValidationPool {
    private readonly queue: Job[] = [];
    private readonly idle: Worker[] = [];
    // A worker that failed stays here, with or without a job, until its thread has stopped.
    private readonly running = new Map<Worker, Job | undefined>();

    /** `workerFile` must call `startValidationWorker` when it runs in a worker thread. */
    constructor(
        private readonly workerFile: string,
        private readonly workerData: ValidationWorkerData,
        private readonly timeoutMs: number
    ) {}

    validate(request: ValidationRequest): Promise<ValidationReply> {
        return new Promise((resolve, reject) => {
            const job: Job = { request, resolve, reject, timer: setTimeout(() => this.expire(job), this.timeoutMs) };
            this.queue.push(job);
            this.startNext();
        });
    }

    private startNext(): void {
        while (this.queue.length > 0 && this.running.size < MAX_WORKERS) {
            const job = this.queue.shift()!;
            let worker: Worker;
            try {
                worker = this.idle.pop() ?? this.createWorker();
            } catch (error) {
                // The system can refuse a new thread. An error thrown from a worker's listener would stop the server.
                clearTimeout(job.timer);
                job.reject(error as Error);
                continue;
            }
            this.running.set(worker, job);
            worker.postMessage(job.request);
        }
    }

    private expire(job: Job): void {
        job.reject(new ValidationTimeoutError(this.timeoutMs));
        const waiting = this.queue.indexOf(job);
        if (waiting >= 0) {
            this.queue.splice(waiting, 1);
            return;
        }
        for (const [worker, runningJob] of this.running) {
            if (runningJob === job) {
                this.retire(worker);
                void worker.terminate();
            }
        }
    }

    private createWorker(): Worker {
        const worker = new Worker(this.workerFile, {
            workerData: this.workerData,
            resourceLimits: { maxOldGenerationSizeMb: MAX_WORKER_HEAP_MB }
        });
        worker.on('message', (reply: ValidationReply) => {
            this.finish(worker)?.resolve(reply);
            this.idle.push(worker);
            this.startNext();
        });
        worker.on('error', (error: Error) => {
            this.retire(worker);
            this.running.get(worker)?.reject(error);
        });
        // Runs after a time limit and after a crash. The worker keeps its place until its thread has stopped.
        worker.on('exit', () => {
            this.retire(worker);
            this.finish(worker)?.reject(new Error('The validation worker stopped'));
            this.startNext();
        });
        return worker;
    }

    /** Gives the worker no more requests. */
    private retire(worker: Worker): void {
        // A reply that is already on its way must not make this worker idle again.
        worker.removeAllListeners('message');
        const idle = this.idle.indexOf(worker);
        if (idle >= 0) {
            this.idle.splice(idle, 1);
            this.running.set(worker, undefined);
        }
    }

    private finish(worker: Worker): Job | undefined {
        const job = this.running.get(worker);
        this.running.delete(worker);
        clearTimeout(job?.timer);
        return job;
    }
}
