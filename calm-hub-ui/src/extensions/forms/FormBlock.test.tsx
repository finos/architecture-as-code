import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExtensionContext, ExtensionForm, ExtensionSummary } from '../../model/extensions.js';
import { CalmService } from '../../service/calm-service.js';
import { ExtensionService, FormOutcome, FormSubmission } from '../../service/extension-service.js';
import { ExtensionsProvider } from '../ExtensionsContext.js';
import { ExtensionSlot } from '../ExtensionSlot.js';
import { useExtensionRefresh, useExtensionRevision } from '../extensionRefresh.js';
import { FormPoint } from './FormBlock.js';
import { FormDrafts, FormDraftsContext } from './formDrafts.js';
import { FormFile } from './formRules.js';

const REVIEW: ExtensionForm = {
    id: 'request-review',
    title: 'Request a review',
    route: 'request-review',
    target: 'element',
    submitLabel: 'Request review',
    fields: [
        {
            id: 'reviewType',
            type: 'choice',
            label: 'Review type',
            required: true,
            options: [
                { value: 'security', label: 'Security' },
                { value: 'design', label: 'Design' },
            ],
        },
        { id: 'note', type: 'multiline', label: 'Note', required: true, help: 'What to check.' },
        { id: 'urgent', type: 'checkbox', label: 'Urgent' },
    ],
};

const extension: ExtensionSummary = {
    id: 'release-tracker',
    name: 'Release Tracker',
    hubApi: 0,
    routes: [
        { id: 'panel', method: 'GET', path: '/panel', scope: 'read', readOnly: true },
        { id: 'request-review', method: 'POST', path: '/reviews/{namespace}', scope: 'write', readOnly: false },
    ],
    contributes: { form: [REVIEW] },
};
const panel = { id: 'review', title: 'Review', route: 'panel' };
const API = { namespace: 'finos', resourceType: 'architectures', resourceId: '1', version: '1.0.0', selectedElement: 'api' };
const DB = { ...API, selectedElement: 'db' };

let replies: ((outcome: FormOutcome) => void)[];
let submissions: FormSubmission[];

beforeEach(() => {
    replies = [];
    submissions = [];
    vi.spyOn(ExtensionService.prototype, 'fetchExtensions').mockResolvedValue([]);
    vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, blocks: [{ type: 'form', form: 'request-review' }] });
    vi.spyOn(ExtensionService.prototype, 'submitForm').mockImplementation((_id, _form, body) => {
        submissions.push(body);
        return new Promise((resolve) => replies.push(resolve));
    });
});
afterEach(() => vi.restoreAllMocks());

function Revision() {
    return <output data-testid="revision">{useExtensionRevision('release-tracker')}</output>;
}

/** Loads the slots again, as a confirmed write of another form does. */
function Reload() {
    const refresh = useExtensionRefresh();
    return (
        <button type="button" onClick={() => refresh.refresh('release-tracker')}>
            Reload
        </button>
    );
}

interface SlotProps {
    context?: ExtensionContext;
    point?: FormPoint;
    ext?: ExtensionSummary;
    shown?: boolean;
}

function Slot({ context = API, point = 'detail-panel', ext = extension, shown = true }: SlotProps) {
    return (
        <ExtensionsProvider>
            {shown && <ExtensionSlot extension={ext} contribution={panel} context={context} point={point} headingLevel={3} />}
            <Revision />
            <Reload />
        </ExtensionsProvider>
    );
}

/**
 * Renders, then lets the mocked slot reply land inside act, so React mounts the form and its draft subscription starts
 * before the test acts on it. A findBy alone can return before that effect runs: a click then renders late.
 */
async function show(ui: ReactElement) {
    const view = render(ui);
    await act(async () => {});
    return {
        ...view,
        rerender: async (next: ReactElement) => {
            view.rerender(next);
            await act(async () => {});
        },
    };
}

const reply = async (outcome: FormOutcome) => {
    await act(async () => replies.shift()!(outcome));
};
const submitButton = () => screen.getByRole('button', { name: /Request review|Send again|Sending/ });

async function fill() {
    fireEvent.change(await screen.findByLabelText(/Review type/), { target: { value: 'design' } });
    fireEvent.change(screen.getByLabelText(/Note/), { target: { value: 'Check the ledger' } });
}

async function sendConfirmed() {
    fireEvent.click(submitButton());
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
}

const targetGroup = () => screen.getByRole('group', { name: 'Target' });

/** Waits until the target picker has loaded the options of a select, then chooses one. */
async function choose(label: string, value: string) {
    await waitFor(() => expect(within(targetGroup()).getByLabelText(label)).toBeEnabled());
    fireEvent.change(within(targetGroup()).getByLabelText(label), { target: { value } });
}

const nodeLabels = () => [...within(targetGroup()).getByLabelText<HTMLSelectElement>('Node').options].map((option) => option.textContent);

describe('FormBlock', () => {
    it('labels each field and shows a message on each field that fails, without sending', async () => {
        await show(<Slot />);
        expect(await screen.findByRole('heading', { level: 4, name: 'Request a review' })).toBeInTheDocument();
        expect(screen.getByLabelText(/Note/)).toHaveAccessibleDescription('What to check.');
        expect(screen.getByLabelText(/Urgent/)).not.toBeChecked();

        fireEvent.click(submitButton());

        expect(screen.getByLabelText(/Review type/)).toHaveAccessibleDescription('Choose an option.');
        expect(screen.getByLabelText(/Note/)).toHaveAccessibleDescription('What to check. Enter a value.');
        expect(screen.getByLabelText(/Review type/)).toHaveFocus();
        expect(screen.getByRole('alert')).toHaveTextContent('Check the 2 parts marked below.');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(ExtensionService.prototype.submitForm).not.toHaveBeenCalled();
    });

    it('confirms the write with its target, sends once while it is pending, and refreshes the extension after success', async () => {
        await show(<Slot />);
        await fill();
        fireEvent.click(submitButton());
        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveTextContent('Send Request a review to Release Tracker?');
        expect(dialog).toHaveTextContent('architectures/1');
        expect(dialog).toHaveTextContent('api');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));

        expect(submitButton()).toHaveTextContent('Sending…');
        expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByLabelText(/Note/)).toBeDisabled();
        expect(screen.getByText('Request a review: sending…')).toHaveAttribute('role', 'status');
        fireEvent.click(submitButton());
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(submissions).toHaveLength(1);
        expect(submissions[0].input).toEqual({ reviewType: 'design', note: 'Check the ledger', urgent: false });
        expect(submissions[0].context).toEqual({ ...API, resource: 'architectures/1' });
        expect(screen.getByTestId('revision')).toHaveTextContent('0');

        await reply({ kind: 'success', message: 'Review 12 opened.' });

        expect(screen.getByTestId('form-success')).toHaveTextContent(
            'Sent to Release Tracker for finos architectures/1 1.0.0, node api. Review 12 opened.'
        );
        expect(screen.getByTestId('revision')).toHaveTextContent('1');
        expect(screen.getByLabelText(/Note/)).toHaveValue('');
        expect(submitButton()).toHaveFocus();
    });

    it('checks and sends the input that the draft holds when the form has not shown the edit', async () => {
        // As between the first render of a form and its effects: the form does not listen to its draft yet.
        const drafts = new FormDrafts();
        vi.spyOn(drafts, 'subscribe').mockReturnValue(() => {});
        await show(
            <ExtensionsProvider>
                <FormDraftsContext.Provider value={drafts}>
                    <ExtensionSlot extension={extension} contribution={panel} context={API} point="detail-panel" headingLevel={3} />
                </FormDraftsContext.Provider>
            </ExtensionsProvider>
        );
        await fill();
        expect(screen.getByLabelText(/Note/)).toHaveValue('');

        await sendConfirmed();

        expect(submissions).toHaveLength(1);
        expect(submissions[0].input).toEqual({ reviewType: 'design', note: 'Check the ledger', urgent: false });
    });

    it('keeps the input after a refusal and does not refresh', async () => {
        await show(<Slot />);
        await fill();
        await sendConfirmed();
        await reply({ kind: 'failed', sent: true, message: 'A review is already open.', fields: { note: 'Name the release.' } });

        expect(screen.getByRole('alert')).toHaveTextContent(
            'Not saved. A review is already open. Check the fields marked above. Your input is kept.'
        );
        expect(screen.getByLabelText(/Note/)).toHaveValue('Check the ledger');
        expect(screen.getByLabelText(/Note/)).toHaveAccessibleDescription('What to check. Name the release.');
        expect(screen.getByTestId('revision')).toHaveTextContent('0');
        expect(submitButton()).toHaveTextContent('Request review');
    });

    it('after an unknown outcome, sends the same input again with the same id, and holds changed input until it is settled', async () => {
        await show(<Slot />);
        await fill();
        await sendConfirmed();
        await reply({ kind: 'unknown' });

        expect(screen.getByRole('alert')).toHaveTextContent('may have been saved');
        expect(screen.getByTestId('revision')).toHaveTextContent('0');
        expect(submitButton()).toHaveTextContent('Send again');
        await sendConfirmed();
        await reply({ kind: 'unknown' });
        expect(submissions[1].submission).toBe(submissions[0].submission);

        // Changed input waits: the button explains why, and a click opens no dialog.
        const note = screen.getByLabelText(/Note/);
        fireEvent.change(note, { target: { value: 'Check the ledger and the queue' } });
        const warning = screen.getByRole('alert');
        expect(warning).toHaveTextContent(
            'CALM Hub cannot confirm whether Release Tracker saved your earlier submission for finos architectures/1 1.0.0, node api.'
        );
        expect(warning).toHaveTextContent('so the form does not send until the earlier submission is settled');
        expect(submitButton()).toHaveTextContent('Request review');
        expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
        expect(submitButton()).toHaveAccessibleDescription(/^CALM Hub cannot confirm .* Or check Release Tracker, then forget it\.$/);
        fireEvent.click(submitButton());
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        // Back to the earlier input, with no send between: a repeat with the same id.
        fireEvent.change(note, { target: { value: 'Check the ledger' } });
        expect(submitButton()).toHaveTextContent('Send again');
        await sendConfirmed();
        expect(submissions.map((body) => body.submission)).toEqual(Array(3).fill(submissions[0].submission));
        await reply({ kind: 'success' });
        expect(screen.getByTestId('revision')).toHaveTextContent('1');
    });

    it('sends changed input with a new id only after the user forgets the earlier submission', async () => {
        await show(<Slot />);
        await fill();
        await sendConfirmed();
        await reply({ kind: 'unknown' });
        fireEvent.change(screen.getByLabelText(/Note/), { target: { value: 'Check the queue' } });

        fireEvent.click(screen.getByRole('button', { name: 'Forget the earlier submission' }));
        const ask = screen.getByRole('group', { name: 'Forget the earlier submission?' });
        expect(ask).toHaveTextContent('Check Release Tracker first. If it saved the submission, a new send can save it a second time.');
        expect(within(ask).getByRole('button', { name: 'Keep it' })).toHaveFocus();
        fireEvent.click(within(ask).getByRole('button', { name: 'Keep it' }));
        expect(submitButton()).toHaveAttribute('aria-disabled', 'true');

        fireEvent.click(screen.getByRole('button', { name: 'Forget the earlier submission' }));
        fireEvent.click(screen.getByRole('button', { name: 'Forget' }));
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.getByLabelText(/Note/)).toHaveValue('Check the queue');
        expect(submitButton()).toHaveAttribute('aria-disabled', 'false');
        expect(submitButton()).toHaveFocus();
        await sendConfirmed();
        expect(submissions).toHaveLength(2);
        expect(submissions[1].submission).not.toBe(submissions[0].submission);
    });

    it('holds a new target after an unknown outcome as it holds changed input', async () => {
        const { rerender } = await show(<Slot />);
        await fill();
        await sendConfirmed();
        await reply({ kind: 'unknown' });
        await rerender(<Slot context={DB} />);
        fireEvent.click(within(await screen.findByTestId('retarget-notice')).getByRole('button', { name: 'Send to node db instead' }));

        expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
        fireEvent.click(submitButton());
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(submissions).toHaveLength(1);
    });

    it('keeps the warning and Send again when Hub refuses the repeat before it sends it', async () => {
        await show(<Slot />);
        await fill();
        await sendConfirmed();
        await reply({ kind: 'unknown' });
        await sendConfirmed();
        await reply({ kind: 'failed', sent: false, message: 'The extension is busy.' });

        const warning = screen.getByRole('alert');
        expect(warning).toHaveTextContent('may have been saved');
        expect(warning).toHaveTextContent('CALM Hub did not send the last try: The extension is busy.');
        expect(warning).not.toHaveTextContent('Not saved');
        expect(submitButton()).toHaveTextContent('Send again');
        await sendConfirmed();
        await reply({ kind: 'success' });
        expect(submissions.map((body) => body.submission)).toEqual(Array(3).fill(submissions[0].submission));
    });

    it('keeps the warning and Clear after an unknown outcome of input that the user did not edit', async () => {
        const defaults: ExtensionForm = {
            ...REVIEW,
            fields: [
                { ...REVIEW.fields[0], default: 'security' },
                { ...REVIEW.fields[1], default: 'Routine check' },
            ],
        };
        await show(<Slot ext={{ ...extension, contributes: { form: [defaults] } }} />);
        await screen.findByLabelText(/Note/);
        await sendConfirmed();
        await reply({ kind: 'unknown' });
        expect(submissions[0].input).toEqual({ reviewType: 'security', note: 'Routine check' });

        const unload = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(unload);
        expect(unload.defaultPrevented).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
        expect(screen.getByRole('group', { name: 'Discard your input?' })).toHaveTextContent(
            'Release Tracker may have saved your earlier submission. Discarding does not undo it.'
        );
        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        const after = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(after);
        expect(after.defaultPrevented).toBe(false);
    });

    it('sends a screen form to the target that the page context fills, and keeps it after an edit', async () => {
        vi.spyOn(CalmService.prototype, 'fetchNamespaces').mockResolvedValue(['finos']);
        vi.spyOn(CalmService.prototype, 'fetchArchitectureSummaries').mockResolvedValue([{ id: '1', name: 'Payments' } as never]);
        vi.spyOn(CalmService.prototype, 'fetchArchitectureVersions').mockResolvedValue(['1.0.0']);
        vi.spyOn(CalmService.prototype, 'fetchArchitecture').mockResolvedValue({
            data: { nodes: [{ 'unique-id': 'api' }, { 'unique-id': 'db' }] },
        } as never);
        // The context of a typed screen link: the screen page remounts the slot when it changes.
        const screenContext = (selectedElement: string) => ({ ...API, resource: 'architectures/1', selectedElement });
        const Screen = ({ context }: { context: ExtensionContext }) => (
            <ExtensionsProvider>
                <ExtensionSlot key={JSON.stringify(context)} extension={extension} contribution={panel} context={context} point="screen" />
            </ExtensionsProvider>
        );
        const node = async () => within(await screen.findByRole('group', { name: 'Target' })).getByLabelText('Node');
        const { rerender, unmount } = await show(<Screen context={screenContext('api')} />);
        expect(await node()).toHaveValue('api');
        await fill();
        // The first edit pins the target, so a later screen link does not change it.
        await rerender(<Screen context={screenContext('db')} />);
        expect(await node()).toHaveValue('api');
        await sendConfirmed();
        expect(submissions[0].context).toEqual(screenContext('api'));
        await reply({ kind: 'success' });
        unmount();

        // An empty context is not a choice: an edit does not pin it, so a later screen link fills the picker.
        const next = await show(<Screen context={{}} />);
        await fill();
        await next.rerender(<Screen context={screenContext('db')} />);
        expect(await node()).toHaveValue('db');
        await sendConfirmed();
        expect(submissions[1].context).toEqual(screenContext('db'));
        await reply({ kind: 'success' });
        next.unmount();

        // Nor is a namespace alone, from a record screen link.
        const third = await show(<Screen context={{ namespace: 'finos' }} />);
        await fill();
        await third.rerender(<Screen context={screenContext('api')} />);
        expect(await node()).toHaveValue('api');
        await sendConfirmed();
        expect(submissions[2].context).toEqual(screenContext('api'));
    });

    it('keeps its target when the selection changes, and names both', async () => {
        const { rerender } = await show(<Slot />);
        await fill();
        await rerender(<Slot context={DB} />);

        const notice = await screen.findByTestId('retarget-notice');
        expect(notice).toHaveTextContent('The selection changed. This form still sends to finos architectures/1 1.0.0, node api.');
        expect(screen.getByLabelText(/Note/)).toHaveValue('Check the ledger');
        await sendConfirmed();
        expect(submissions[0].context.selectedElement).toBe('api');
        await reply({ kind: 'failed', sent: true });

        fireEvent.click(within(notice).getByRole('button', { name: 'Send to node db instead' }));
        expect(screen.queryByTestId('retarget-notice')).not.toBeInTheDocument();
        await sendConfirmed();
        expect(submissions[1].context.selectedElement).toBe('db');
    });

    it('keeps the input and a submission in flight while the slot is unmounted', async () => {
        const { rerender } = await show(<Slot />);
        await fill();
        await rerender(<Slot shown={false} />);
        await rerender(<Slot />);
        expect(await screen.findByLabelText(/Note/)).toHaveValue('Check the ledger');

        await sendConfirmed();
        await rerender(<Slot shown={false} />);
        await rerender(<Slot />);
        expect(await screen.findByRole('button', { name: 'Sending…' })).toHaveAttribute('aria-disabled', 'true');
        await reply({ kind: 'success' });
        expect(screen.getByTestId('revision')).toHaveTextContent('1');
        expect(submissions).toHaveLength(1);
    });

    it('keeps the input and its target when the user tries a reply that cannot show again', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { rerender } = await show(<Slot />);
        await fill();
        vi.mocked(ExtensionService.prototype.call).mockResolvedValueOnce({
            hubApi: 0,
            blocks: [{ type: 'table', columns: 'bad', rows: [] } as never],
        });
        await rerender(<Slot context={DB} />);
        expect(await screen.findByRole('alert')).toHaveTextContent('cannot show');

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByLabelText(/Note/)).toHaveValue('Check the ledger');
        expect(screen.getByTestId('retarget-notice')).toHaveTextContent('This form still sends to finos architectures/1 1.0.0, node api.');
        expect(ExtensionService.prototype.call).toHaveBeenCalledTimes(3);
        expect(submissions).toHaveLength(0);
        await sendConfirmed();
        expect(submissions[0].context.selectedElement).toBe('api');
    });

    it('sends a read-only form without a dialog, and does not refresh after it', async () => {
        const readOnly = { ...extension, routes: extension.routes.map((route) => ({ ...route, readOnly: true })) };
        await show(<Slot ext={readOnly} />);
        await fill();
        fireEvent.click(submitButton());
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(submissions).toHaveLength(1);
        await reply({ kind: 'success' });
        // A readOnly route changed nothing, so the extension does not reload.
        expect(screen.getByTestId('revision')).toHaveTextContent('0');
    });

    it('takes field ids such as constructor and toString, and shows a backend message only on its own field', async () => {
        const named: ExtensionForm = {
            ...REVIEW,
            fields: [
                { id: 'constructor', type: 'text', label: 'Builder', default: 'factory' },
                { id: 'toString', type: 'text', label: 'Label' },
                { id: 'valueOf', type: 'checkbox', label: 'Value' },
            ],
        };
        await show(<Slot ext={{ ...extension, contributes: { form: [named] } }} />);
        await screen.findByLabelText('Builder');
        expect(screen.getByLabelText('Builder')).not.toHaveAccessibleDescription();
        await sendConfirmed();
        expect(submissions[0].input).toEqual({ constructor: 'factory', valueOf: false });

        await reply({ kind: 'failed', sent: true, message: 'Check the form', fields: { toString: 'Name the label.' } });
        expect(screen.getByLabelText('Label')).toHaveAccessibleDescription('Name the label.');
        expect(screen.getByLabelText('Builder')).not.toHaveAccessibleDescription();
        expect(screen.getByLabelText('Value')).not.toHaveAccessibleDescription();
        expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Check the form Check the fields marked above.');
    });

    it('counts only the backend messages of its own fields', async () => {
        await show(<Slot />);
        await fill();
        await sendConfirmed();
        await reply({ kind: 'failed', sent: true, message: 'Refused', fields: { other: 'Not a field of this form.' } });
        expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Refused Your input is kept.');
    });

    it('says when this Hub does not have the form', async () => {
        await show(<Slot ext={{ ...extension, contributes: {} }} />);
        expect(await screen.findByRole('alert')).toHaveTextContent('This form is not available on this CALM Hub.');
    });

    it('asks before it discards input, and warns before the page unloads with unsent input', async () => {
        await show(<Slot />);
        await fill();
        const unload = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(unload);
        expect(unload.defaultPrevented).toBe(true);

        fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
        fireEvent.click(within(screen.getByRole('group', { name: 'Discard your input?' })).getByRole('button', { name: 'Keep editing' }));
        expect(screen.getByLabelText(/Note/)).toHaveValue('Check the ledger');
        fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
        expect(screen.getByLabelText(/Note/)).toHaveValue('');

        const after = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(after);
        expect(after.defaultPrevented).toBe(false);
    });

    it('lets a screen form choose its target', async () => {
        vi.spyOn(CalmService.prototype, 'fetchNamespaces').mockResolvedValue(['finos']);
        vi.spyOn(CalmService.prototype, 'fetchArchitectureSummaries').mockResolvedValue([{ id: '1', name: 'Payments' } as never]);
        vi.spyOn(CalmService.prototype, 'fetchArchitectureVersions').mockResolvedValue(['1.0.0']);
        await show(<Slot point="screen" context={{}} ext={{ ...extension, contributes: { form: [{ ...REVIEW, target: 'resource' }] } }} />);
        await fill();
        fireEvent.click(submitButton());
        expect(screen.getByText('Choose each part of the target.')).toBeInTheDocument();
        expect(screen.getByRole('alert')).toHaveTextContent('Check the part marked below.');
        expect(screen.getByLabelText('Namespace')).toHaveFocus();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        const target = screen.getByRole('group', { name: 'Target' });
        await waitFor(() => expect(within(target).getByLabelText('Namespace')).toBeEnabled());
        fireEvent.change(within(target).getByLabelText('Namespace'), { target: { value: 'finos' } });
        await waitFor(() => expect(within(target).getByLabelText('Architecture')).toBeEnabled());
        fireEvent.change(within(target).getByLabelText('Architecture'), { target: { value: '1' } });
        await waitFor(() => expect(within(target).getByLabelText('Version')).toBeEnabled());
        fireEvent.change(within(target).getByLabelText('Version'), { target: { value: '1.0.0' } });

        await sendConfirmed();
        expect(submissions[0].context).toEqual({
            namespace: 'finos',
            resource: 'architectures/1',
            resourceType: 'architectures',
            resourceId: '1',
            version: '1.0.0',
        });
        await reply({ kind: 'success' });
        // A target that the user chose stays for the next submission.
        expect(within(target).getByLabelText('Version')).toHaveValue('1.0.0');
    });

    it('lists the nodes of an architecture, not the nodes that it declares as a pattern does, and sends the node that the user chooses', async () => {
        const declares = (id: string) => ({ properties: { nodes: { prefixItems: [{ properties: { 'unique-id': { const: id } } }] } } });
        vi.spyOn(CalmService.prototype, 'fetchNamespaces').mockResolvedValue(['finos']);
        vi.spyOn(CalmService.prototype, 'fetchArchitectureSummaries').mockResolvedValue([{ id: '1', name: 'Payments' } as never]);
        vi.spyOn(CalmService.prototype, 'fetchArchitectureVersions').mockResolvedValue(['1.0.0']);
        vi.spyOn(CalmService.prototype, 'fetchArchitecture').mockResolvedValue({
            data: {
                nodes: [{ 'unique-id': 'web', name: 'Web app' }, { 'unique-id': 'ledger' }],
                ...declares('declared-at-root'),
                allOf: [declares('declared-in-allOf')],
            },
        } as never);
        // No node in the context: the user chooses one from the fetched options, not from a fallback option.
        await show(<Slot point="screen" context={{}} />);
        await fill();

        await choose('Namespace', 'finos');
        await choose('Architecture', '1');
        await choose('Version', '1.0.0');
        await choose('Node', 'ledger');
        expect(nodeLabels()).toEqual(['Choose', 'Web app (web)', 'ledger']);
        await sendConfirmed();
        expect(submissions[0].context).toEqual({
            namespace: 'finos',
            resource: 'architectures/1',
            resourceType: 'architectures',
            resourceId: '1',
            version: '1.0.0',
            selectedElement: 'ledger',
        });
    });

    it('lists the nodes of a pattern as the diagram finds them, and sends the node that the user chooses', async () => {
        const node = (id: string, name?: string) => ({
            properties: { 'unique-id': { const: id }, ...(name && { name: { const: name } }) },
        });
        const declares = (...nodes: object[]) => ({ properties: { nodes: { prefixItems: nodes } } });
        const patterns: Record<string, object> = {
            // Only allOf declares nodes: the first branch that declares them counts, as in the diagram.
            '7': {
                allOf: [
                    { properties: { relationships: { prefixItems: [] } } },
                    declares(node('gateway', 'API gateway'), node('ledger')),
                    declares(node('later')),
                ],
            },
            // The root and allOf declare nodes: the root counts.
            '8': { ...declares(node('root-node')), allOf: [declares(node('branch-node'))] },
        };
        vi.spyOn(CalmService.prototype, 'fetchNamespaces').mockResolvedValue(['finos']);
        vi.spyOn(CalmService.prototype, 'fetchArchitectureSummaries').mockResolvedValue([]);
        vi.spyOn(CalmService.prototype, 'fetchPatternSummaries').mockResolvedValue([
            { id: '7', name: 'Gateway' },
            { id: '8', name: 'Mixed' },
        ] as never);
        vi.spyOn(CalmService.prototype, 'fetchPatternVersions').mockResolvedValue(['1.0.0']);
        vi.spyOn(CalmService.prototype, 'fetchPattern').mockImplementation(async (_namespace, id) => ({ data: patterns[id] }) as never);
        await show(<Slot point="screen" context={{}} />);
        await fill();
        const target = targetGroup();

        await choose('Namespace', 'finos');
        fireEvent.change(within(target).getByLabelText('Type'), { target: { value: 'patterns' } });
        await choose('Pattern', '8');
        await choose('Version', '1.0.0');
        await waitFor(() => expect(within(target).getByLabelText('Node')).toBeEnabled());
        expect(nodeLabels()).toEqual(['Choose', 'root-node']);

        await choose('Pattern', '7');
        await choose('Version', '1.0.0');
        await choose('Node', 'ledger');
        expect(nodeLabels()).toEqual(['Choose', 'API gateway (gateway)', 'ledger']);
        await sendConfirmed();
        expect(submissions[0].context).toEqual({
            namespace: 'finos',
            resource: 'patterns/7',
            resourceType: 'patterns',
            resourceId: '7',
            version: '1.0.0',
            selectedElement: 'ledger',
        });
    });
});

describe('FormBlock with saved values, a fixed target, a next link, options from a route and no fields', () => {
    const OWNER: ExtensionForm = {
        id: 'set-owner',
        title: 'Set owner',
        route: 'set-owner',
        target: 'element',
        fields: [
            { id: 'team', type: 'choice', label: 'Owning team', required: true, optionsFrom: { route: 'find-teams', query: 'q' } },
            { id: 'note', type: 'text', label: 'Note' },
        ],
    };
    const CONFIRM: ExtensionForm = { id: 'confirm', title: 'Request approval', route: 'set-owner', target: 'resource', fields: [] };
    const owners: ExtensionSummary = {
        ...extension,
        routes: [
            ...extension.routes,
            { id: 'set-owner', method: 'PUT', path: '/owners/{namespace}', scope: 'write', readOnly: false },
            { id: 'find-teams', method: 'GET', path: '/teams/{namespace}', scope: 'read', readOnly: true },
        ],
        contributes: { form: [OWNER, CONFIRM] },
    };
    const SAVED = { type: 'form', form: 'set-owner', values: { team: { value: 'pay', label: 'Payments' }, note: 'Agreed in Q3' } };
    const teamQueries: string[] = [];

    function blocks(...entries: unknown[]) {
        vi.mocked(ExtensionService.prototype.call).mockImplementation(async (_id, route, context) => {
            if (route.id === 'find-teams') {
                teamQueries.push(String(context.q));
                return { options: [{ value: 'ledger', label: 'Ledger team', description: 'Owns the ledger' }, { value: 3 }] };
            }
            return { hubApi: 0, blocks: entries };
        });
    }

    beforeEach(() => {
        teamQueries.length = 0;
    });

    async function sendOwner() {
        fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
        await act(async () => {});
    }

    it('opens with the saved values, shows the label of a saved option, and sends the saved value', async () => {
        blocks(SAVED);
        await show(<Slot ext={owners} />);
        expect(await screen.findByLabelText(/Owning team/)).toHaveValue('Payments');
        expect(screen.getByLabelText(/Note/)).toHaveValue('Agreed in Q3');

        await sendOwner();

        expect(submissions[0].input).toEqual({ team: 'pay', note: 'Agreed in Q3' });
    });

    it('keeps the saved values of the pinned target when a reply for another node arrives', async () => {
        vi.mocked(ExtensionService.prototype.call).mockImplementation(async (_id, _route, context) => ({
            hubApi: 0,
            blocks: [
                {
                    type: 'form',
                    form: 'set-owner',
                    values: context.selectedElement === 'api' ? { team: { value: 'pay', label: 'Payments' } } : { team: { value: 'led', label: 'Ledger' } },
                },
            ],
        }));
        const view = await show(<Slot ext={owners} />);
        fireEvent.change(await screen.findByLabelText(/Note/), { target: { value: 'Agreed' } });

        await view.rerender(<Slot ext={owners} context={DB} />);
        await sendOwner();

        expect(submissions[0].context.selectedElement).toBe('api');
        expect(submissions[0].input).toEqual({ team: 'pay', note: 'Agreed' });
    });

    it('keeps the saved values of the target of a send with no edit when the selection changes', async () => {
        vi.mocked(ExtensionService.prototype.call).mockImplementation(async (_id, _route, context) => ({
            hubApi: 0,
            blocks: [
                {
                    type: 'form',
                    form: 'set-owner',
                    values:
                        context.selectedElement === 'api'
                            ? { team: { value: 'pay', label: 'Payments' } }
                            : { team: { value: 'led', label: 'Ledger' } },
                },
            ],
        }));
        const view = await show(<Slot ext={owners} />);
        expect(await screen.findByLabelText(/Owning team/)).toHaveValue('Payments');
        await sendOwner();
        await reply({ kind: 'failed', sent: true, message: 'Try later.' });

        await view.rerender(<Slot ext={owners} context={DB} />);
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Payments');
        expect(screen.getByTestId('form-target')).toHaveTextContent('node api');
        await sendOwner();

        expect(submissions[1].context.selectedElement).toBe('api');
        expect(submissions[1].input).toEqual({ team: 'pay' });
    });

    it('changes the fields that the user did not edit when the slot reloads for the same target, and keeps them after a change of selection', async () => {
        let team = { value: 'pay', label: 'Payments' };
        vi.mocked(ExtensionService.prototype.call).mockImplementation(async (_id, _route, context) => ({
            hubApi: 0,
            blocks: [
                {
                    type: 'form',
                    form: 'set-owner',
                    values: context.selectedElement === 'api' ? { team, note: 'Agreed in Q3' } : { team: { value: 'led', label: 'Ledger' } },
                },
            ],
        }));
        const view = await show(<Slot ext={owners} />);
        fireEvent.change(await screen.findByLabelText(/Note/), { target: { value: 'Agreed' } });

        // Another form saves a new team, and the slot loads again.
        team = { value: 'data-team', label: 'Data team' };
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reload' })));
        await waitFor(() => expect(screen.getByLabelText(/Owning team/)).toHaveValue('Data team'));
        expect(screen.getByLabelText(/Note/)).toHaveValue('Agreed');

        await view.rerender(<Slot ext={owners} context={DB} />);
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Data team');
        await sendOwner();

        expect(submissions[0].context.selectedElement).toBe('api');
        expect(submissions[0].input).toEqual({ team: 'data-team', note: 'Agreed' });
    });

    it('opens a target that the user picks with the field defaults, not the saved values of the context target', async () => {
        vi.spyOn(CalmService.prototype, 'fetchNamespaces').mockResolvedValue(['finos']);
        vi.spyOn(CalmService.prototype, 'fetchArchitectureSummaries').mockResolvedValue([
            { id: '1', name: 'Payments' },
            { id: '2', name: 'Ledger' },
        ] as never);
        vi.spyOn(CalmService.prototype, 'fetchArchitectureVersions').mockResolvedValue(['1.0.0']);
        const resourceOwner = { ...owners, contributes: { form: [{ ...OWNER, target: 'resource' as const }] } };
        blocks(SAVED);
        await show(<Slot ext={resourceOwner} point="screen" context={{ ...API, resource: 'architectures/1', selectedElement: undefined }} />);
        expect(await screen.findByLabelText(/Owning team/)).toHaveValue('Payments');

        await choose('Architecture', '2');
        await choose('Version', '1.0.0');
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('');
        expect(screen.getByLabelText(/Note/)).toHaveValue('');

        // The context target again: its saved values.
        await choose('Architecture', '1');
        await choose('Version', '1.0.0');
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Payments');
        expect(screen.getByLabelText(/Note/)).toHaveValue('Agreed in Q3');
    });

    it('shows the chosen value again when the user leaves the option box without a pick', async () => {
        blocks(SAVED);
        await show(<Slot ext={owners} />);
        const team = await screen.findByLabelText(/Owning team/);
        fireEvent.change(team, { target: { value: 'Pay' } });
        fireEvent.blur(team);

        expect(team).toHaveValue('Payments');
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
        await sendOwner();
        expect(submissions[0].input).toEqual({ team: 'pay', note: 'Agreed in Q3' });
    });

    it('shows the chosen value again on Escape before the options load', async () => {
        blocks(SAVED);
        await show(<Slot ext={owners} />);
        const team = await screen.findByLabelText(/Owning team/);
        fireEvent.change(team, { target: { value: 'Pay' } });
        fireEvent.keyDown(team, { key: 'Escape' });

        expect(team).toHaveValue('Payments');
        await sendOwner();
        expect(submissions[0].input).toEqual({ team: 'pay', note: 'Agreed in Q3' });
    });

    it('does not say that no option matches before the search for the typed text has run', async () => {
        blocks(SAVED);
        await show(<Slot ext={owners} />);
        fireEvent.change(await screen.findByLabelText(/Owning team/), { target: { value: 'led' } });

        expect(screen.queryByText('No options match.')).not.toBeInTheDocument();
        expect(await screen.findByRole('button', { name: /Ledger team/ })).toBeInTheDocument();
    });

    it('drops typed search text when the user discards the input', async () => {
        blocks(SAVED);
        await show(<Slot ext={owners} />);
        fireEvent.change(await screen.findByLabelText(/Note/), { target: { value: 'Changed' } });
        fireEvent.change(screen.getByLabelText(/Owning team/), { target: { value: 'different team' } });
        fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Payments');
        await sendOwner();
        expect(submissions[0].input).toEqual({ team: 'pay', note: 'Agreed in Q3' });
    });

    it('shows the error of a saved value that its field refuses when the form opens', async () => {
        blocks({ ...SAVED, values: { ...SAVED.values, note: 'Line one\nLine two' } });
        await show(<Slot ext={owners} />);
        expect(await screen.findByLabelText(/Note/)).toHaveAccessibleDescription('Enter one line of text.');

        fireEvent.change(screen.getByLabelText(/Note/), { target: { value: 'One line' } });
        expect(screen.getByLabelText(/Note/)).not.toHaveAccessibleDescription('Enter one line of text.');
    });

    it('loads options from the route with the typed text and the target, and sends the chosen value', async () => {
        blocks(SAVED);
        await show(<Slot ext={owners} />);
        fireEvent.change(await screen.findByLabelText(/Owning team/), { target: { value: 'led' } });

        fireEvent.click(await screen.findByRole('button', { name: /Ledger team/ }));

        expect(teamQueries).toEqual(['led']);
        expect(ExtensionService.prototype.call).toHaveBeenCalledWith(
            'release-tracker',
            expect.objectContaining({ id: 'find-teams' }),
            expect.objectContaining({ namespace: 'finos', q: 'led' }),
            expect.anything()
        );
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Ledger team');
        await sendOwner();
        expect(submissions[0].input).toEqual({ team: 'ledger', note: 'Agreed in Q3' });
    });

    it('shows a fixed target on a screen as text with no chooser, and no button without a target', async () => {
        blocks({ ...SAVED, fixedTarget: true });
        const view = await show(<Slot ext={owners} point="screen" />);
        expect(await screen.findByTestId('form-target')).toHaveTextContent('finos architectures/1 1.0.0');
        expect(screen.queryByRole('group', { name: 'Target' })).not.toBeInTheDocument();

        view.unmount();
        const empty = await show(<Slot ext={owners} point="screen" context={{}} />);
        expect(await screen.findByText('This form needs a target.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Submit/ })).not.toBeInTheDocument();

        empty.unmount();
        await show(<Slot ext={owners} point="screen" context={{ namespace: 'finos' }} />);
        expect(await screen.findByText('This form needs a target.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Submit/ })).not.toBeInTheDocument();
    });

    it('sends a form with no fields after a confirmation, and shows a valid next link but not one that is not valid', async () => {
        blocks({ type: 'form', form: 'confirm' });
        render(
            <MemoryRouter>
                <Slot ext={owners} />
            </MemoryRouter>
        );
        await act(async () => {});
        expect(screen.queryByRole('group')).not.toBeInTheDocument();

        fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
        expect(submissions[0].input).toEqual({});
        await reply({ kind: 'success', next: { label: 'Open the review', href: 'https://example.org/r/42' } });
        expect(within(screen.getByTestId('form-success')).getByRole('link', { name: /Open the review/ })).toHaveAttribute(
            'href',
            'https://example.org/r/42'
        );

        fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
        await reply({ kind: 'success', next: { label: 'Bad', href: 'javascript:alert(1)' } });
        expect(within(screen.getByTestId('form-success')).queryByRole('link')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
        await reply({ kind: 'success', proposal: { label: 'Imported design', resourceType: 'architectures', document: {} } });
        expect(within(screen.getByTestId('form-success')).getByRole('button', { name: 'Review: Imported design' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
        await reply({ kind: 'success', proposal: { label: 'Pattern', resourceType: 'patterns', document: {} } });
        expect(within(screen.getByTestId('form-success')).queryByRole('button')).not.toBeInTheDocument();
    });
});

describe('FormBlock with a file field', () => {
    const EVIDENCE: ExtensionForm = {
        id: 'attach',
        title: 'Attach evidence',
        route: 'attach',
        target: 'resource',
        fields: [
            { id: 'evidence', type: 'file', label: 'Evidence', required: true, accept: ['application/pdf', 'image/png'], maxBytes: 20 },
            { id: 'owners', type: 'file', label: 'Owners', accept: ['text/csv'], multiple: true, maxBytes: 100 },
        ],
    };
    const files: ExtensionSummary = {
        ...extension,
        routes: [...extension.routes, { id: 'attach', method: 'POST', path: '/evidence/{namespace}', scope: 'write', readOnly: false }],
        contributes: { form: [EVIDENCE] },
    };
    const pdf = () => new File(['%PDF-1.7\n'], 'review.pdf', { type: 'application/pdf' });

    beforeEach(() => {
        vi.mocked(ExtensionService.prototype.call).mockResolvedValue({ hubApi: 0, blocks: [{ type: 'form', form: 'attach' }] });
    });

    async function pick(label: RegExp, ...chosen: File[]) {
        await act(async () => {
            fireEvent.change(screen.getByLabelText(label), { target: { files: chosen } });
        });
    }

    async function send() {
        fireEvent.click(screen.getByRole('button', { name: /Submit|Send again/ }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
        await act(async () => {});
    }

    it('reads a chosen file into the input with its type from the bytes, and sends the same file again with the same id', async () => {
        await show(<Slot ext={files} />);
        expect(await screen.findByLabelText(/^Evidence/)).toHaveAttribute('accept', 'application/pdf,image/png');
        // The browser gives no type: the form takes it from the bytes.
        await pick(/^Evidence/, new File(['%PDF-1.7\n'], 'review.pdf'));
        expect(screen.getByRole('list', { name: 'Chosen files for Evidence' })).toHaveTextContent('review.pdf9 bytes');

        await send();
        expect(submissions[0].input).toEqual({
            evidence: { name: 'review.pdf', type: 'application/pdf', size: 9, content: 'JVBERi0xLjcK' },
        });
        await reply({ kind: 'unknown' });

        expect(screen.getByRole('button', { name: 'Send again' })).toBeInTheDocument();
        await send();
        expect(submissions[1]).toEqual(submissions[0]);
    });

    it('shows the messages of Hub for a file over maxBytes or of a type that the field does not take, before it sends', async () => {
        await show(<Slot ext={files} />);
        await pick(/^Evidence/, new File(['x'.repeat(21)], 'big.pdf', { type: 'application/pdf' }));
        fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
        expect(screen.getByLabelText(/^Evidence/)).toHaveAccessibleDescription('Choose a file of at most 20 bytes.');

        await pick(/^Evidence/, new File(['GIF89a'], 'logo.pdf', { type: 'application/pdf' }));
        fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
        expect(screen.getByLabelText(/^Evidence/)).toHaveAccessibleDescription('Choose a PDF or PNG file.');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(submissions).toHaveLength(0);
    });

    it('takes dropped files, lists each with a remove button, and needs a required file again after a remove', async () => {
        await show(<Slot ext={files} />);
        const owners = within(screen.getAllByTestId('file-drop')[1]);
        await act(async () => {
            fireEvent.drop(owners.getByText(/or drop up to 5 files here/), {
                dataTransfer: {
                    files: [new File(['a,b\n'], 'one.csv', { type: 'text/csv' }), new File(['c,d\n'], 'two.csv', { type: 'text/csv' })],
                },
            });
        });
        const list = screen.getByRole('list', { name: 'Chosen files for Owners' });
        expect(within(list).getAllByRole('listitem').map((item) => item.firstChild?.textContent)).toEqual(['one.csv', 'two.csv']);
        fireEvent.click(screen.getByRole('button', { name: 'Remove one.csv' }));
        expect(within(list).getAllByRole('listitem')).toHaveLength(1);

        await pick(/^Evidence/, pdf());
        fireEvent.click(screen.getByRole('button', { name: 'Remove review.pdf' }));
        fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
        expect(screen.getByLabelText(/^Evidence/)).toHaveAccessibleDescription('Choose a file.');

        await pick(/^Evidence/, pdf());
        await send();
        expect(submissions[0].input).toEqual({
            evidence: { name: 'review.pdf', type: 'application/pdf', size: 9, content: 'JVBERi0xLjcK' },
            owners: [{ name: 'two.csv', type: 'text/csv', size: 4, content: 'YyxkCg==' }],
        });
    });

    /** A file whose read ends only when the test releases it. */
    function slowFile(text: string, name: string, type: string) {
        const file = new File([text], name, { type });
        let release!: () => void;
        const ready = new Promise<void>((resolve) => (release = resolve));
        const read = file.arrayBuffer.bind(file);
        Object.defineProperty(file, 'arrayBuffer', { value: () => ready.then(read) });
        return { file, release: () => act(async () => release()) };
    }

    const listed = (label: string) =>
        screen.queryByRole('list', { name: `Chosen files for ${label}` })
            ? within(screen.getByRole('list', { name: `Chosen files for ${label}` }))
                  .getAllByRole('listitem')
                  .map((item) => item.firstChild?.textContent)
            : [];

    it('keeps the latest choice of a single file when an earlier read ends last', async () => {
        await show(<Slot ext={files} />);
        const old = slowFile('%PDF-1.4\n', 'old.pdf', 'application/pdf');
        const latest = slowFile('%PDF-1.7\n', 'latest.pdf', 'application/pdf');
        await pick(/^Evidence/, old.file);
        await pick(/^Evidence/, latest.file);

        await latest.release();
        await old.release();

        expect(listed('Evidence')).toEqual(['latest.pdf']);
    });

    it('does not bring back a file that the user removed while another file was reading', async () => {
        await show(<Slot ext={files} />);
        await pick(/^Owners/, new File(['a,b\n'], 'one.csv', { type: 'text/csv' }));
        const slow = slowFile('c,d\n', 'two.csv', 'text/csv');
        await pick(/^Owners/, slow.file);

        fireEvent.click(screen.getByRole('button', { name: 'Remove one.csv' }));
        await slow.release();

        // The remove makes the read obsolete too.
        expect(listed('Owners')).toEqual([]);
    });

    it('keeps no file that the user dropped, or that ended its read, while a submission was pending', async () => {
        await show(<Slot ext={files} />);
        const csv = (name: string) => new File(['a,b\n'], name, { type: 'text/csv' });
        await pick(/^Owners/, csv('one.csv'));
        const slow = slowFile('c,d\n', 'slow.csv', 'text/csv');
        await pick(/^Owners/, slow.file);
        await pick(/^Evidence/, pdf());
        await send();

        await act(async () => {
            fireEvent.drop(screen.getAllByTestId('file-drop')[1], { dataTransfer: { files: [csv('ignored.csv')] } });
        });
        await slow.release();
        await reply({ kind: 'failed', sent: true, message: 'Refused' });
        await pick(/^Owners/, csv('next.csv'));
        await send();

        expect((submissions[1].input.owners as FormFile[]).map((file) => file.name)).toEqual(['one.csv', 'next.csv']);
    });

    it('drops a file that was reading when the user discarded the input', async () => {
        await show(<Slot ext={files} />);
        await pick(/^Owners/, new File(['a,b\n'], 'one.csv', { type: 'text/csv' }));
        const slow = slowFile('c,d\n', 'two.csv', 'text/csv');
        await pick(/^Owners/, slow.file);

        fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
        await slow.release();

        expect(listed('Owners')).toEqual([]);
        expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    });
});
