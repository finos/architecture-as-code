import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMemoryStorage } from '../../test-support/memory-storage.js';
import { SHOW_ARCHIVED_STORAGE_KEY, useShowArchived } from './useShowArchived.js';

describe('useShowArchived', () => {
    it('is off by default', () => {
        const { result } = renderHook(() => useShowArchived(createMemoryStorage()));

        expect(result.current[0]).toBe(false);
    });

    it('reads the choice that the browser kept', () => {
        const storage = createMemoryStorage();
        storage.setItem(SHOW_ARCHIVED_STORAGE_KEY, 'true');

        const { result } = renderHook(() => useShowArchived(storage));

        expect(result.current[0]).toBe(true);
    });

    it('keeps a new choice in the browser', () => {
        const storage = createMemoryStorage();
        const { result } = renderHook(() => useShowArchived(storage));

        act(() => result.current[1](true));

        expect(result.current[0]).toBe(true);
        expect(storage.getItem(SHOW_ARCHIVED_STORAGE_KEY)).toBe('true');

        act(() => result.current[1](false));

        expect(storage.getItem(SHOW_ARCHIVED_STORAGE_KEY)).toBe('false');
    });

    it('still works, without keeping the choice, when storage throws', () => {
        const storage = createMemoryStorage();
        vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        vi.spyOn(storage, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        const { result } = renderHook(() => useShowArchived(storage));

        expect(result.current[0]).toBe(false);
        act(() => result.current[1](true));

        expect(result.current[0]).toBe(true);
    });

    it('still works when the storage global cannot be read', () => {
        vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
            throw new Error('blocked');
        });

        const { result } = renderHook(() => useShowArchived());
        act(() => result.current[1](true));

        expect(result.current[0]).toBe(true);
        vi.restoreAllMocks();
    });
});
