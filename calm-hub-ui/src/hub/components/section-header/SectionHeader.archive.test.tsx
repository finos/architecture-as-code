import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { UserAccessContext } from '../../../admin/context/UserAccessContext.js';
import type { CurrentUserAccessState } from '../../../admin/hooks/useCurrentUserAccess.js';
import { UiConfigContext } from '../../../components/ui-config/UiConfigContext.js';
import { SectionHeader } from './SectionHeader.js';

const metadata = vi.fn();

vi.mock('../../../service/archive-service.js', () => ({
    ArchiveService: vi.fn().mockImplementation(function () {
        return { fetchMetadata: (...args: unknown[]) => metadata(...args) };
    }),
}));

const ACTIVE = { status: 'ACTIVE', user: {}, calm: {} };
const ARCHIVED = { status: 'ARCHIVED', user: {}, calm: { archivedDateTime: '2026-12-02T09:00:00.000Z', archivedBy: 'bob' } };
const WRITER: CurrentUserAccessState = {
    grants: [], loading: false, error: null, isGlobalAdmin: false,
    canAdminNamespace: () => false, canWriteNamespace: () => true, canWriteDomain: () => false,
};

const renderHeader = (typeSegment: string, document = ACTIVE) => {
    metadata.mockResolvedValue(document);
    return render(
        <MemoryRouter>
            <UiConfigContext.Provider value={{ capabilities: { writable: true, archive: true } }}>
                <UserAccessContext.Provider value={WRITER}>
                    <SectionHeader icon={null} namespace="finos" id="42" version="1.0.0" typeSegment={typeSegment} />
                </UserAccessContext.Provider>
            </UiConfigContext.Provider>
        </MemoryRouter>
    );
};

describe('SectionHeader archive state', () => {
    it.each(['architectures', 'patterns', 'flows', 'standards', 'interfaces', 'adrs', 'timelines'])(
        'puts a small archive menu in the title bar of %s, and nothing else for an active item',
        async (typeSegment) => {
            renderHeader(typeSegment);

            const menu = await screen.findByRole('button', { name: 'Archive options' });

            expect(menu.closest('h2')).toBeNull();
            expect(menu.closest('.bg-base-200')).not.toBeNull();
            expect(screen.queryByTestId('archive-status')).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'Archive document' })).not.toBeInTheDocument();
        }
    );

    it('shows a row of badges under the title only when something is archived', async () => {
        renderHeader('architectures', ARCHIVED);

        expect(await screen.findByTestId('archive-status')).toHaveTextContent('Document archived');
        fireEvent.click(screen.getByRole('button', { name: 'Archive options' }));
        expect(screen.getByRole('button', { name: 'Unarchive document' })).toBeInTheDocument();
    });

    it.each(['controls', 'documents'])('has no archive state for %s, which have no route by namespace', async (typeSegment) => {
        metadata.mockClear();
        renderHeader(typeSegment);
        await act(async () => {});

        expect(screen.queryByRole('button', { name: 'Archive options' })).not.toBeInTheDocument();
        expect(metadata).not.toHaveBeenCalled();
    });
});
