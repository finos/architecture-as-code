import { useMemo } from 'react';
import { DecoratorCard, decoratorKeys } from '../../../decorator-renderer/index.js';
import type { DecoratorView } from '../../../visualizer/contracts/contracts.js';
import { useDecorators } from '../../../visualizer/context/DecoratorsContext.js';
import { matchesView, viewTitle } from '../../../visualizer/overlay/overlayEngine.js';

/**
 * The decorators of one decorator view, chosen in the overlay legend. The list has all of them, also the older ones and
 * the ones whose `applies-to` names no element on the diagram, which no badge shows.
 */
export function DecoratorViewDetails({ view }: { view: DecoratorView }) {
    const { decorators, architectureTarget } = useDecorators();
    const matching = useMemo(() => decorators.filter((decorator) => matchesView(view, decorator)), [decorators, view]);
    const keys = useMemo(() => decoratorKeys(matching), [matching]);
    return (
        <div className="p-4 flex flex-col gap-2">
            <h3 className="font-semibold">{viewTitle(view)}</h3>
            <p className="text-xs text-base-content/60">
                {matching.length === 0
                    ? 'This version has no decorators of this view.'
                    : `${matching.length} ${matching.length === 1 ? 'decorator' : 'decorators'} of this version, also the ones that no badge shows.`}
            </p>
            {matching.map((decorator, index) => (
                <DecoratorCard key={keys[index]} decorator={decorator} architectureTarget={architectureTarget} />
            ))}
        </div>
    );
}
