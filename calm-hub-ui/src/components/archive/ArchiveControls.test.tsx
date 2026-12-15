import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UserAccessContext } from '../../admin/context/UserAccessContext.js';
import type { CurrentUserAccessState } from '../../admin/hooks/useCurrentUserAccess.js';
import type { ItemMetadata } from '../../model/archive.js';
import type { UiConfig } from '../../model/ui-config.js';
import type { ArchiveService } from '../../service/archive-service.js';
import { UiConfigContext } from '../ui-config/UiConfigContext.js';
import { ArchiveControls } from './ArchiveControls.js';

const ACTIVE: ItemMetadata = { status: 'ACTIVE', user: {}, calm: {} };
const ARCHIVED: ItemMetadata = {
    status: 'ARCHIVED',
    user: {},
    calm: { archivedDateTime: '2026-12-02T10:00:00.000Z', archivedBy: 'alice', archivedVia: 'version' },
};
const VIA_DOCUMENT: ItemMetadata = {
    status: 'ACTIVE',
    user: {},
    calm: { archivedDateTime: '2026-12-02T09:00:00.000Z', archivedBy: 'bob', archivedVia: 'document' },
};
const DOCUMENT_ARCHIVED: ItemMetadata = {
    status: 'ARCHIVED',
    user: {},
    calm: { archivedDateTime: '2026-12-02T09:00:00.000Z', archivedBy: 'bob' },
};

const CAN_ARCHIVE: UiConfig = { capabilities: { writable: true, archive: true } };
const access = (canWrite: boolean): CurrentUserAccessState => ({
    grants: [], loading: false, error: null, isGlobalAdmin: false,
    canAdminNamespace: () => false, canWriteNamespace: () => canWrite, canWriteDomain: () => false,
});

function serviceWith(document: ItemMetadata, version: ItemMetadata) {
    const state = { document, version };
    const service = {
        fetchMetadata: vi.fn((target: { version?: string }) =>
            Promise.resolve(target.version === undefined ? state.document : state.version)),
        archive: vi.fn((target: { version?: string }) => {
            if (target.version === undefined) state.document = DOCUMENT_ARCHIVED;
            else state.version = ARCHIVED;
            return Promise.resolve(ACTIVE);
        }),
        unarchive: vi.fn((target: { version?: string }) => {
            if (target.version === undefined) state.document = ACTIVE;
            else state.version = ACTIVE;
            return Promise.resolve(ACTIVE);
        }),
    };
    return service;
}

function renderControls(service: ReturnType<typeof serviceWith>, config: UiConfig = CAN_ARCHIVE, canWrite = true) {
    return render(
        <UiConfigContext.Provider value={config}>
            <UserAccessContext.Provider value={access(canWrite)}>
                <ArchiveControls namespace="finos" typeSegment="architectures" id="42" version="1.0.0"
                    service={service as unknown as ArchiveService} />
            </UserAccessContext.Provider>
        </UiConfigContext.Provider>
    );
}

async function openMenu() {
    fireEvent.click(await screen.findByRole('button', { name: 'Archive options' }));
}

describe('ArchiveControls', () => {
    it('shows nothing for an active item that the reader cannot change', async () => {
        const service = serviceWith(ACTIVE, ACTIVE);
        const { container } = renderControls(service, {}, false);

        await waitFor(() => expect(service.fetchMetadata).toHaveBeenCalledTimes(2));

        expect(container).toBeEmptyDOMElement();
    });

    it('shows a namespace writer only a small menu button, and the actions only when it is opened', async () => {
        renderControls(serviceWith(ACTIVE, ACTIVE));

        const menu = await screen.findByRole('button', { name: 'Archive options' });
        expect(menu).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('button', { name: 'Archive document' })).not.toBeInTheDocument();
        expect(screen.queryByTestId('archive-status')).not.toBeInTheDocument();

        fireEvent.click(menu);

        expect(menu).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('button', { name: 'Archive document' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Archive version' })).toBeInTheDocument();
    });

    it('closes the menu on Escape, on a click outside it and on the button again', async () => {
        renderControls(serviceWith(ACTIVE, ACTIVE));
        await openMenu();

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('button', { name: 'Archive document' })).not.toBeInTheDocument();

        await openMenu();
        fireEvent.mouseDown(document.body);
        expect(screen.queryByRole('button', { name: 'Archive document' })).not.toBeInTheDocument();

        await openMenu();
        fireEvent.click(screen.getByRole('button', { name: 'Archive options' }));
        expect(screen.queryByRole('button', { name: 'Archive document' })).not.toBeInTheDocument();
    });

    it.each([
        ['a user who cannot write the namespace', CAN_ARCHIVE, false],
        ['a hub that cannot archive', { capabilities: { writable: true, archive: false } }, true],
        ['a config that did not load', {}, true],
    ])('shows the archive state but no menu for %s', async (_name, config, canWrite) => {
        renderControls(serviceWith(DOCUMENT_ARCHIVED, ACTIVE), config as UiConfig, canWrite);

        expect(await screen.findByTestId('archive-status')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Archive options' })).not.toBeInTheDocument();
    });

    it('shows the archive state to every reader, with who archived and when', async () => {
        renderControls(serviceWith(DOCUMENT_ARCHIVED, VIA_DOCUMENT), {}, false);

        const status = await screen.findByTestId('archive-status');

        expect(status).toHaveTextContent('Document archived');
        expect(status).toHaveTextContent('by bob');
        expect(status).toHaveTextContent('Archived with its document');
        expect(screen.getByTitle('2026-12-02T09:00:00.000Z')).toBeInTheDocument();
    });

    it('asks before it archives, archives the document when confirmed, and closes the menu', async () => {
        const service = serviceWith(ACTIVE, ACTIVE);
        renderControls(service);
        await openMenu();

        fireEvent.click(screen.getByRole('button', { name: 'Archive document' }));

        expect(service.archive).not.toHaveBeenCalled();
        expect(screen.getByRole('group', { name: 'Confirm archive document' })).toHaveTextContent('stays readable by its id');

        fireEvent.click(screen.getByRole('button', { name: 'Archive' }));

        await waitFor(() => expect(service.archive).toHaveBeenCalledWith({ namespace: 'finos', typeSegment: 'architectures', id: '42' }));
        expect(await screen.findByTestId('archive-status')).toHaveTextContent('Document archived');
        expect(screen.queryByRole('group', { name: /^Confirm archive/ })).not.toBeInTheDocument();
        await openMenu();
        expect(screen.getByRole('button', { name: 'Unarchive document' })).toBeInTheDocument();
    });

    it('does not archive when the confirmation is cancelled', async () => {
        const service = serviceWith(ACTIVE, ACTIVE);
        renderControls(service);
        await openMenu();

        fireEvent.click(screen.getByRole('button', { name: 'Archive version' }));
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(service.archive).not.toHaveBeenCalled();
        expect(screen.queryByRole('group', { name: /^Confirm archive/ })).not.toBeInTheDocument();
    });

    it('unarchives a version without asking', async () => {
        const service = serviceWith(ACTIVE, ARCHIVED);
        renderControls(service);
        await openMenu();

        fireEvent.click(screen.getByRole('button', { name: 'Unarchive version' }));

        await waitFor(() => expect(service.unarchive).toHaveBeenCalledWith(
            { namespace: 'finos', typeSegment: 'architectures', id: '42', version: '1.0.0' }));
        expect(screen.queryByRole('group', { name: /^Confirm archive/ })).not.toBeInTheDocument();
    });

    it('gives a version that is archived only through its document no action of its own', async () => {
        renderControls(serviceWith(DOCUMENT_ARCHIVED, VIA_DOCUMENT));
        await openMenu();

        expect(screen.getByRole('button', { name: 'Unarchive document' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /version/ })).not.toBeInTheDocument();
    });

    it('says that a version stays archived until its document is unarchived, when both are archived', async () => {
        renderControls(serviceWith(DOCUMENT_ARCHIVED, ARCHIVED));
        await openMenu();

        expect(screen.getByRole('button', { name: 'Unarchive version' })).toBeInTheDocument();
        expect(screen.getByText(/stays archived until its document is unarchived/)).toBeInTheDocument();
    });

    it('keeps the menu open with an error when the change fails', async () => {
        const service = serviceWith(ACTIVE, ACTIVE);
        service.archive.mockRejectedValueOnce(new Error('403'));
        renderControls(service);
        await openMenu();

        fireEvent.click(screen.getByRole('button', { name: 'Archive document' }));
        fireEvent.click(screen.getByRole('button', { name: 'Archive' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('The document could not be archived');
        expect(screen.getByRole('button', { name: 'Archive document' })).toBeEnabled();
    });

    it('shows nothing when the archive state cannot be read', async () => {
        const service = serviceWith(ACTIVE, ACTIVE);
        service.fetchMetadata.mockRejectedValue(new Error('500'));
        const { container } = renderControls(service);

        await waitFor(() => expect(service.fetchMetadata).toHaveBeenCalled());

        expect(container).toBeEmptyDOMElement();
    });

    it('names the panel that the button controls, as a group of buttons and not as a menu', async () => {
        renderControls(serviceWith(ACTIVE, ACTIVE));
        await openMenu();

        const button = screen.getByRole('button', { name: 'Archive options' });
        const panel = screen.getByRole('group', { name: 'Archive options' });
        expect(button).toHaveAttribute('aria-controls', panel.id);
        expect(button).not.toHaveAttribute('aria-haspopup');
    });

    it('moves focus to the first action when the panel opens, and back to the button on Escape', async () => {
        renderControls(serviceWith(ACTIVE, ACTIVE));
        await openMenu();

        await waitFor(() => expect(screen.getByRole('button', { name: 'Archive document' })).toHaveFocus());

        fireEvent.keyDown(document, { key: 'Escape' });

        expect(screen.getByRole('button', { name: 'Archive options' })).toHaveFocus();
    });

    it('moves focus to the confirmation, and back to the action that opened it on Cancel', async () => {
        renderControls(serviceWith(ACTIVE, ACTIVE));
        await openMenu();

        fireEvent.click(screen.getByRole('button', { name: 'Archive version' }));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Archive' })).toHaveFocus());

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.getByRole('button', { name: 'Archive version' })).toHaveFocus();
    });

    it('gives focus back to the button when a change succeeds and the panel closes', async () => {
        renderControls(serviceWith(ACTIVE, ARCHIVED));
        await openMenu();

        fireEvent.click(screen.getByRole('button', { name: 'Unarchive version' }));

        await waitFor(() => expect(screen.getByRole('button', { name: 'Archive options' })).toHaveFocus());
        expect(screen.queryByRole('group', { name: 'Archive options' })).not.toBeInTheDocument();
    });
});

