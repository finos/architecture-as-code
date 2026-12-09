import { FormEvent, useId, useState } from 'react';
import { ProposalCheck } from '../../service/extension-service.js';
import { DestinationLink } from '../../navigation/DestinationLink.js';
import { ExtensionProposal, NAME, PROPOSAL_ID, PROPOSAL_VERSION, suggestedName, suggestedVersion } from './proposal.js';
import { useWritableNamespaces } from './useWritableNamespaces.js';

import { ProposalSaveState, SaveChoice } from './proposalSaves.js';

export type { SaveChoice };

interface ProposalSaveFormProps {
    proposal: ExtensionProposal;
    /** Saving is off until the schema check passes. */
    check?: ProposalCheck;
    /** The save of this proposal, kept outside the review. */
    saved?: ProposalSaveState;
    onSave: (choice: SaveChoice) => void;
}

/** The first choice of namespace: the target when the user can write it, else the first one they can write. */
function firstNamespace(proposal: ExtensionProposal, namespaces: string[], canWrite: (ns: string) => boolean) {
    const target = proposal.target?.namespace;
    return target && canWrite(target) ? target : namespaces[0] ?? target ?? '';
}

/** Where to save the proposal. Nothing goes to Hub before the user presses Save. */
export function ProposalSaveForm({ proposal, check, saved, onSave }: ProposalSaveFormProps) {
    const { namespaces, canWrite } = useWritableNamespaces();
    const listId = useId();
    const [namespace, setNamespace] = useState<string>();
    const shownNamespace = namespace ?? firstNamespace(proposal, namespaces, canWrite);
    const sameTarget = shownNamespace === proposal.target?.namespace && !!proposal.target?.id;
    const [name, setName] = useState<string>();
    const shownName = name ?? (sameTarget ? proposal.target!.id! : suggestedName(proposal.label));
    const [version, setVersion] = useState<string>();
    const shownVersion = version ?? (sameTarget ? suggestedVersion(proposal.target?.baseVersion) : suggestedVersion());
    const [title, setTitle] = useState(proposal.label);
    const [description, setDescription] = useState('');
    const phase = saved ?? { kind: 'editing' as const };

    const problems = [
        !shownNamespace && 'Choose a namespace.',
        shownNamespace && !canWrite(shownNamespace) && `You cannot write to ${shownNamespace}.`,
        !(NAME.test(shownName) || (PROPOSAL_ID.test(shownName) && sameTarget)) && 'The name must start with a letter and have only letters, digits and single dashes.',
        !PROPOSAL_VERSION.test(shownVersion) && 'The version must be like 1.0.0 or 1.0.0-SNAPSHOT.',
        !title.trim() && 'Enter a title.',
    ].filter((p): p is string => !!p);
    const blocked = !check?.valid || problems.length > 0 || phase.kind === 'saving' || phase.kind === 'done' || phase.kind === 'unknown';

    const submit = (event: FormEvent) => {
        event.preventDefault();
        // React passes a submit event on to an enclosing form, such as the extension form that showed the proposal.
        event.stopPropagation();
        if (blocked) return;
        onSave({ namespace: shownNamespace, name: shownName, version: shownVersion, title: title.trim(), description });
    };

    if (phase.kind === 'done') {
        const { choice } = phase;
        return (
            <div role="status" className="alert alert-success text-sm flex flex-wrap" data-testid="proposal-saved">
                <span>
                    Saved as {choice.namespace} / {choice.name} {choice.version}.
                </span>
                <DestinationLink destination={{ hub: { namespace: choice.namespace, type: 'architectures', id: choice.name, version: choice.version } }} className="link">
                    Open it
                </DestinationLink>
            </div>
        );
    }

    return (
        <form className="flex flex-col gap-3" onSubmit={submit} aria-label="Save the proposal">
            <div className="grid gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1 min-w-0">
                    <span className="text-sm font-medium">Namespace</span>
                    <input className="input input-bordered input-sm w-full" list={listId} value={shownNamespace} onChange={(e) => setNamespace(e.target.value)} />
                    <datalist id={listId}>
                        {namespaces.map((ns) => (
                            <option key={ns} value={ns} />
                        ))}
                    </datalist>
                </label>
                <label className="flex flex-col gap-1 min-w-0">
                    <span className="text-sm font-medium">Name</span>
                    <input className="input input-bordered input-sm w-full" value={shownName} onChange={(e) => setName(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 min-w-0">
                    <span className="text-sm font-medium">Version</span>
                    <input className="input input-bordered input-sm w-full" value={shownVersion} onChange={(e) => setVersion(e.target.value)} />
                </label>
            </div>
            <label className="flex flex-col gap-1 min-w-0">
                <span className="text-sm font-medium">Title</span>
                <input className="input input-bordered input-sm w-full" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </label>
            <label className="flex flex-col gap-1 min-w-0">
                <span className="text-sm font-medium">Description (optional)</span>
                <textarea className="textarea textarea-bordered textarea-sm w-full" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
            </label>
            {sameTarget && (
                <p className="text-sm m-0 text-base-content/70">
                    This adds a version to {shownNamespace} / {shownName}. A release version cannot be saved again; a -SNAPSHOT version can.
                </p>
            )}
            {problems.length > 0 && (
                <ul className="text-sm text-error m-0 pl-5" data-testid="proposal-problems">
                    {problems.map((p) => (
                        <li key={p}>{p}</li>
                    ))}
                </ul>
            )}
            {phase.kind === 'failed' && (
                <div role="alert" className="alert alert-error text-sm">
                    Not saved. {phase.message ?? 'CALM Hub refused the save.'}
                </div>
            )}
            {phase.kind === 'unknown' && (
                <div role="alert" className="alert alert-warning text-sm">
                    CALM Hub did not reply, so the proposal may have been saved. Check {shownNamespace} before you save it again.
                </div>
            )}
            <div className="flex gap-2">
                <button type="submit" className="btn btn-primary btn-sm" aria-disabled={blocked}>
                    {phase.kind === 'saving' ? 'Saving…' : `Save to ${shownNamespace || 'a namespace'}`}
                </button>
            </div>
        </form>
    );
}
