import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { SectionHeader } from './SectionHeader.js';

vi.mock('../../../components/archive/ArchiveControls.js', () => ({
    ArchiveControls: ({ typeSegment, id, version }: { typeSegment: string; id: string; version: string }) => (
        <div data-testid="archive-controls">{`${typeSegment}/${id}/${version}`}</div>
    ),
}));

const renderHeader = (typeSegment: string) =>
    render(
        <MemoryRouter>
            <SectionHeader icon={null} namespace="finos" id="42" version="1.0.0" typeSegment={typeSegment} />
        </MemoryRouter>
    );

describe('SectionHeader archive controls', () => {
    it.each(['architectures', 'patterns', 'flows', 'standards', 'interfaces', 'adrs', 'timelines'])(
        'shows the archive controls for %s',
        (typeSegment) => {
            renderHeader(typeSegment);

            expect(screen.getByTestId('archive-controls')).toHaveTextContent(`${typeSegment}/42/1.0.0`);
        }
    );

    it.each(['controls', 'documents'])('shows no archive controls for %s, which have no route by namespace', (typeSegment) => {
        renderHeader(typeSegment);

        expect(screen.queryByTestId('archive-controls')).not.toBeInTheDocument();
    });
});
