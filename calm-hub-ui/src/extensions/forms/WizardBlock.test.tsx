import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExtensionForm, ExtensionSummary, ExtensionWizard, WizardState } from '../../model/extensions.js';
import { ExtensionService, FormOutcome, FormSubmission } from '../../service/extension-service.js';
import { ExtensionsProvider } from '../ExtensionsContext.js';
import { ExtensionSlot } from '../ExtensionSlot.js';
import { BlockRenderer } from '../blocks/BlockRenderer.js';
import { UrlTableState } from '../blocks/BlockScope.js';
import { ExtensionRefresh, ExtensionRefreshContext } from '../extensionRefresh.js';
import { SlotActiveContext } from '../slotActivity.js';

const RISK: ExtensionForm = {
    id: 'risk-rating',
    title: 'Rate the risk',
    route: 'rate-risk',
    target: 'resource',
    fields: [{ id: 'rating', type: 'text', label: 'Rating' }],
};

const ONBOARD: ExtensionWizard = {
    id: 'onboard-service',
    title: 'Onboard a service',
    description: 'Do one part at a time.',
    target: 'resource',
    state: 'onboarding-state',
    route: 'onboarding-save',
    steps: [
        { id: 'owner', title: 'Owner', fields: [{ id: 'team', type: 'text', label: 'Owning team', required: true }] },
        { id: 'risk', title: 'Risk', forms: ['risk-rating'] },
        { id: 'approval', title: 'Approval', fields: [{ id: 'approver', type: 'text', label: 'Approver' }] },
        { id: 'confirm', title: 'Confirm', description: 'Send the service for approval.', fields: [] },
    ],
};

const extension: ExtensionSummary = {
    id: 'release-tracker',
    name: 'Release Tracker',
    hubApi: 0,
    routes: [
        { id: 'panel', method: 'GET', path: '/panel', scope: 'read', readOnly: true },
        { id: 'onboarding-state', method: 'GET', path: '/onboarding/{namespace}', scope: 'read', readOnly: true },
        { id: 'onboarding-save', method: 'PUT', path: '/onboarding/{namespace}', scope: 'write', readOnly: false },
        { id: 'rate-risk', method: 'POST', path: '/risk/{namespace}', scope: 'write', readOnly: false },
    ],
    contributes: { form: [RISK], wizard: [ONBOARD] },
};
const panel = { id: 'onboarding', title: 'Onboarding', route: 'panel' };
const API = { namespace: 'finos', resourceType: 'architectures', resourceId: '1', version: '1.0.0' };

let state: WizardState;
let replies: ((outcome: FormOutcome) => void)[];
let saves: { step: string; body: FormSubmission }[];

beforeEach(() => {
    state = { steps: {} };
    replies = [];
    saves = [];
    vi.spyOn(ExtensionService.prototype, 'fetchExtensions').mockResolvedValue([]);
    vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, blocks: [{ type: 'wizard', wizard: 'onboard-service' }] });
    vi.spyOn(ExtensionService.prototype, 'fetchWizardState').mockImplementation(async () => structuredClone(state));
    vi.spyOn(ExtensionService.prototype, 'saveWizardStep').mockImplementation((_id, _wizard, step, body) => {
        saves.push({ step, body });
        return new Promise((resolve) => replies.push(resolve));
    });
});
afterEach(() => vi.restoreAllMocks());

async function show(context: Record<string, string> = API) {
    render(
        <ExtensionsProvider>
            <MemoryRouter>
                <ExtensionSlot extension={extension} contribution={panel} context={context} point="designer-tab" headingLevel={3} />
            </MemoryRouter>
        </ExtensionsProvider>
    );
    await act(async () => {});
}

const steps = () => within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('button');
const stepButton = (name: string) =>
    within(screen.getByRole('list', { name: 'Steps' })).getByRole('button', { name: new RegExp(`^\\d\\. ${name}`) });
const reply = async (outcome: FormOutcome) => {
    await act(async () => replies.shift()!(outcome));
};

async function saveConfirmed() {
    fireEvent.click(screen.getByRole('button', { name: /^(Save|Send again)$/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
    await act(async () => {});
}

describe('WizardBlock', () => {
    it('draws the steps with their progress, opens current with its saved values, and keeps a blocked step closed', async () => {
        state = {
            steps: {
                owner: { status: 'done', values: { team: 'Payments' } },
                risk: { status: 'blocked', message: 'Waiting for the owner' },
            },
            current: 'owner',
        };
        await show();

        expect(screen.getByRole('heading', { level: 4, name: 'Onboard a service' })).toBeInTheDocument();
        expect(ExtensionService.prototype.fetchWizardState).toHaveBeenCalledWith(
            'release-tracker',
            'onboard-service',
            { ...API, resource: 'architectures/1' },
            expect.anything()
        );
        expect(screen.getByText('1 of 4 steps done')).toBeInTheDocument();
        expect(steps().map((button) => button.textContent)).toEqual([
            '1. OwnerDone',
            '2. RiskBlocked',
            '3. ApprovalTo do',
            '4. ConfirmTo do',
        ]);
        expect(stepButton('Owner')).toHaveAttribute('aria-current', 'step');
        expect(stepButton('Risk')).toBeDisabled();
        expect(screen.getByText('Waiting for the owner')).toBeInTheDocument();
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Payments');
    });

    it('opens the first step that is not done, and lets the user open another step', async () => {
        state = { steps: { owner: { status: 'done' } } };
        await show();

        expect(stepButton('Risk')).toHaveAttribute('aria-current', 'step');
        expect(screen.getByRole('heading', { name: 'Rate the risk' })).toBeInTheDocument();
        fireEvent.click(stepButton('Confirm'));
        expect(screen.getByText('Send the service for approval.')).toBeInTheDocument();
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    });

    it('saves a step, loads the state again and moves to the next step that is not done', async () => {
        state = { steps: { risk: { status: 'done' } } };
        await show();
        fireEvent.change(screen.getByLabelText(/Owning team/), { target: { value: 'Payments' } });
        await saveConfirmed();

        expect(saves).toEqual([
            {
                step: 'owner',
                body: { submission: expect.any(String), context: { ...API, resource: 'architectures/1' }, input: { team: 'Payments' } },
            },
        ]);
        state = { steps: { owner: { status: 'done', values: { team: 'Payments' } }, risk: { status: 'done' } } };
        await reply({ kind: 'success', message: 'Owner recorded.' });

        expect(ExtensionService.prototype.fetchWizardState).toHaveBeenCalledTimes(2);
        expect(stepButton('Approval')).toHaveAttribute('aria-current', 'step');
        expect(screen.getByTestId('wizard-saved')).toHaveTextContent('Saved Owner. Owner recorded.');
        expect(screen.getByText('2 of 4 steps done')).toBeInTheDocument();
        // The saved step shows the saved values, with no draft left.
        fireEvent.click(stepButton('Owner'));
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Payments');
        expect(screen.queryByTestId('form-success')).not.toBeInTheDocument();
    });

    it('shows the wizard as complete with the message and the next link of the last save', async () => {
        state = { steps: { owner: { status: 'done' }, risk: { status: 'done' }, approval: { status: 'done' } } };
        await show();
        expect(stepButton('Confirm')).toHaveAttribute('aria-current', 'step');
        await saveConfirmed();

        state = {
            steps: { owner: { status: 'done' }, risk: { status: 'done' }, approval: { status: 'done' }, confirm: { status: 'done' } },
        };
        await reply({
            kind: 'success',
            message: 'Sent for approval.',
            next: { label: 'Open the approval', screen: { extension: 'release-tracker', screen: 'approval' } },
            proposal: { label: 'Onboarded service', resourceType: 'architectures', document: {} },
        });

        const complete = screen.getByTestId('wizard-complete');
        expect(within(complete).getByRole('button', { name: 'Review: Onboarded service' })).toBeInTheDocument();
        expect(complete).toHaveTextContent('All steps are done. Sent for approval.');
        expect(within(complete).getByRole('link', { name: 'Open the approval' })).toBeInTheDocument();
        expect(saves[0].body.input).toEqual({});
    });

    it('keeps the input of each step while the user moves between steps, and offers Send again after an unknown outcome', async () => {
        await show();
        fireEvent.change(screen.getByLabelText(/Owning team/), { target: { value: 'Payments' } });
        fireEvent.click(stepButton('Approval'));
        fireEvent.change(screen.getByLabelText(/Approver/), { target: { value: 'Ana' } });
        fireEvent.click(stepButton('Owner'));
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Payments');
        expect(window.location.href).not.toContain('Payments');
        expect(JSON.stringify(window.history.state)).not.toContain('Payments');
        expect(JSON.stringify({ ...window.localStorage })).not.toContain('Payments');

        await saveConfirmed();
        await reply({ kind: 'unknown' });
        expect(screen.getByRole('alert')).toHaveTextContent('may have been saved');
        expect(stepButton('Owner')).toHaveAttribute('aria-current', 'step');
        await saveConfirmed();
        expect(saves[1].body.submission).toBe(saves[0].body.submission);

        fireEvent.click(stepButton('Approval'));
        expect(screen.getByLabelText(/Approver/)).toHaveValue('Ana');
    });

    it('keeps the draft of each step and form with its target, and sends to the target whose progress it shows', async () => {
        const other = { ...API, resourceId: '2' };
        vi.mocked(ExtensionService.prototype.fetchWizardState).mockImplementation(async (_id, _wizard, target): Promise<WizardState> =>
            target.resourceId === '2' ? { steps: { owner: { status: 'done', values: { team: 'Platform' } } } } : { steps: {} }
        );
        const submitForm = vi.spyOn(ExtensionService.prototype, 'submitForm').mockImplementation(() => new Promise(() => {}));
        const slot = (context: Record<string, string>) => (
            <ExtensionsProvider>
                <MemoryRouter>
                    <ExtensionSlot extension={extension} contribution={panel} context={context} point="designer-tab" headingLevel={3} />
                </MemoryRouter>
            </ExtensionsProvider>
        );
        const view = render(slot(API));
        await act(async () => {});
        fireEvent.change(screen.getByLabelText(/Owning team/), { target: { value: 'Payments' } });
        fireEvent.click(stepButton('Risk'));
        fireEvent.change(screen.getByLabelText(/Rating/), { target: { value: 'High' } });

        view.rerender(slot(other));
        await act(async () => {});
        expect(screen.getByText('1 of 4 steps done')).toBeInTheDocument();
        expect(screen.getByLabelText(/Rating/)).toHaveValue('');
        fireEvent.change(screen.getByLabelText(/Rating/), { target: { value: 'Low' } });
        fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
        expect(submitForm.mock.calls[0][2].context).toEqual({ ...other, resource: 'architectures/2' });

        fireEvent.click(stepButton('Owner'));
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Platform');
        expect(screen.queryByTestId('retarget-notice')).not.toBeInTheDocument();
        await saveConfirmed();
        expect(saves[0].body.context).toEqual({ ...other, resource: 'architectures/2' });
        expect(saves[0].body.input).toEqual({ team: 'Platform' });

        view.rerender(slot(API));
        await act(async () => {});
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('Payments');
        fireEvent.click(stepButton('Risk'));
        expect(screen.getByLabelText(/Rating/)).toHaveValue('High');
    });

    it('shows the field errors of a refusal on the step', async () => {
        await show();
        fireEvent.change(screen.getByLabelText(/Owning team/), { target: { value: 'x' } });
        await saveConfirmed();
        await reply({ kind: 'failed', sent: true, message: 'Not a team.', fields: { team: 'Name a team that exists.' } });

        expect(screen.getByLabelText(/Owning team/)).toHaveAccessibleDescription('Name a team that exists.');
        expect(ExtensionService.prototype.fetchWizardState).toHaveBeenCalledTimes(1);
    });

    it('asks for a target, says when this Hub does not have the wizard, and does not show in a landing card', async () => {
        await show({});
        expect(screen.getByText('Open an architecture or a pattern to use this wizard.')).toBeInTheDocument();
        expect(ExtensionService.prototype.fetchWizardState).not.toHaveBeenCalled();
        cleanup();
        // A namespace alone, from a record screen link, is not a resource either.
        await show({ namespace: 'finos' });
        expect(screen.getByText('Open an architecture or a pattern to use this wizard.')).toBeInTheDocument();
        expect(ExtensionService.prototype.fetchWizardState).not.toHaveBeenCalled();

        render(
            <BlockRenderer
                block={{ type: 'wizard', wizard: 'missing' }}
                formSlot={{ extension, point: 'screen', contributionId: 'x', context: {} }}
            />
        );
        expect(screen.getByText('This wizard is not available on this CALM Hub.')).toBeInTheDocument();
        render(<BlockRenderer block={{ type: 'wizard', wizard: 'onboard-service' }} />);
        expect(screen.getByText('This place cannot show a wizard.')).toBeInTheDocument();
    });

    it('offers Try again when the state cannot load', async () => {
        vi.mocked(ExtensionService.prototype.fetchWizardState).mockRejectedValueOnce(new Error('down'));
        await show();

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await act(async () => {});

        expect(screen.getByLabelText(/Owning team/)).toBeInTheDocument();
    });
});

describe('WizardBlock with forms, another wizard in its place, and a hidden slot', () => {
    const CHECK: ExtensionForm = {
        id: 'check-note',
        title: 'Check a note',
        route: 'check-note',
        target: 'resource',
        fields: [{ id: 'note', type: 'text', label: 'Note' }],
    };
    const OTHER: ExtensionWizard = {
        id: 'retire-service',
        title: 'Retire a service',
        target: 'resource',
        state: 'onboarding-state',
        route: 'onboarding-save',
        steps: [
            { id: 'owner', title: 'Owner', fields: [] },
            { id: 'archive', title: 'Archive', fields: [] },
        ],
    };
    const withForms: ExtensionSummary = {
        ...extension,
        routes: [...extension.routes, { id: 'check-note', method: 'POST', path: '/check/{namespace}', scope: 'read', readOnly: true }],
        contributes: {
            form: [RISK, CHECK],
            wizard: [
                { ...ONBOARD, steps: ONBOARD.steps.map((step) => (step.id === 'risk' ? { ...step, forms: ['risk-rating', 'check-note'] } : step)) },
                OTHER,
            ],
        },
    };
    let formReplies: ((outcome: FormOutcome) => void)[];

    beforeEach(() => {
        formReplies = [];
        vi.spyOn(ExtensionService.prototype, 'submitForm').mockImplementation(() => new Promise((resolve) => formReplies.push(resolve)));
    });

    function slot(refresh: ExtensionRefresh, active = true) {
        return (
            <ExtensionsProvider>
                <ExtensionRefreshContext.Provider value={refresh}>
                    <SlotActiveContext.Provider value={active}>
                        <MemoryRouter>
                            <ExtensionSlot extension={withForms} contribution={panel} context={API} point="designer-tab" headingLevel={3} />
                        </MemoryRouter>
                    </SlotActiveContext.Provider>
                </ExtensionRefreshContext.Provider>
            </ExtensionsProvider>
        );
    }

    async function showForms() {
        const refresh = new ExtensionRefresh();
        const view = render(slot(refresh));
        await act(async () => {});
        return { refresh, view };
    }

    const replyForm = async (outcome: FormOutcome) => {
        await act(async () => formReplies.shift()!(outcome));
        await act(async () => {});
    };
    const form = (title: string) => screen.getByRole('form', { name: title });

    it('moves on from a forms step that the user opened when a form save makes it done', async () => {
        await showForms();
        fireEvent.click(stepButton('Risk'));
        fireEvent.change(within(form('Rate the risk')).getByLabelText(/Rating/), { target: { value: 'High' } });
        fireEvent.click(within(form('Rate the risk')).getByRole('button', { name: 'Submit' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));

        state = { steps: { risk: { status: 'done' } } };
        await replyForm({ kind: 'success', message: 'Risk rated.' });

        expect(ExtensionService.prototype.fetchWizardState).toHaveBeenCalledTimes(2);
        expect(stepButton('Approval')).toHaveAttribute('aria-current', 'step');
        expect(screen.getByTestId('wizard-saved')).toHaveTextContent('Saved Risk. Risk rated.');
    });

    it('reloads the state after a readOnly form, and keeps the step and the input of its other forms until it is done', async () => {
        state = { steps: { owner: { status: 'done' } } };
        await showForms();
        fireEvent.change(within(form('Rate the risk')).getByLabelText(/Rating/), { target: { value: 'High' } });
        fireEvent.change(within(form('Check a note')).getByLabelText(/Note/), { target: { value: 'ok' } });
        fireEvent.click(within(form('Check a note')).getByRole('button', { name: 'Submit' }));

        await replyForm({ kind: 'success', message: 'Checked.' });

        expect(ExtensionService.prototype.fetchWizardState).toHaveBeenCalledTimes(2);
        expect(stepButton('Risk')).toHaveAttribute('aria-current', 'step');
        expect(screen.getByTestId('wizard-saved')).toHaveTextContent('Saved Risk. Checked.');
        expect(within(form('Rate the risk')).getByLabelText(/Rating/)).toHaveValue('High');
    });

    it('shows the message and the next link of a final form in the completion view', async () => {
        state = { steps: { owner: { status: 'done' }, approval: { status: 'done' }, confirm: { status: 'done' } } };
        await showForms();
        fireEvent.change(within(form('Check a note')).getByLabelText(/Note/), { target: { value: 'ok' } });
        fireEvent.click(within(form('Check a note')).getByRole('button', { name: 'Submit' }));

        state = { steps: { owner: { status: 'done' }, risk: { status: 'done' }, approval: { status: 'done' }, confirm: { status: 'done' } } };
        await replyForm({
            kind: 'success',
            message: 'All checked.',
            next: { label: 'Open the service', screen: { extension: 'release-tracker', screen: 'service' } },
        });

        const complete = screen.getByTestId('wizard-complete');
        expect(complete).toHaveTextContent('All steps are done. All checked.');
        expect(within(complete).getByRole('link', { name: 'Open the service' })).toBeInTheDocument();
    });

    it('does not show the state of another wizard that a refreshed slot puts in the same place', async () => {
        vi.mocked(ExtensionService.prototype.call)
            .mockResolvedValueOnce({ hubApi: 0, blocks: [{ type: 'wizard', wizard: 'onboard-service' }] })
            .mockResolvedValueOnce({ hubApi: 0, blocks: [{ type: 'wizard', wizard: 'retire-service' }] });
        vi.mocked(ExtensionService.prototype.fetchWizardState).mockImplementation((_id, wizard) =>
            wizard === 'onboard-service' ? Promise.resolve({ steps: { owner: { status: 'done' } } }) : new Promise(() => {})
        );
        const { refresh } = await showForms();
        expect(screen.getByText('1 of 4 steps done')).toBeInTheDocument();

        await act(async () => refresh.refresh(withForms.id));

        expect(screen.getByRole('heading', { name: 'Retire a service' })).toBeInTheDocument();
        expect(screen.getByText('Loading the progress…')).toBeInTheDocument();
        expect(screen.queryByText(/steps done/)).not.toBeInTheDocument();
        expect(vi.mocked(ExtensionService.prototype.fetchWizardState).mock.calls.map((call) => call[1])).toContain('retire-service');
    });

    it('sends no state request while its slot is hidden, keeps its progress, and loads when it shows again', async () => {
        state = { steps: { owner: { status: 'done' } } };
        const { refresh, view } = await showForms();
        view.rerender(slot(refresh, false));

        await act(async () => refresh.refresh(withForms.id));

        expect(ExtensionService.prototype.fetchWizardState).toHaveBeenCalledTimes(1);
        expect(screen.getByText('1 of 4 steps done')).toBeInTheDocument();
        view.rerender(slot(refresh, true));
        await act(async () => {});
        expect(ExtensionService.prototype.fetchWizardState).toHaveBeenCalledTimes(2);
    });
});

describe('WizardBlock step links', () => {
    let search: string;
    function Probe() {
        search = useLocation().search;
        const navigate = useNavigate();
        return (
            <button type="button" onClick={() => navigate('/screen?onboard-service.step=confirm')}>
                Follow a link to Confirm
            </button>
        );
    }

    async function showScreen(query: string, point: 'screen' | 'designer-tab' = 'screen') {
        const slot = <ExtensionSlot extension={extension} contribution={panel} context={API} point={point} headingLevel={1} />;
        render(
            <ExtensionsProvider>
                <MemoryRouter initialEntries={[`/screen?${query}`]}>
                    <Routes>
                        <Route
                            path="/screen"
                            element={
                                <>
                                    <Probe />
                                    {point === 'screen' ? <UrlTableState>{slot}</UrlTableState> : slot}
                                </>
                            }
                        />
                    </Routes>
                </MemoryRouter>
            </ExtensionsProvider>
        );
        await act(async () => {});
    }

    it('opens the linked step, also when the steps before it are not done, and keeps the URL as it is', async () => {
        await showScreen('onboard-service.step=approval&sort=due');

        expect(stepButton('Approval')).toHaveAttribute('aria-current', 'step');
        expect(screen.getByLabelText(/Approver/)).toBeInTheDocument();
        expect(screen.queryByTestId('wizard-link-problem')).not.toBeInTheDocument();
        expect(search).toBe('?onboard-service.step=approval&sort=due');
    });

    it.each([
        ['a step that the wizard does not have', 'unknown', 'This link names a step that this wizard does not have.'],
        ['a blocked step', 'risk', 'This link opens Risk, which is blocked.'],
    ])('opens the usual step with a notice for %s', async (_case, step, notice) => {
        state = { steps: { owner: { status: 'done' }, risk: { status: 'blocked' } }, current: 'approval' };
        await showScreen(`onboard-service.step=${step}`);

        expect(screen.getByTestId('wizard-link-problem')).toHaveTextContent(notice);
        expect(stepButton('Approval')).toHaveAttribute('aria-current', 'step');
        fireEvent.click(stepButton('Confirm'));
        expect(screen.queryByTestId('wizard-link-problem')).not.toBeInTheDocument();
    });

    it('names the step that the user opens in the URL, follows a save to the next step, and leaves out the key when all are done', async () => {
        await showScreen('reviews.page=2');
        expect(search).toBe('?reviews.page=2');

        fireEvent.click(stepButton('Confirm'));
        await act(async () => {});
        expect(search).toBe('?reviews.page=2&onboard-service.step=confirm');

        fireEvent.click(stepButton('Owner'));
        await act(async () => {});
        expect(search).toBe('?reviews.page=2&onboard-service.step=owner');
        fireEvent.change(screen.getByLabelText(/Owning team/), { target: { value: 'Payments' } });
        await saveConfirmed();
        state = { steps: { owner: { status: 'done' }, risk: { status: 'done' } } };
        await reply({ kind: 'success' });
        expect(stepButton('Approval')).toHaveAttribute('aria-current', 'step');
        expect(search).toBe('?reviews.page=2&onboard-service.step=approval');

        await saveConfirmed();
        state = { steps: { owner: { status: 'done' }, risk: { status: 'done' }, approval: { status: 'done' }, confirm: { status: 'done' } } };
        await reply({ kind: 'success' });
        expect(screen.getByTestId('wizard-complete')).toBeInTheDocument();
        expect(search).toBe('?reviews.page=2');
    });

    it('opens a step but leaves it out of the URL when the URL already holds 12 table keys', async () => {
        const full = ['a', 'b', 'c', 'd'].flatMap((id) => [`${id}.filter=x`, `${id}.q=y`, `${id}.page=2`]).join('&');
        await showScreen(full);

        fireEvent.click(stepButton('Confirm'));
        await act(async () => {});
        expect(stepButton('Confirm')).toHaveAttribute('aria-current', 'step');
        expect(search).toBe(`?${full}`);
    });

    it('opens the step of a link to the same screen', async () => {
        await showScreen('onboard-service.step=approval');
        fireEvent.click(stepButton('Owner'));
        await act(async () => {});

        fireEvent.click(screen.getByRole('button', { name: 'Follow a link to Confirm' }));
        await act(async () => {});
        expect(stepButton('Confirm')).toHaveAttribute('aria-current', 'step');
        expect(search).toBe('?onboard-service.step=confirm');
    });

    it('stays on the step of a link that comes while a save is on its way, and still loads the state again', async () => {
        await showScreen('onboard-service.step=owner');
        fireEvent.change(screen.getByLabelText(/Owning team/), { target: { value: 'Payments' } });
        await saveConfirmed();

        fireEvent.click(screen.getByRole('button', { name: 'Follow a link to Confirm' }));
        await act(async () => {});
        state = { steps: { owner: { status: 'done' } } };
        await reply({ kind: 'success', message: 'Owner recorded.' });

        expect(stepButton('Confirm')).toHaveAttribute('aria-current', 'step');
        expect(search).toBe('?onboard-service.step=confirm');
        expect(screen.queryByTestId('wizard-saved')).not.toBeInTheDocument();
        expect(screen.getByText('1 of 4 steps done')).toBeInTheDocument();
        fireEvent.click(stepButton('Owner'));
        expect(screen.getByLabelText(/Owning team/)).toHaveValue('');
    });

    it('opens the linked step of a wizard that is complete, and keeps the key', async () => {
        state = { steps: { owner: { status: 'done' }, risk: { status: 'done' }, approval: { status: 'done' }, confirm: { status: 'done' } } };
        await showScreen('onboard-service.step=approval');

        expect(stepButton('Approval')).toHaveAttribute('aria-current', 'step');
        expect(screen.queryByTestId('wizard-complete')).not.toBeInTheDocument();
        expect(search).toBe('?onboard-service.step=approval');
    });

    it('ignores the key outside a screen, and does not change the URL', async () => {
        await showScreen('onboard-service.step=approval', 'designer-tab');

        expect(stepButton('Owner')).toHaveAttribute('aria-current', 'step');
        fireEvent.click(stepButton('Confirm'));
        await act(async () => {});
        expect(search).toBe('?onboard-service.step=approval');
    });
});
