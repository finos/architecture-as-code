import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AdrService } from '../service/adr-service/adr-service.js';
import type { ArchiveService } from '../service/archive-service.js';
import type { CalmService } from '../service/calm-service.js';
import { useSearchNavigation } from './useSearchNavigation.js';

describe('useSearchNavigation and an archived document', () => {
    it('opens the latest of all versions when the result has none in its default list', async () => {
        const calmService = { fetchArchitectureVersions: vi.fn().mockResolvedValue([]) } as unknown as CalmService;
        const archiveService = { fetchAllVersions: vi.fn().mockResolvedValue(['1.0.0', '2.0.0']) };
        const { result } = renderHook(
            () => ({
                search: useSearchNavigation({
                    calmService,
                    adrService: {} as AdrService,
                    archiveService: archiveService as unknown as ArchiveService,
                }),
                location: useLocation(),
            }),
            { wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter> }
        );

        await act(async () => {
            result.current.search.navigateToResult({
                type: 'architectures',
                result: { namespace: 'workshop', id: '1', name: 'Old', description: '' },
            });
        });

        await waitFor(() => expect(result.current.location.pathname).toBe('/workshop/architectures/1/2.0.0'));
        expect(archiveService.fetchAllVersions).toHaveBeenCalledWith('workshop', 'architectures', '1');
    });
});
