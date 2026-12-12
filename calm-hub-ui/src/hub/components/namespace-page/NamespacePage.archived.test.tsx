import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NamespaceCounts } from '../../../model/counts.js';
import { SHOW_ARCHIVED_STORAGE_KEY } from '../../hooks/useShowArchived.js';
import { NamespacePage } from './NamespacePage.js';
import { useNamespaceItems } from './useNamespaceItems.js';

vi.mock('./useNamespaceItems.js', () => ({ useNamespaceItems: vi.fn() }));
vi.mock('./NamespaceConventions.js', () => ({ NamespaceConventions: () => null }));

const counts: NamespaceCounts = {
    namespace: 'traderx',
    architectures: 2,
    patterns: 0,
    flows: 0,
    standards: 0,
    adrs: 0,
    interfaces: 0,
    total: 2,
};

const GROUPS = [
    {
        type: 'Architectures',
        items: [
            { id: '1', name: 'Live architecture' },
            { id: '2', name: 'Old architecture', archived: true },
        ],
    },
];

const renderPage = () =>
    render(
        <MemoryRouter initialEntries={['/namespace/traderx']}>
            <NamespacePage namespace="traderx" counts={counts} />
        </MemoryRouter>
    );

describe('NamespacePage archived items', () => {
    beforeEach(() => {
        localStorage.removeItem(SHOW_ARCHIVED_STORAGE_KEY);
        vi.mocked(useNamespaceItems).mockReturnValue({ groups: GROUPS, loading: false } as never);
    });
    afterEach(() => {
        localStorage.removeItem(SHOW_ARCHIVED_STORAGE_KEY);
        vi.clearAllMocks();
    });

    it('leaves archived items out by default: the toggle is off', () => {
        renderPage();

        expect(screen.getByRole('checkbox', { name: 'Show archived' })).not.toBeChecked();
        expect(useNamespaceItems).toHaveBeenLastCalledWith('traderx', false);
    });

    it('asks for archived items when the toggle is turned on, and keeps the choice', () => {
        renderPage();

        fireEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));

        expect(screen.getByRole('checkbox', { name: 'Show archived' })).toBeChecked();
        expect(useNamespaceItems).toHaveBeenLastCalledWith('traderx', true);
        expect(localStorage.getItem(SHOW_ARCHIVED_STORAGE_KEY)).toBe('true');
    });

    it('starts with the choice that the browser kept', () => {
        localStorage.setItem(SHOW_ARCHIVED_STORAGE_KEY, 'true');

        renderPage();

        expect(screen.getByRole('checkbox', { name: 'Show archived' })).toBeChecked();
        expect(useNamespaceItems).toHaveBeenLastCalledWith('traderx', true);
    });

    it('badges and dims only the archived card', () => {
        renderPage();

        const badges = screen.getAllByTestId('archived-badge');
        expect(badges).toHaveLength(1);
        expect(badges[0].closest('article')).toHaveClass('opacity-60');
        expect(screen.getByText('Live architecture').closest('article')).not.toHaveClass('opacity-60');
    });
});
