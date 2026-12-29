import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ControlRequirementItem } from './ControlRequirementItem.js';

describe('ControlRequirementItem URL schemes', () => {
    it('links http and https URLs', () => {
        render(<ControlRequirementItem requirement={{ 'requirement-url': 'https://example.com/r' }} />);

        expect(screen.getByRole('link')).toHaveAttribute('href', 'https://example.com/r');
    });

    it.each(['requirement-url', 'config-url'])('gives an unsafe %s no href', (field) => {
        render(<ControlRequirementItem requirement={{ 'requirement-url': '', [field]: 'data:text/html,x' }} />);

        expect(screen.getByText(/data:text/).closest('a')).not.toHaveAttribute('href');
    });
});
