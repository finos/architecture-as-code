import { useState } from 'react';
import { ExtensionSummary } from '../../model/extensions.js';
import { ExtensionProposal } from './proposal.js';
import { ProposalReviewDialog } from './ProposalReviewDialog.js';

interface ProposalReviewButtonProps {
    extension: Pick<ExtensionSummary, 'id' | 'name' | 'logo'>;
    proposal: ExtensionProposal;
    className?: string;
    /** A change that Hub applied: the button shows the changes, without a save (#4108). */
    applied?: { version: string; base: string; before: Record<string, unknown> };
}

/**
 * The Review link of a proposal. The proposal stays in memory until the user saves it or leaves the page. The review
 * keeps the proposal that it opened with, so a new reply cannot change what the user saves.
 */
export function ProposalReviewButton({ extension, proposal, className = 'btn btn-sm btn-outline normal-case', applied }: ProposalReviewButtonProps) {
    const [reviewed, setReviewed] = useState<ExtensionProposal>();
    return (
        <>
            <button type="button" className={className} onClick={() => setReviewed(proposal)} data-testid="proposal-review">
                {applied ? 'Show changes' : `Review: ${proposal.label}`}
            </button>
            {reviewed && <ProposalReviewDialog extension={extension} proposal={reviewed} applied={applied} onClose={() => setReviewed(undefined)} />}
        </>
    );
}
