import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { WriteStampService } from '../service/write-stamp-service.js';
import { useVersionStamps } from './useVersionStamps.js';

function serviceReturning(fetch: WriteStampService['fetchVersionStamps']): WriteStampService {
    return { fetchVersionStamps: vi.fn(fetch) } as unknown as WriteStampService;
}

describe('useVersionStamps', () => {
    it('gives the stamps of each version of the resource', async () => {
        const service = serviceReturning(() => Promise.resolve({ '1.0.0': { createdBy: 'alice' } }));

        const { result } = renderHook(() => useVersionStamps('finos', 'architectures', '1', undefined, service));

        await waitFor(() => expect(result.current).toEqual({ '1.0.0': { createdBy: 'alice' } }));
        expect(service.fetchVersionStamps).toHaveBeenCalledWith('finos', 'architectures', '1');
    });

    it('gives no stamps when the request fails', async () => {
        const service = serviceReturning(() => Promise.reject(new Error('down')));

        const { result } = renderHook(() => useVersionStamps('finos', 'architectures', '1', undefined, service));

        await waitFor(() => expect(service.fetchVersionStamps).toHaveBeenCalled());
        expect(result.current).toEqual({});
    });

    it('does not ask before it knows the resource', () => {
        const service = serviceReturning(() => Promise.resolve({}));

        const { result } = renderHook(() => useVersionStamps(undefined, 'architectures', '1', undefined, service));

        expect(result.current).toEqual({});
        expect(service.fetchVersionStamps).not.toHaveBeenCalled();
    });

    it('does not show the stamps of the earlier resource while the next one loads', async () => {
        const service = serviceReturning((_namespace, _type, id) =>
            id === '1' ? Promise.resolve({ '1.0.0': { createdBy: 'alice' } }) : new Promise(() => undefined)
        );
        const { result, rerender } = renderHook(({ id }) => useVersionStamps('finos', 'patterns', id, undefined, service), {
            initialProps: { id: '1' },
        });
        await waitFor(() => expect(result.current).toEqual({ '1.0.0': { createdBy: 'alice' } }));

        rerender({ id: '2' });

        expect(result.current).toEqual({});
    });

    it('loads again when the reload key changes', async () => {
        const service = serviceReturning(() => Promise.resolve({}));
        const { rerender } = renderHook(({ key }) => useVersionStamps('finos', 'patterns', '1', key, service), {
            initialProps: { key: ['1.0.0'] },
        });
        await waitFor(() => expect(service.fetchVersionStamps).toHaveBeenCalledTimes(1));

        rerender({ key: ['1.0.0', '1.1.0'] });

        await waitFor(() => expect(service.fetchVersionStamps).toHaveBeenCalledTimes(2));
    });
});
