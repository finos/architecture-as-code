import { useContext } from 'react';
import { BlockScopeContext } from '../blocks/BlockScope.js';
import { parseProposal } from './proposal.js';
import { ProposalReviewButton } from './ProposalReviewButton.js';

/** A `proposal` block: a Review link for the document. It shows only in a slot, which names the extension. */
export function ProposalBlock({ proposal }: { proposal: unknown }) {
    const scope = useContext(BlockScopeContext);
    const parsed = parseProposal(proposal);
    if (!scope || !parsed) {
        return <p className="text-sm text-base-content/50 italic">This place cannot show a proposal.</p>;
    }
    return (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-base-300 px-3 py-2" data-testid="proposal-block">
            <span className="text-sm text-base-content/70">{scope.extension.name} proposes an architecture.</span>
            <ProposalReviewButton extension={scope.extension} proposal={parsed} />
        </div>
    );
}
