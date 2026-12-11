import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalmService } from '../../../service/calm-service.js';
import { useNamespaceItems } from './useNamespaceItems.js';

vi.mock('../../../service/calm-service.js', () => ({
    CalmService: vi.fn().mockImplementation(function () {
        return {
            fetchArchitectureSummaries: vi.fn().mockResolvedValue([{ id: '1', name: 'Live', description: '' }]),
            fetchPatternSummaries: vi.fn().mockResolvedValue([]),
            fetchFlowSummaries: vi.fn().mockResolvedValue([]),
            fetchStandardSummaries: vi.fn().mockResolvedValue([]),
        };
    }),
}));
vi.mock('../../../service/interface-service.js', () => ({
    InterfaceService: vi.fn().mockImplementation(function () {
        return { fetchInterfacesForNamespace: vi.fn().mockResolvedValue([{ id: '7', name: 'Port', description: '', archived: true }]) };
    }),
}));
vi.mock('../../../service/adr-service/adr-service.js', () => ({
    AdrService: vi.fn().mockImplementation(function () {
        return { fetchAdrSummaries: vi.fn().mockResolvedValue([{ id: 3, title: 'Old decision', status: 'accepted', archived: true }]) };
    }),
}));

describe('useNamespaceItems and archived items', () => {
    it('asks for archived items only when told to, and loads again when the choice changes', async () => {
        const { result, rerender } = renderHook(({ include }) => useNamespaceItems('traderx', include), {
            initialProps: { include: false },
        });
        await waitFor(() => expect(result.current.loading).toBe(false));
        const calm = vi.mocked(CalmService).mock.results[0].value;
        expect(calm.fetchArchitectureSummaries).toHaveBeenLastCalledWith('traderx', undefined, undefined, false);
        expect(calm.fetchFlowSummaries).toHaveBeenLastCalledWith('traderx', false);

        calm.fetchArchitectureSummaries.mockResolvedValue([{ id: '2', name: 'Old', description: '', archived: true }]);
        rerender({ include: true });

        expect(result.current.loading).toBe(true);
        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(calm.fetchArchitectureSummaries).toHaveBeenLastCalledWith('traderx', undefined, undefined, true);
        expect(result.current.groups.find((g) => g.type === 'Architectures')?.items[0].archived).toBe(true);
    });

    it('carries the flag of an ADR and an interface', async () => {
        const { result } = renderHook(() => useNamespaceItems('traderx', true));
        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(result.current.groups.find((g) => g.type === 'ADRs')?.items[0].archived).toBe(true);
        expect(result.current.groups.find((g) => g.type === 'Interfaces')?.items[0].archived).toBe(true);
    });
});
