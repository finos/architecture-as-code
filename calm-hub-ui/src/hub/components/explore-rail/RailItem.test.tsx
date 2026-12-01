import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import { RailItem } from './RailItem.js';
import { redesignTokens } from '../../../theme/redesign-tokens.js';
import { colors } from '../../../theme/colors.js';

const renderItem = (props: { label: string; count: number; active: boolean; to: string }) =>
    render(
        <MemoryRouter>
            <RailItem {...props} />
        </MemoryRouter>
    );

describe('RailItem', () => {
    it('renders the label and a count badge linking to its route', () => {
        renderItem({ label: 'finos', count: 5, active: false, to: '/namespace/finos' });
        const link = screen.getByRole('link', { name: /finos/ });
        expect(link).toHaveAttribute('href', '/namespace/finos');
        expect(screen.getByTestId('count-badge')).toHaveTextContent('5');
    });

    it('applies the active tint, accent and aria-current when active', () => {
        renderItem({ label: 'finos', count: 5, active: true, to: '/namespace/finos' });
        const link = screen.getByRole('link', { name: /finos/ });
        expect(link).toHaveInlineStyle({ backgroundColor: colors.redesign.tintBg });
        expect(link).toHaveInlineStyle({ boxShadow: redesignTokens.shadow.railAccent });
        expect(link).toHaveAttribute('aria-current', 'page');
    });

    it('does not set aria-current when resting', () => {
        renderItem({ label: 'finos', count: 5, active: false, to: '/namespace/finos' });
        expect(screen.getByRole('link', { name: /finos/ })).not.toHaveAttribute('aria-current');
    });
});
