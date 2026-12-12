import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DecoratorsContext } from '../../../visualizer/context/DecoratorsContext.js';
import { fakeDecorator, fakeView } from '../../../test-support/fake-overlays.js';
import { DecoratorViewDetails } from './DecoratorViewDetails.js';

describe('DecoratorViewDetails', () => {
    it('lists the decorators of the view and marks the ones that apply to every version', () => {
        const architectureTarget = '/api/calm/namespaces/finos/architectures/42';
        const decorators = [
            { ...fakeDecorator('every', {}), target: [architectureTarget] },
            { ...fakeDecorator('one', {}), target: [`${architectureTarget}/versions/1-0-0`] },
            { ...fakeDecorator('other-type', {}), type: 'deployment', target: [architectureTarget] },
        ];
        render(
            <DecoratorsContext.Provider value={{ decorators, drawnAs: new Map(), architectureTarget }}>
                <DecoratorViewDetails view={fakeView('ext')} />
            </DecoratorsContext.Provider>
        );
        expect(screen.getByText('every')).toBeInTheDocument();
        expect(screen.getByText('one')).toBeInTheDocument();
        expect(screen.queryByText('other-type')).not.toBeInTheDocument();
        expect(screen.getAllByText('All versions')).toHaveLength(1);
    });
});
