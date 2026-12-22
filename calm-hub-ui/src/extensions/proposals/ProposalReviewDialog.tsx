import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExtensionSummary } from '../../model/extensions.js';
import { ProposalCheck } from '../../service/extension-service.js';
import { useExtensionRefresh } from '../extensionRefresh.js';
import { useExtensionService } from '../ExtensionsContext.js';
import { ExtensionLogo } from '../ExtensionLogo.js';
import { useSlotHost } from '../slotActivity.js';
import { ExtensionProposal } from './proposal.js';
import { ProposalDiagram } from './ProposalDiagram.js';
import { ProposalSaveForm } from './ProposalSaveForm.js';
import { proposalKey, SaveChoice, useProposalSaves, useProposalSaveState } from './proposalSaves.js';

interface ProposalReviewDialogProps {
    extension: Pick<ExtensionSummary, 'id' | 'name' | 'logo'>;
    proposal: ExtensionProposal;
    onClose: () => void;
    /** A change that Hub applied (#4108). The review shows it compared with the document from before, and cannot save. */
    applied?: { version: string; base: string; before: Record<string, unknown> };
}

type Check = { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; check: ProposalCheck };

/**
 * The review of a proposal: the diagram, the schema check and the save form. CALM Hub checks the document when the
 * review opens, and saves only when the user confirms, with the user's own grant.
 */
export function ProposalReviewDialog({ extension, proposal, onClose, applied }: ProposalReviewDialogProps) {
    const service = useExtensionService();
    const refresh = useExtensionRefresh();
    const ref = useRef<HTMLDialogElement>(null);
    const headingId = useId();
    const [check, setCheck] = useState<Check>({ status: 'loading' });

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog || dialog.open) return;
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
    }, []);
    // A move to another host ends the modal state, as for ConfirmActionDialog.
    const host = useSlotHost();
    useLayoutEffect(() => {
        const dialog = ref.current;
        if (!dialog?.open || dialog.matches(':modal') || typeof dialog.showModal !== 'function' || typeof dialog.close !== 'function') return;
        dialog.close();
        dialog.showModal();
    }, [host]);

    useEffect(() => {
        if (applied) return;
        let cancelled = false;
        service
            .checkProposal(extension.id, proposal)
            .then((result) => !cancelled && setCheck({ status: 'loaded', check: result }))
            .catch(() => !cancelled && setCheck({ status: 'failed' }));
        return () => {
            cancelled = true;
        };
    }, [applied, service, extension.id, proposal]);

    const close = () => {
        const dialog = ref.current;
        if (dialog?.open && typeof dialog.close === 'function') dialog.close();
        onClose();
    };

    const saves = useProposalSaves();
    const key = proposalKey(extension.id, proposal);
    const saved = useProposalSaveState(saves, key);
    const save = (choice: SaveChoice) =>
        saves.save(key, choice, async () => {
            const outcome = await service.saveProposal(extension.id, { ...choice, document: proposal.document, proposedTarget: proposal.target ?? null });
            if (outcome.kind === 'saved') refresh.refresh(extension.id);
            if (outcome.kind === 'failed' && outcome.check) setCheck({ status: 'loaded', check: outcome.check });
            return outcome;
        });

    const loaded = check.status === 'loaded' ? check.check : undefined;
    // In the body, so that the dialog is never inside the form of the extension that showed the proposal.
    return createPortal(
        <dialog
            ref={ref}
            className="modal"
            aria-labelledby={headingId}
            onCancel={(event) => {
                event.preventDefault();
                close();
            }}
        >
            <div className="modal-box max-w-6xl w-11/12 flex flex-col gap-4">
                <header className="flex flex-col gap-1">
                    <h3 id={headingId} className="font-bold text-lg m-0 wrap-anywhere">
                        {applied ? 'Changes' : 'Review'}: {proposal.label}
                    </h3>
                    <p className="text-sm m-0 text-base-content/70 flex items-center gap-1 flex-wrap">
                        Proposed by <ExtensionLogo extension={extension} /> {extension.name}.{' '}
                        {applied ? `CALM Hub saved it as ${applied.version}, from ${applied.base}.` : 'Nothing is saved until you save it.'}
                    </p>
                </header>
                {applied && <ProposalDiagram proposal={proposal} base={{ version: applied.base, document: applied.before }} />}
                {/* Only a document that matches the schema has the shape that the diagram reads. */}
                {loaded?.valid && <ProposalDiagram proposal={proposal} />}
                {!applied && (
                    <section aria-label="Schema check" className="text-sm" data-testid="proposal-check">
                        {check.status === 'loading' && <p className="m-0">Checking the document against the CALM schema…</p>}
                        {check.status === 'failed' && (
                            <p role="alert" className="m-0 text-error">
                                CALM Hub could not check the document, so it cannot be saved.
                            </p>
                        )}
                        {loaded?.valid && <p className="m-0 text-success">The document matches the CALM schema.</p>}
                        {loaded && !loaded.valid && (
                            <div role="alert" className="text-error">
                                <p className="m-0">The document does not match the CALM schema, so it cannot be saved:</p>
                                <ul className="m-0 pl-5">
                                    {loaded.errors.map((e, at) => (
                                        <li key={at} className="wrap-anywhere">
                                            <code>{e.location || '/'}</code> {e.error}
                                        </li>
                                    ))}
                                </ul>
                                {loaded.moreErrors > 0 && <p className="m-0">And {loaded.moreErrors} more.</p>}
                            </div>
                        )}
                    </section>
                )}
                {!applied && <ProposalSaveForm proposal={proposal} check={loaded} saved={saved} onSave={save} />}
                <div className="modal-action mt-0">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={close}>
                        Close
                    </button>
                </div>
            </div>
        </dialog>,
        document.body
    );
}
