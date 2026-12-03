import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ArchivedBadge } from './ArchivedBadge.js';
import { ShowArchivedToggle } from './ShowArchivedToggle.js';

describe('ArchivedBadge', () => {
    it('says Archived by default', () => {
        render(<ArchivedBadge />);

        expect(screen.getByTestId('archived-badge')).toHaveTextContent('Archived');
    });

    it('takes its own text and a hover title', () => {
        render(<ArchivedBadge label="Archived with its document" title="2026-12-02 10:00 UTC" />);

        expect(screen.getByTestId('archived-badge')).toHaveTextContent('Archived with its document');
        expect(screen.getByTitle('2026-12-02 10:00 UTC')).toBeInTheDocument();
    });
});

describe('ShowArchivedToggle', () => {
    it('is a labelled checkbox that shows its state', () => {
        render(<ShowArchivedToggle checked={false} onChange={() => {}} />);

        expect(screen.getByRole('checkbox', { name: 'Show archived' })).not.toBeChecked();
    });

    it('reports the new state when it is clicked', () => {
        const onChange = vi.fn();
        render(<ShowArchivedToggle checked={false} onChange={onChange} />);

        fireEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));

        expect(onChange).toHaveBeenCalledWith(true);
    });
});
