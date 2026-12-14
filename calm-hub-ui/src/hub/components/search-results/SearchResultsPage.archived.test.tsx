import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupedSearchResults } from '../../../model/search.js';
import { SearchService } from '../../../service/search-service.js';
import { SHOW_ARCHIVED_STORAGE_KEY } from '../../hooks/useShowArchived.js';
import { SearchResultsPage } from './SearchResultsPage.js';

const NONE: GroupedSearchResults = {
    architectures: [], patterns: [], flows: [], standards: [], interfaces: [], controls: [], adrs: [],
};
const LIVE = { namespace: 'finos', id: '1', name: 'Quokka live', description: '' };
const OLD = { namespace: 'finos', id: '2', name: 'Quokka old', description: '', archived: true };

const renderPage = (search: ReturnType<typeof vi.fn>) =>
    render(
        <MemoryRouter initialEntries={['/search?q=quokka']}>
            <SearchResultsPage searchService={{ search } as unknown as SearchService} />
        </MemoryRouter>
    );

describe('SearchResultsPage archived results', () => {
    beforeEach(() => localStorage.removeItem(SHOW_ARCHIVED_STORAGE_KEY));
    afterEach(() => localStorage.removeItem(SHOW_ARCHIVED_STORAGE_KEY));

    it('leaves archived documents out by default and searches again when the toggle is turned on', async () => {
        const search = vi.fn((_query: string, include: boolean) =>
            Promise.resolve({ ...NONE, architectures: include ? [LIVE, OLD] : [LIVE] })
        );
        renderPage(search);

        expect(await screen.findByText('Quokka live')).toBeInTheDocument();
        expect(screen.queryByText('Quokka old')).not.toBeInTheDocument();
        expect(search).toHaveBeenLastCalledWith('quokka', false);

        fireEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));

        expect(await screen.findByText('Quokka old')).toBeInTheDocument();
        expect(search).toHaveBeenLastCalledWith('quokka', true);
        expect(localStorage.getItem(SHOW_ARCHIVED_STORAGE_KEY)).toBe('true');
    });

    it('badges and dims only the archived result', async () => {
        localStorage.setItem(SHOW_ARCHIVED_STORAGE_KEY, 'true');
        renderPage(vi.fn().mockResolvedValue({ ...NONE, architectures: [LIVE, OLD] }));

        await waitFor(() => expect(screen.getByText('Quokka old')).toBeInTheDocument());

        expect(screen.getAllByTestId('archived-badge')).toHaveLength(1);
        expect(screen.getByText('Quokka old').closest('button')).toHaveClass('opacity-60');
        expect(screen.getByText('Quokka live').closest('button')).not.toHaveClass('opacity-60');
    });

    it('shows no toggle when there is no search term', () => {
        render(
            <MemoryRouter initialEntries={['/search']}>
                <SearchResultsPage searchService={{ search: vi.fn() } as unknown as SearchService} />
            </MemoryRouter>
        );

        expect(screen.queryByRole('checkbox', { name: 'Show archived' })).not.toBeInTheDocument();
    });
});
