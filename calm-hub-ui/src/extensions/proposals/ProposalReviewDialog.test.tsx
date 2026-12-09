import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserAccessContext } from '../../admin/context/UserAccessContext.js';
import type { CurrentUserAccessState } from '../../admin/hooks/useCurrentUserAccess.js';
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
});
afterEach(() => vi.restoreAllMocks());

function open(proposal: ExtensionProposal, writable = ['users.alice'], state = access(writable)) {
    render(
        <MemoryRouter>
            <UserAccessContext.Provider value={state}>
                <ExtensionsProvider>
                    <ProposalReviewButton extension={extension} proposal={proposal} />
                </ExtensionsProvider>
            </UserAccessContext.Provider>
        </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Review: Payments platform' }));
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

    it('says when Hub may have saved it and does not offer to save again', async () => {
        vi.mocked(ExtensionService.prototype.saveProposal).mockResolvedValue({ kind: 'unknown' });
        open(NEW);
        await screen.findByText('The document matches the CALM schema.');
        await waitFor(() => expect(screen.getByLabelText('Namespace')).toHaveValue('users.alice'));

        fireEvent.click(screen.getByRole('button', { name: 'Save to users.alice' }));

        expect(await screen.findByText(/may have been saved/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save to users.alice' })).toHaveAttribute('aria-disabled', 'true');
    });
});
