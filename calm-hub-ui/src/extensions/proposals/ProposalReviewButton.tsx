import { useState } from 'react';
import { ExtensionSummary } from '../../model/extensions.js';
import { ExtensionProposal } from './proposal.js';
import { ProposalReviewDialog } from './ProposalReviewDialog.js';

interface ProposalReviewButtonProps {
    extension: Pick<ExtensionSummary, 'id' | 'name' | 'logo'>;
    proposal: ExtensionProposal;
    className?: string;
}

/**
 * The Review link of a proposal. The proposal stays in memory until the user saves it or leaves the page. The review
 * keeps the proposal that it opened with, so a new reply cannot change what the user saves.
 */
export function ProposalReviewButton({ extension, proposal, className = 'btn btn-sm btn-outline normal-case' }: ProposalReviewButtonProps) {
    const [reviewed, setReviewed] = useState<ExtensionProposal>();
    return (
        <>
            <button type="button" className={className} onClick={() => setReviewed(proposal)} data-testid="proposal-review">
                Review: {proposal.label}
            </button>
            {reviewed && <ProposalReviewDialog extension={extension} proposal={reviewed} onClose={() => setReviewed(undefined)} />}
        </>
    );
}
