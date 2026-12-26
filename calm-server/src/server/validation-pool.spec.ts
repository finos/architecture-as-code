import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';
import type { Worker, WorkerOptions } from 'worker_threads';
import { ValidationPool, ValidationTimeoutError } from './validation-pool';

const { workers } = vi.hoisted(() => ({ workers: [] as Worker[] }));

// Real workers. The tests keep them to stop them, and to send their events in a known order.
vi.mock('worker_threads', async (importOriginal) => {
    const actual = await importOriginal<typeof import('worker_threads')>();
    return {
        ...actual,
        Worker: class extends actual.Worker {
            constructor(file: string, options: WorkerOptions) {
                super(file, options);
                workers.push(this);
            }
        }
    };
});

describe('ValidationPool', { timeout: 60_000 }, () => {
    let directory: string;
    let workerFile: string;

    // A stand-in for the real worker: "loop" never ends, "exit" stops the thread, "throw" fails.
    beforeAll(() => {
        directory = mkdtempSync(path.join(os.tmpdir(), 'calm-server-pool-'));
        workerFile = path.join(directory, 'worker.cjs');
        writeFileSync(workerFile, `
            const { parentPort, threadId } = require('worker_threads');
            parentPort.on('message', ({ architecture }) => {
                if (architecture === 'loop') for (;;);
                if (architecture === 'exit') process.exit();
                if (architecture === 'throw') throw new Error('worker failure');
                parentPort.postMessage({ status: 201, body: { architecture, threadId } });
            });
        `);
    });

    afterEach(async () => {
        await Promise.all(workers.splice(0).map((worker) => worker.terminate()));
    });

    afterAll(() => {
        rmSync(directory, { recursive: true, force: true });
    });

    const createPool = (timeoutMs: number, workerData = { documentLoaderOptions: {}, debug: false }) => {
        const pool = new ValidationPool(workerFile, workerData, timeoutMs);
        return (architecture: string) => pool.validate({ architecture }) as Promise<{ status: number, body: unknown }>;
    };
    const reply = (architecture: string) => ({ status: 201, body: expect.objectContaining({ architecture }) });

    it('gives each request its own reply', async () => {
        const validate = createPool(30_000);
        const requests = Array.from({ length: 20 }, (_, i) => `request ${i}`);

        await expect(Promise.all(requests.map(validate))).resolves.toEqual(requests.map(reply));
    });

    it('uses a worker again', async () => {
        const validate = createPool(30_000);

        expect(await validate('a')).toEqual({ status: 201, body: { architecture: 'a', threadId: expect.any(Number) } });
        const threads = [await validate('b'), await validate('b')];

        expect(threads[0]).toEqual(threads[1]);
    });

    it('answers other requests while one never ends', async () => {
        const validate = createPool(3_000);
        const events: string[] = [];
        const slow = validate('loop').catch((error) => {
            events.push('slow');
            return error;
        });

        await validate('quick').then(() => events.push('quick'));

        expect(await slow).toBeInstanceOf(ValidationTimeoutError);
        expect(events).toEqual(['quick', 'slow']);
    });

    it('stops waiting requests at the time limit, then works again', async () => {
        const validate = createPool(3_000);
        const results = await Promise.allSettled([...Array.from({ length: 4 }, () => validate('loop')), validate('waiting')]);

        expect(results.map((result) => result.status === 'rejected' && result.reason))
            .toEqual(Array.from({ length: 5 }, () => expect.any(ValidationTimeoutError)));
        await expect(validate('next')).resolves.toEqual(reply('next'));
    });

    it.each([
        ['exit', 'The validation worker stopped'],
        ['throw', 'worker failure'],
    ])('reports a worker that stops (%s), then works again', async (architecture, message) => {
        const validate = createPool(30_000);

        await expect(validate(architecture)).rejects.toThrow(message);
        await expect(validate('next')).resolves.toEqual(reply('next'));
    });

    it('limits the memory of a worker', async () => {
        await createPool(30_000)('first');

        expect(workers[0].resourceLimits).toMatchObject({ maxOldGenerationSizeMb: 512 });
    });

    it('gives no request to an idle worker that failed', async () => {
        const validate = createPool(30_000);
        await validate('first');

        workers[0].emit('error', new Error('late failure'));
        await expect(validate('next')).resolves.toEqual(reply('next'));

        expect(workers).toHaveLength(2);
    });

    it('gives no request to a worker whose reply arrives after its failure', async () => {
        const validate = createPool(30_000);
        const failed = expect(validate('loop')).rejects.toThrow('late failure');
        validate('loop').catch(() => {});
        const waiting = validate('waiting');

        workers[0].emit('error', new Error('late failure'));
        workers[0].emit('message', { status: 201, body: {} });
        await workers[0].terminate();

        await failed;
        await expect(waiting).resolves.toEqual(reply('waiting'));
    });

    it('fails the waiting requests when no thread can start, then works again', async () => {
        let refuse = false;
        // Node reads this when it starts a thread, so the error comes from the Worker constructor.
        const validate = createPool(30_000, {
            documentLoaderOptions: {},
            get debug() {
                if (refuse) throw new Error('no thread');
                return false;
            }
        });
        const requests = ['exit', 'exit', 'waiting', 'waiting'].map(validate);
        refuse = true;

        const results = await Promise.allSettled(requests);

        expect(results.map((result) => result.status === 'rejected' && result.reason.message))
            .toEqual(['The validation worker stopped', 'The validation worker stopped', 'no thread', 'no thread']);
        refuse = false;
        await expect(validate('next')).resolves.toEqual(reply('next'));
    });
});
