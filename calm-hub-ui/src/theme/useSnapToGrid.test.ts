import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../test-support/memory-storage.js';
import { createSnapToGridStore, SNAP_TO_GRID_KEY } from './useSnapToGrid.js';

describe('createSnapToGridStore', () => {
    it.each([
        [null, true],
        ['1', true],
        ['0', false],
    ])('starts %s stored as %s', (stored, expected) => {
        const storage = createMemoryStorage();
        if (stored !== null) storage.setItem(SNAP_TO_GRID_KEY, stored);
        expect(createSnapToGridStore(storage).getSnapshot()).toBe(expected);
    });

    it('starts on and still toggles when storage throws', () => {
        const storage = createMemoryStorage();
        storage.getItem = () => {
            throw new Error('blocked');
        };
        storage.setItem = () => {
            throw new Error('blocked');
        };
        const store = createSnapToGridStore(storage);
        expect(store.getSnapshot()).toBe(true);
        store.toggle();
        expect(store.getSnapshot()).toBe(false);
    });

    it('starts on and still toggles when the localStorage global itself throws', () => {
        const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
        Object.defineProperty(globalThis, 'localStorage', {
            configurable: true,
            get() {
                throw new DOMException('blocked', 'SecurityError');
            },
        });
        try {
            const store = createSnapToGridStore();
            expect(store.getSnapshot()).toBe(true);
            store.toggle();
            expect(store.getSnapshot()).toBe(false);
        } finally {
            Object.defineProperty(globalThis, 'localStorage', original!);
        }
    });

    it('turns back on and keeps that choice', () => {
        const storage = createMemoryStorage();
        const store = createSnapToGridStore(storage);
        store.toggle();
        store.toggle();
        expect(store.getSnapshot()).toBe(true);
        expect(storage.getItem(SNAP_TO_GRID_KEY)).toBe('1');
    });
});
