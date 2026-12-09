import { useState } from 'react';
import { ExtensionSummary } from '../../model/extensions.js';
import { ExtensionProposal } from './proposal.js';
import { ProposalReviewDialog } from './ProposalReviewDialog.js';

interface ProposalReviewButtonProps {
    extension: Pick<ExtensionSummary, 'id' | 'name' | 'logo'>;
    proposal: ExtensionProposal;
    className?: string;
}

/** The Review link of a proposal. The proposal stays in memory until the user saves it or leaves the page. */
export function ProposalReviewButton({ extension, proposal, className = 'btn btn-sm btn-outline normal-case' }: ProposalReviewButtonProps) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button type="button" className={className} onClick={() => setOpen(true)} data-testid="proposal-review">
                Review: {proposal.label}
            </button>
            {open && <ProposalReviewDialog extension={extension} proposal={proposal} onClose={() => setOpen(false)} />}
        </>
    );
}
