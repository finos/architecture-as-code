import { describe, expect, it, vi } from 'vitest';
import type { AdrService } from '../../../service/adr-service/adr-service.js';
import type { ArchiveService } from '../../../service/archive-service.js';
import type { CalmService } from '../../../service/calm-service.js';
import { resolveResourceDetailPath } from './navigation-loaders.js';

const calm = (versions: string[]) => ({ fetchArchitectureVersions: vi.fn().mockResolvedValue(versions) }) as unknown as CalmService;
const adr = {} as AdrService;

describe('resolveResourceDetailPath and archived documents', () => {
    it('opens the latest of all versions when a document has none in its default list', async () => {
        const fetchAllVersions = vi.fn().mockResolvedValue(['1.0.0', '2.0.0']);

        const path = await resolveResourceDetailPath('1', 'Architectures', 'workshop', calm([]), adr,
            { fetchAllVersions } as unknown as ArchiveService);

        expect(path).toBe('/workshop/architectures/1/2.0.0');
        expect(fetchAllVersions).toHaveBeenCalledWith('workshop', 'architectures', '1');
    });

    it('does not ask for all versions of a document that has a visible one', async () => {
        const fetchAllVersions = vi.fn();

        await resolveResourceDetailPath('1', 'Architectures', 'workshop', calm(['1.0.0']), adr,
            { fetchAllVersions } as unknown as ArchiveService);

        expect(fetchAllVersions).not.toHaveBeenCalled();
    });

    it('has nowhere to go when neither list gives a version', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const archive = { fetchAllVersions: vi.fn().mockRejectedValue(new Error('500')) } as unknown as ArchiveService;

        expect(await resolveResourceDetailPath('1', 'Architectures', 'workshop', calm([]), adr, archive)).toBeNull();
        vi.restoreAllMocks();
    });
});
