// @vitest-environment jsdom
import { createElement, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPendingWrite } from './pending-write';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const ready = () => undefined;

describe('the pending write', () => {
    it('writes once, after the delay of the last request', () => {
        const write = vi.fn();
        const pending = createPendingWrite(ready);
        pending.later(write, 300);
        vi.advanceTimersByTime(200);
        pending.later(write, 300);

        vi.advanceTimersByTime(299);
        expect(write).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);

        expect(write).toHaveBeenCalledOnce();
    });

    it('keeps the reload of a write that it replaces', () => {
        const write = vi.fn();
        const pending = createPendingWrite(ready);
        pending.later(write, 800, true);
        pending.later(write, 300);

        vi.runAllTimers();

        expect(write).toHaveBeenCalledExactlyOnceWith(true);
    });

    it('does not write after a cancel', () => {
        const write = vi.fn();
        const pending = createPendingWrite(ready);
        pending.later(write, 300);
        pending.cancel();

        vi.runAllTimers();

        expect(write).not.toHaveBeenCalled();
    });

    it('runs a waiting write before an action', () => {
        const calls: string[] = [];
        const pending = createPendingWrite(ready);
        // An edit that asks for its write in a 0 ms timer
        setTimeout(() => pending.later(() => calls.push('write'), 300), 0);

        pending.after(() => calls.push('action'));
        vi.advanceTimersByTime(0);

        expect(calls).toEqual(['write', 'action']);
    });

    it('draws what the write changed before the action', () => {
        let drawn = '';
        let set!: (value: string) => void;
        const Drawing = () => {
            const [value, setValue] = useState('before');
            set = setValue;
            useLayoutEffect(() => { drawn = value; });
            return null;
        };
        const root = createRoot(document.createElement('div'));
        flushSync(() => root.render(createElement(Drawing)));
        const pending = createPendingWrite(ready);
        pending.later(() => set('after'), 300);
        let seen = '';

        pending.after(() => { seen = drawn; });
        vi.advanceTimersByTime(0);

        expect(seen).toBe('after');
        flushSync(() => root.unmount());
    });

    it('writes before the action when both wait to be ready', async () => {
        let resolve!: () => void;
        let waiting: Promise<void> | undefined = new Promise<void>((done) => { resolve = done; }).then(() => { waiting = undefined; });
        const calls: string[] = [];
        const pending = createPendingWrite(() => waiting);
        pending.now(() => calls.push('write'));
        pending.after(() => calls.push('action'));
        vi.advanceTimersByTime(0);
        expect(calls).toEqual([]);

        resolve();
        await vi.runAllTimersAsync();

        expect(calls).toEqual(['write', 'action']);
    });
});
