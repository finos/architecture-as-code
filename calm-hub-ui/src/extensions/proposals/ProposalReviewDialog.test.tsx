import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserAccessContext } from '../../admin/context/UserAccessContext.js';
import type { CurrentUserAccessState } from '../../admin/hooks/useCurrentUserAccess.js';
import { ArchiveService } from '../../service/archive-service.js';
import { CalmService } from '../../service/calm-service.js';
import { ExtensionService, ProposalSave } from '../../service/extension-service.js';
import { PersonalNamespaceService } from '../../service/personal-namespace-service.js';
import { ExtensionsProvider } from '../ExtensionsContext.js';
import { ExtensionProposal } from './proposal.js';
import { ProposalReviewButton } from './ProposalReviewButton.js';

vi.mock('../../diff/components/DiffGraph.js', () => ({ DiffGraph: () => <div data-testid="diff-graph" /> }));

const extension = { id: 'importer', name: 'Diagram Importer' };
const document = { $schema: 'https://calm.finos.org/release/1.2/meta/calm.json', nodes: [], relationships: [] };
const NEW: ExtensionProposal = { label: 'Payments platform', resourceType: 'architectures', target: { namespace: 'finos' }, document };
const VERSION: ExtensionProposal = { ...NEW, target: { namespace: 'finos', id: 'payments', baseVersion: '1.2.0' } };

function access(writable: string[]): CurrentUserAccessState {
    const canWrite = (ns: string) => writable.some((w) => ns === w || ns.startsWith(w + '.'));
    return {
        grants: writable.map((namespace, userAccessId) => ({ userAccessId, username: 'alice', permission: 'write' as const, namespace })),
        loading: false,
        error: null,
        isGlobalAdmin: false,
        canAdminNamespace: () => false,
        canWriteNamespace: canWrite,
        canWriteDomain: () => false,
    };
}

let saves: ProposalSave[];

beforeEach(() => {
    saves = [];
    vi.spyOn(ExtensionService.prototype, 'fetchExtensions').mockResolvedValue([]);
    vi.spyOn(ExtensionService.prototype, 'checkProposal').mockResolvedValue({ valid: true, errors: [], moreErrors: 0 });
    vi.spyOn(ExtensionService.prototype, 'saveProposal').mockImplementation(async (_id, request) => {
        saves.push(request);
        return { kind: 'saved' };
    });
    vi.spyOn(PersonalNamespaceService.prototype, 'fetchPersonalNamespace').mockResolvedValue({ status: 'owned', name: 'users.alice' });
    vi.spyOn(CalmService.prototype, 'fetchArchitectureSummaries').mockResolvedValue([]);
    vi.spyOn(ArchiveService.prototype, 'fetchAllVersions').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

function tree(proposal: ExtensionProposal, state: CurrentUserAccessState, wrap: (button: ReactNode) => ReactNode = (b) => b) {
    return (
        <MemoryRouter>
            <UserAccessContext.Provider value={state}>
                <ExtensionsProvider>{wrap(<ProposalReviewButton extension={extension} proposal={proposal} />)}</ExtensionsProvider>
            </UserAccessContext.Provider>
        </MemoryRouter>
    );
}

function open(proposal: ExtensionProposal, writable = ['users.alice'], state = access(writable), wrap?: (button: ReactNode) => ReactNode) {
    const view = render(tree(proposal, state, wrap));
    fireEvent.click(screen.getByRole('button', { name: `Review: ${proposal.label}` }));
    return view;
}

async function saveWhenReady() {
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save to users.alice' })).toHaveAttribute('aria-disabled', 'false'));
    fireEvent.click(screen.getByRole('button', { name: 'Save to users.alice' }));
}

describe('ProposalReviewDialog', () => {
    it('checks the document and sends nothing to save until the user confirms', async () => {
        open(NEW);

        expect(await screen.findByText('The document matches the CALM schema.')).toBeInTheDocument();
        expect(ExtensionService.prototype.checkProposal).toHaveBeenCalledWith('importer', NEW);
        expect(screen.getByText(/Proposed by/)).toHaveTextContent('Diagram Importer');
        expect(saves).toEqual([]);
        // The user cannot write the target namespace, so the personal namespace comes first.
        expect(await screen.findByLabelText('Namespace')).toHaveValue('users.alice');
        expect(screen.getByLabelText('Name')).toHaveValue('payments-platform');
        expect(screen.getByLabelText('Version')).toHaveValue('1.0.0-SNAPSHOT');

        fireEvent.click(screen.getByRole('button', { name: 'Save to users.alice' }));

        expect(await screen.findByTestId('proposal-saved')).toHaveTextContent('Saved as users.alice / payments-platform 1.0.0-SNAPSHOT.');
        expect(saves).toEqual([
            {
                namespace: 'users.alice',
                name: 'payments-platform',
                version: '1.0.0-SNAPSHOT',
                title: 'Payments platform',
                description: '',
                document,
                proposedTarget: { namespace: 'finos' },
            },
        ]);
    });

    it('shows the schema errors and does not save a document that is not valid', async () => {
        vi.mocked(ExtensionService.prototype.checkProposal).mockResolvedValue({
            valid: false,
            errors: [{ location: '/nodes/0', error: 'unique-id is required' }],
            moreErrors: 2,
        });
        open(NEW);

        expect(await screen.findByText('unique-id is required')).toBeInTheDocument();
        expect(screen.getByText('And 2 more.')).toBeInTheDocument();
        const save = screen.getByRole('button', { name: /Save to/ });
        expect(save).toHaveAttribute('aria-disabled', 'true');
        fireEvent.click(save);
        expect(saves).toEqual([]);
    });

    it('offers a new version of the target and shows the changes from its base version', async () => {
        vi.spyOn(CalmService.prototype, 'fetchResourceByCustomId').mockResolvedValue({
            id: 'payments',
            version: '1.2.0',
            name: 'finos',
            calmType: 'Architectures',
            data: { nodes: [{ 'unique-id': 'old', 'node-type': 'service', name: 'Old', description: 'Gone' }], relationships: [] },
        } as never);
        open(VERSION, ['finos']);

        expect(await screen.findByTestId('proposal-compare')).toBeInTheDocument();
        expect(CalmService.prototype.fetchResourceByCustomId).toHaveBeenCalledWith('finos', 'payments', '1.2.0', 'Architectures');
        await waitFor(() => expect(screen.getByLabelText('Namespace')).toHaveValue('finos'));
        expect(screen.getByLabelText('Name')).toHaveValue('payments');
        expect(screen.getByLabelText('Version')).toHaveValue('1.3.0-SNAPSHOT');
    });

    it('shows a change that Hub applied compared with the document from before it, and offers no save', async () => {
        vi.spyOn(CalmService.prototype, 'fetchResourceByCustomId');
        const before = { nodes: [{ 'unique-id': 'old', 'node-type': 'service', name: 'Old', description: 'Gone' }], relationships: [] };
        render(
            <MemoryRouter>
                <ExtensionsProvider>
                    <ProposalReviewButton extension={extension} proposal={VERSION} applied={{ version: '1.3.0-SNAPSHOT', base: '1.2.0', before }} />
                </ExtensionsProvider>
            </MemoryRouter>
        );
        fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));

        expect(await screen.findByRole('heading', { name: 'Changes: Payments platform' })).toBeInTheDocument();
        expect(screen.getByText(/CALM Hub saved it as 1\.3\.0-SNAPSHOT, from 1\.2\.0\./)).toBeInTheDocument();
        expect(screen.getByTestId('proposal-compare')).toBeInTheDocument();
        // It compares with the document that Hub replied with, which a later change may have saved over.
        expect(CalmService.prototype.fetchResourceByCustomId).not.toHaveBeenCalled();
        expect(ExtensionService.prototype.checkProposal).not.toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: /^Save/ })).not.toBeInTheDocument();
    });

    it('offers every namespace to a global admin, as to each caller when auth is off', async () => {
        vi.mocked(PersonalNamespaceService.prototype.fetchPersonalNamespace).mockResolvedValue({ status: 'unavailable' });
        vi.spyOn(CalmService.prototype, 'fetchNamespaces').mockResolvedValue(['finos', 'demo']);
        const admin: CurrentUserAccessState = {
            ...access([]),
            grants: [{ userAccessId: 0, username: 'no-auth', permission: 'admin', namespace: 'GLOBAL' }],
            isGlobalAdmin: true,
            canWriteNamespace: () => true,
        };
        open({ ...NEW, target: undefined }, [], admin);

        await waitFor(() => expect(screen.getByLabelText('Namespace')).toHaveValue('finos'));
        expect([...window.document.querySelectorAll('datalist option')].map((o) => o.getAttribute('value'))).toEqual(['finos', 'demo']);
    });

    it('says when Hub may have saved it and lets the user save again', async () => {
        vi.mocked(ExtensionService.prototype.saveProposal).mockImplementation(async (_id, request) => {
            saves.push(request);
            return saves.length === 1 ? { kind: 'unknown' } : { kind: 'saved' };
        });
        open(NEW);
        await saveWhenReady();

        expect(await screen.findByText(/may have been saved/)).toBeInTheDocument();
        await saveWhenReady();

        expect(await screen.findByTestId('proposal-saved')).toBeInTheDocument();
        expect(saves).toHaveLength(2);
    });

    it.each(['payments', '7'])('keeps the architecture details and warns before replacing a version for target %s', async (id) => {
        vi.mocked(CalmService.prototype.fetchArchitectureSummaries).mockResolvedValue([
            { id: '7', customId: 'payments', name: 'Payments platform', description: 'Takes card payments' },
        ] as never);
        vi.mocked(ArchiveService.prototype.fetchAllVersions).mockResolvedValue(['1.2.0', '1.3.0-SNAPSHOT']);
        const fetchBase = id === 'payments' ? 'fetchResourceByCustomId' : 'fetchArchitecture';
        vi.spyOn(CalmService.prototype, fetchBase).mockResolvedValue({
            id: 'payments', version: '1.2.0', name: 'finos', calmType: 'Architectures', data: { nodes: [], relationships: [] },
        } as never);
        open({ ...VERSION, target: { namespace: 'finos', id, baseVersion: '1.2.0' }, label: 'Imported changes' }, ['finos']);

        await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Payments platform'));
        expect(ArchiveService.prototype.fetchAllVersions).toHaveBeenCalledWith('finos', 'architectures', id);
        expect(screen.getByLabelText('Description (optional)')).toHaveValue('Takes card payments');
        expect(screen.getByLabelText('Version')).toHaveValue('1.3.0-SNAPSHOT');
        expect(screen.getByTestId('proposal-replaces')).toHaveTextContent('already has version 1.3.0-SNAPSHOT');

        fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1.4.0-SNAPSHOT' } });
        expect(screen.queryByTestId('proposal-replaces')).not.toBeInTheDocument();
        await screen.findByText('The document matches the CALM schema.');
        fireEvent.click(screen.getByRole('button', { name: 'Save to finos' }));

        await screen.findByTestId('proposal-saved');
        expect(saves[0]).toMatchObject({ name: id, title: 'Payments platform', description: 'Takes card payments' });
    });

    it('finds an architecture that has only a numeric id, also an archived one, and saves a version to it', async () => {
        vi.mocked(CalmService.prototype.fetchArchitectureSummaries).mockResolvedValue([
            { id: '11', customId: '1', name: 'Named one', description: '' },
            { id: '1', name: 'Demo', description: 'The demo architecture', archived: true },
        ] as never);
        vi.mocked(ArchiveService.prototype.fetchAllVersions).mockResolvedValue(['1.0.0', '1.1.0-SNAPSHOT']);
        vi.spyOn(CalmService.prototype, 'fetchArchitecture').mockResolvedValue({
            id: '1', version: '1.0.0', name: 'demo', calmType: 'Architectures', data: { nodes: [], relationships: [] },
        } as never);
        open({ ...VERSION, label: 'Add the services', target: { namespace: 'demo', id: '1', baseVersion: '1.0.0' } }, ['demo']);

        await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Demo'));
        expect(screen.getByLabelText('Description (optional)')).toHaveValue('The demo architecture');
        expect(CalmService.prototype.fetchArchitectureSummaries).toHaveBeenCalledWith('demo', undefined, undefined, true);
        expect(ArchiveService.prototype.fetchAllVersions).toHaveBeenCalledWith('demo', 'architectures', '1');
        // The diagram asks for the base version only after the schema check.
        await waitFor(() => expect(CalmService.prototype.fetchArchitecture).toHaveBeenCalledWith('demo', '1', '1.0.0'));
        fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1-1-0-SNAPSHOT' } });
        expect(screen.getByTestId('proposal-replaces')).toHaveTextContent('demo / 1 already has version 1-1-0-SNAPSHOT');
        await screen.findByText('The document matches the CALM schema.');
        fireEvent.click(screen.getByRole('button', { name: 'Save to demo' }));

        await screen.findByTestId('proposal-saved');
        expect(saves[0]).toMatchObject({ namespace: 'demo', name: '1', version: '1-1-0-SNAPSHOT', title: 'Demo' });
    });

    it('does not save a version to an architecture that it cannot find or read, or over a release', async () => {
        vi.mocked(CalmService.prototype.fetchArchitectureSummaries).mockResolvedValue([{ id: '1', name: 'Demo', description: '' }] as never);
        vi.mocked(ArchiveService.prototype.fetchAllVersions).mockResolvedValue(['1.0.0', '1.1.0']);
        vi.spyOn(CalmService.prototype, 'fetchArchitecture').mockResolvedValue({
            id: '1', version: '1.0.0', name: 'demo', calmType: 'Architectures', data: { nodes: [], relationships: [] },
        } as never);
        const view = open({ ...VERSION, target: { namespace: 'demo', id: '1', baseVersion: '1.0.0' } }, ['demo']);
        await screen.findByText('The document matches the CALM schema.');
        fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1.1.0' } });

        expect(await screen.findByTestId('proposal-problems')).toHaveTextContent('already has release 1.1.0');
        expect(screen.getByRole('button', { name: 'Save to demo' })).toHaveAttribute('aria-disabled', 'true');
        view.unmount();

        vi.mocked(CalmService.prototype.fetchArchitectureSummaries).mockResolvedValue([]);
        const missing = open({ ...VERSION, target: { namespace: 'demo', id: '7', baseVersion: '1.0.0' } }, ['demo']);
        expect(await screen.findByTestId('proposal-problems')).toHaveTextContent('demo has no architecture 7');
        missing.unmount();

        vi.mocked(CalmService.prototype.fetchArchitectureSummaries).mockRejectedValue(new Error('down'));
        open({ ...VERSION, target: { namespace: 'demo', id: '1', baseVersion: '1.0.0' } }, ['demo']);
        expect(await screen.findByTestId('proposal-problems')).toHaveTextContent('could not read demo / 1');
        fireEvent.click(screen.getByRole('button', { name: 'Save to demo' }));
        expect(saves).toHaveLength(0);
    });

    it('does not submit the extension form that showed the proposal', async () => {
        const outer = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
        open(NEW, undefined, undefined, (button) => <form onSubmit={outer}>{button}</form>);

        await saveWhenReady();

        expect(await screen.findByTestId('proposal-saved')).toBeInTheDocument();
        expect(outer).not.toHaveBeenCalled();
    });

    it('keeps a save in flight and its outcome when the review closes and opens again', async () => {
        let finish: (outcome: { kind: 'saved' }) => void = () => undefined;
        vi.mocked(ExtensionService.prototype.saveProposal).mockImplementation(
            (_id, request) => new Promise((resolve) => (saves.push(request), (finish = resolve)))
        );
        open(NEW);
        await saveWhenReady();

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        fireEvent.click(screen.getByRole('button', { name: 'Review: Payments platform' }));
        await screen.findByText('The document matches the CALM schema.');
        const again = screen.getByRole('button', { name: 'Saving…' });
        expect(again).toHaveAttribute('aria-disabled', 'true');
        fireEvent.click(again);
        expect(saves).toHaveLength(1);

        await act(async () => finish({ kind: 'saved' }));
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        fireEvent.click(screen.getByRole('button', { name: 'Review: Payments platform' }));
        expect(await screen.findByTestId('proposal-saved')).toHaveTextContent('Saved as users.alice / payments-platform');
    });

    it('saves the proposal that the user opened, also when a new reply replaces it', async () => {
        const view = open(NEW);
        await screen.findByText('The document matches the CALM schema.');
        const replaced = { ...NEW, document: { ...document, nodes: [{ 'unique-id': 'other' }] } };
        view.rerender(tree(replaced, access(['users.alice'])));

        await saveWhenReady();

        await screen.findByTestId('proposal-saved');
        expect(saves[0].document).toEqual(document);
    });

    it('shows the schema errors of a document that the diagram cannot draw', async () => {
        vi.mocked(ExtensionService.prototype.checkProposal).mockResolvedValue({
            valid: false,
            errors: [{ location: '/nodes', error: 'must be an array' }],
            moreErrors: 0,
        });
        vi.spyOn(CalmService.prototype, 'fetchResourceByCustomId').mockResolvedValue({
            id: 'payments', version: '1.2.0', name: 'finos', calmType: 'Architectures', data: { nodes: [], relationships: [] },
        } as never);
        open({ ...VERSION, document: { ...document, nodes: 'not-an-array' } }, ['finos']);

        expect(await screen.findByText('must be an array')).toBeInTheDocument();
        expect(screen.queryByTestId('proposal-compare')).not.toBeInTheDocument();
        expect(screen.queryByTestId('proposal-diagram')).not.toBeInTheDocument();
    });
});
