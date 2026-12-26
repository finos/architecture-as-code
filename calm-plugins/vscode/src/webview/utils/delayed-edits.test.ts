import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { delayEdit, writeDelayedEdits } from './delayed-edits';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('delayed edits', () => {
    it('runs an edit after its delay, and only once', () => {
        const edit = vi.fn();
        delayEdit(edit, 300);

        vi.advanceTimersByTime(299);
        expect(edit).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        writeDelayedEdits(vi.fn());

        expect(edit).toHaveBeenCalledOnce();
    });

    it('does not run a cancelled edit', () => {
        const edit = vi.fn();
        delayEdit(edit, 300)();

        writeDelayedEdits(vi.fn());
        vi.runAllTimers();

        expect(edit).not.toHaveBeenCalled();
    });

    it('writes waiting edits now, and those that they cause, before it is done', () => {
        const calls: string[] = [];
        // A panel edit that the canvas writes in a 0 ms timer, which itself waits
        delayEdit(() => {
            calls.push('panel');
            setTimeout(() => delayEdit(() => calls.push('write'), 300), 0);
        }, 300);

        writeDelayedEdits(() => calls.push('done'));
        vi.advanceTimersByTime(0);

        expect(calls).toEqual(['panel', 'write', 'done']);
    });
});
