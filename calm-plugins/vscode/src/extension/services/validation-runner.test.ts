import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Worker } from 'worker_threads';
import * as esbuild from 'esbuild';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inlineCalmSchemas } from '../../../esbuild-calm-schemas.mjs';
import type { ValidationInput } from './validation-check';
import { ValidationRunner } from './validation-runner';

let folder: string;
let runner: ValidationRunner;
const script = () => path.join(folder, 'validation-worker.js');

beforeAll(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-validation-'));
    await esbuild.build({
        entryPoints: [path.join(__dirname, 'validation-worker.ts')],
        outfile: script(),
        bundle: true,
        platform: 'node',
        plugins: [inlineCalmSchemas],
    });
});

afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

beforeEach(() => {
    runner = new ValidationRunner(script(), 2_000);
});

afterEach(() => {
    vi.restoreAllMocks();
    runner.dispose();
});

/** An architecture with one control, whose requirement has the schema `version` for its only property. */
const input = (version: object, value: string): ValidationInput => ({
    architecture: {
        nodes: [],
        controls: { tls: { description: 'd', requirements: [{ 'requirement-url': 'tls.json', config: { version: value } }] } },
    } as unknown as ValidationInput['architecture'],
    inherited: [],
    requirements: { 'tls.json': { schema: { type: 'object', properties: { version } } } } as unknown as ValidationInput['requirements'],
    localSchemas: [],
});
const needed = () => true;
const fast = input({ const: '1.3' }, '1.0');
const slow = input({ pattern: '^(a+)+$' }, `${'a'.repeat(60)}!`);
const messages = async (value: ValidationInput, isNeeded = needed) => (await runner.run(value, isNeeded)).map((issue) => issue.message);

describe('ValidationRunner', () => {
    it('returns the issues of a document', async () => {
        expect(await messages(fast)).toEqual([expect.stringContaining('Control "tls" on the architecture')]);
    });

    it('stops a slow check without blocking this thread, and then checks the next document', async () => {
        let ticks = 0;
        const timer = setInterval(() => ticks++, 100);

        const [first, second] = await Promise.allSettled([messages(slow), messages(fast)]);
        clearInterval(timer);

        expect(first).toMatchObject({ reason: { message: expect.stringContaining('Validation stopped after 2 seconds') } });
        expect(second).toMatchObject({ value: [expect.stringContaining('Control "tls" on the architecture')] });
        expect(ticks).toBeGreaterThan(5);
    });

    it('skips a check that is not needed when its turn comes', async () => {
        const started = Date.now();
        let isNeeded = true;
        const first = messages(fast);
        const second = messages(slow, () => isNeeded);
        await new Promise(setImmediate);
        isNeeded = false;

        await first;
        expect(await second).toEqual([]);
        expect(Date.now() - started).toBeLessThan(2_000);
    });

    it.each([
        ['stops', 'process.exit()'],
        ['throws', 'throw new Error("no")'],
    ])('rejects at once when the thread %s, and starts a new one for the next check', async (_, failure) => {
        const flaky = path.join(folder, 'flaky.js');
        fs.writeFileSync(flaky, `require('worker_threads').parentPort.on('message', () => { ${failure}; });`);
        runner = new ValidationRunner(flaky, 60_000);
        await expect(messages(fast)).rejects.toThrow('Cannot validate this document');

        fs.copyFileSync(script(), flaky);

        expect(await messages(fast)).toHaveLength(1);
    });

    it('ignores an error that arrives after the time limit', async () => {
        const { terminate } = Worker.prototype;
        vi.spyOn(Worker.prototype, 'terminate').mockImplementation(function (this: Worker) {
            this.emit('error', new Error('late'));
            return terminate.call(this);
        });
        runner = new ValidationRunner(script(), 50);

        await expect(messages(slow)).rejects.toThrow('Validation stopped');
    });
});
