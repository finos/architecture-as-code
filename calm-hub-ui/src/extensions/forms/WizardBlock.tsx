import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
    ExtensionForm,
    ExtensionRoute,
    ExtensionWizard,
    ExtensionWizardStep,
    WizardState,
    WizardStepStatus,
} from '../../model/extensions.js';
import { wizardStepKey } from '../../navigation/destinations.js';
import { useBlockScope } from '../blocks/BlockScope.js';
import { useExtensionService } from '../ExtensionsContext.js';
import { useExtensionRevision } from '../extensionRefresh.js';
import { Heading, HeadingLevel } from '../Heading.js';
import { RetryAlert } from '../RetryAlert.js';
import { ScreenLink } from '../ScreenLink.js';
import { useSlotActive } from '../slotActivity.js';
import { useRefreshingRequest } from '../useRefreshingRequest.js';
import { FormBlock, FormSlot, FormView } from './FormBlock.js';
import { useFormDrafts } from './formDrafts.js';
import { formTarget, nextLink } from './formRules.js';
import { parseProposal } from '../proposals/proposal.js';
import { ProposalReviewButton } from '../proposals/ProposalReviewButton.js';

interface WizardBlockProps {
    wizardId: string;
    slot: FormSlot;
    /** The level of the slot title. The wizard title goes one below it. */
    headingLevel: HeadingLevel;
}

export function WizardBlock({ wizardId, slot, headingLevel }: WizardBlockProps) {
    const wizard = slot.extension.contributes.wizard?.find((entry) => entry.id === wizardId);
    const route = wizard && slot.extension.routes.find((entry) => entry.id === wizard.route);
    // A read-only Hub leaves out a wizard whose save route writes.
    if (!wizard || !route) {
        return (
            <div role="alert" className="alert alert-warning">
                <span>This wizard is not available on this CALM Hub.</span>
            </div>
        );
    }
    // Another wizard in the same place starts afresh, so it never shows the state or the steps of the one before.
    return (
        <WizardView
            key={JSON.stringify([slot.extension.id, wizard.id])}
            wizard={wizard}
            route={route}
            slot={slot}
            headingLevel={headingLevel}
        />
    );
}

const NEEDS_TARGET = {
    none: '',
    resource: 'Open an architecture or a pattern to use this wizard.',
    element: 'Select a node on the diagram to use this wizard.',
} as const;

const STATUS_LABEL: Record<WizardStepStatus, string> = { todo: 'To do', done: 'Done', blocked: 'Blocked' };
const STATUS_BADGE: Record<WizardStepStatus, string> = { todo: 'badge-ghost', done: 'badge-success', blocked: 'badge-warning' };

/** The fields of a step as a form: the wizard id, the wizard route and target, and the step title. */
const stepForm = (wizard: ExtensionWizard, step: ExtensionWizardStep): ExtensionForm => ({
    id: wizard.id,
    title: step.title,
    description: step.description,
    route: wizard.route,
    target: wizard.target,
    submitLabel: 'Save',
    fields: step.fields ?? [],
});

interface Saved {
    title: string;
    message?: string;
    next?: unknown;
    proposal?: unknown;
}

function WizardView({
    wizard,
    route,
    slot,
    headingLevel,
}: { wizard: ExtensionWizard; route: ExtensionRoute } & Omit<WizardBlockProps, 'wizardId'>) {
    const { extension, context } = slot;
    const service = useExtensionService();
    const drafts = useFormDrafts();
    const revision = useExtensionRevision(extension.id);
    const baseId = useId();
    // A hidden wizard sends no request. It loads when it shows again, if its target or revision changed.
    const active = useSlotActive();
    // A readOnly save route does not raise the revision of the extension, so the wizard loads its state itself.
    const [reloads, setReloads] = useState(0);
    // A saved step, and the state from before the save: the wizard moves on when a newer state has come.
    const [advance, setAdvance] = useState<{ view: string; from: string; before?: WizardState }>();
    const [saved, setSaved] = useState<Saved>();
    const target = formTarget(stepForm(wizard, wizard.steps[0]), context);
    const view = JSON.stringify(target ?? null);
    const load = useMemo(() => {
        const sendTo = JSON.parse(view);
        return sendTo && active ? (signal: AbortSignal) => service.fetchWizardState(extension.id, wizard.id, sendTo, signal) : undefined;
    }, [service, extension.id, wizard.id, view, active]);
    const { value: state, loading, failed, retrying, retry } = useRefreshingRequest(view, revision + reloads, load);
    // On a screen, the URL key `<wizard>.step` names the open step: a link opens it, and a refresh and Back keep it.
    const viewState = useBlockScope()?.state;
    const urlKeys = viewState?.viewKey;
    const stepKey = wizardStepKey(wizard.id);
    const linkedStep = urlKeys?.get(stepKey);
    // The step that the user or a link opened, for the target that it was opened for.
    const [chosen, setChosen] = useState<{ view: string; step?: string; linked?: boolean } | undefined>(() =>
        linkedStep ? { view, step: linkedStep, linked: true } : undefined
    );
    // A link or Back to this page opens the step of its URL again.
    const [origin, setOrigin] = useState(viewState?.origin);
    if (urlKeys && origin !== viewState?.origin) {
        setOrigin(viewState?.origin);
        setChosen(linkedStep ? { view, step: linkedStep, linked: true } : undefined);
        setAdvance(undefined);
        setSaved(undefined);
    }
    // A save that ends after a link or Back to this page must not move the wizard away from the step of that address.
    const latestOrigin = useRef(origin);
    useEffect(() => {
        latestOrigin.current = origin;
    }, [origin]);

    const status = (step: ExtensionWizardStep): WizardStepStatus => state?.steps[step.id]?.status ?? 'todo';
    const done = wizard.steps.filter((step) => status(step) === 'done').length;
    const complete = done === wizard.steps.length;
    const current = wizard.steps.find((step) => step.id === state?.current);
    const fallback = complete ? undefined : (current ?? wizard.steps.find((step) => status(step) !== 'done'));
    const picked = chosen?.view === view ? chosen : undefined;
    const pickedStep = wizard.steps.find((step) => step.id === picked?.step);
    // A link to a step that the wizard does not have, or to a blocked step, opens the usual step with a notice.
    const linkProblem = !picked?.linked
        ? undefined
        : !pickedStep
          ? 'This link names a step that this wizard does not have.'
          : status(pickedStep) === 'blocked'
            ? `This link opens ${pickedStep.title}, which is blocked.`
            : undefined;
    const chosenStep = picked && !linkProblem ? pickedStep : fallback;
    const advancing = advance?.view === view ? advance : undefined;
    const arrived = !!advancing && !loading && state !== advancing.before;
    // After a save: the saved step until the new state comes, then the next step that is not done, else the first one.
    // A step with forms stays open until the state marks it done, so the user can still fill its other forms.
    const ready = (step: ExtensionWizardStep) => status(step) !== 'done' && status(step) !== 'blocked';
    const fromIndex = wizard.steps.findIndex((step) => step.id === advancing?.from);
    const from = wizard.steps[fromIndex];
    const open = !advancing
        ? chosenStep
        : !arrived || (from?.forms && ready(from))
          ? from
          : (wizard.steps.slice(fromIndex + 1).find(ready) ?? wizard.steps.find(ready) ?? fallback);
    // After the user chooses a step or saves one, the URL names the step that opens. Until then it keeps the link's key.
    const acted = (!!picked && !picked.linked) || !!advancing;
    const openId = state ? open?.id : undefined;
    useEffect(() => {
        if (acted && state) urlKeys?.set(stepKey, openId);
    }, [acted, state, openId, stepKey, urlKeys]);

    /**
     * After a 2xx from a step or from one of its forms. Only the draft that was saved goes, so the other forms of the
     * step keep their input. A write raises the revision, which loads the state again; a readOnly route does not.
     */
    const onSaved = (step: ExtensionWizardStep, readOnly: boolean) => (draftKey: string) => {
        const draft = drafts.get(draftKey);
        // The step shows the saved values from the new state, not a success notice in the form.
        drafts.discard(draftKey);
        if (readOnly) setReloads((count) => count + 1);
        // `origin` is from the render that sent the save.
        if (origin !== latestOrigin.current) return;
        setSaved({ title: step.title, message: draft?.message, next: draft?.next, proposal: draft?.proposal });
        setAdvance({ view, from: step.id, before: state });
    };
    const formReadOnly = (formId: string) => {
        const form = extension.contributes.form?.find((entry) => entry.id === formId);
        return !!extension.routes.find((entry) => entry.id === form?.route)?.readOnly;
    };

    const wizardLevel = Math.min(headingLevel + 1, 6) as HeadingLevel;
    const stepLevel = Math.min(headingLevel + 2, 6) as HeadingLevel;
    const next = nextLink(saved?.next);
    const proposal = parseProposal(saved?.proposal);

    const stepContent = (step: ExtensionWizardStep) => {
        const entry = state?.steps[step.id];
        if (entry?.status === 'blocked') {
            return (
                <div role="alert" className="alert alert-warning text-sm">
                    <span>
                        {step.title} is blocked.{entry.message && ` ${entry.message}`}
                    </span>
                </div>
            );
        }
        if (step.forms) {
            return (
                <div className="flex flex-col gap-3">
                    <div>
                        <Heading level={stepLevel} className="text-base font-semibold">
                            {step.title}
                        </Heading>
                        {step.description && <p className="text-sm text-base-content/70">{step.description}</p>}
                    </div>
                    {step.forms.map((formId) => (
                        <FormBlock
                            key={formId}
                            formId={formId}
                            fixedTarget
                            slot={slot}
                            headingLevel={stepLevel}
                            onSaved={onSaved(step, formReadOnly(formId))}
                            draftTarget={view}
                        />
                    ))}
                </div>
            );
        }
        return (
            <FormView
                key={step.id}
                form={stepForm(wizard, step)}
                route={route}
                values={entry?.values}
                fixedTarget
                slot={slot}
                headingLevel={wizardLevel}
                wizardStep={step.id}
                onSaved={onSaved(step, route.readOnly)}
                draftTarget={view}
            />
        );
    };

    return (
        <section
            className="flex flex-col gap-4 rounded-box border border-base-300 bg-base-100 p-4 min-w-0"
            aria-labelledby={`${baseId}-title`}
        >
            <div>
                <Heading level={wizardLevel} className="text-base font-semibold">
                    <span id={`${baseId}-title`}>{wizard.title}</span>
                </Heading>
                {wizard.description && <p className="text-sm text-base-content/70">{wizard.description}</p>}
            </div>
            {!target ? (
                <p className="text-sm text-base-content/60">{NEEDS_TARGET[wizard.target]}</p>
            ) : !state ? (
                failed || retrying ? (
                    <RetryAlert message="Could not load the progress of this wizard." retrying={retrying} onRetry={retry} />
                ) : (
                    <p role="status">Loading the progress…</p>
                )
            ) : (
                <>
                    {(failed || retrying) && (
                        <RetryAlert
                            message="Could not refresh the progress. This shows the progress from before."
                            retrying={retrying}
                            onRetry={retry}
                        />
                    )}
                    <div className="flex flex-col gap-1">
                        <p className="text-sm" id={`${baseId}-progress`}>
                            {done} of {wizard.steps.length} steps done
                        </p>
                        <progress
                            className="progress progress-primary"
                            value={done}
                            max={wizard.steps.length}
                            aria-labelledby={`${baseId}-progress`}
                        />
                    </div>
                    <ol className="flex flex-col gap-1" aria-label="Steps">
                        {wizard.steps.map((step, index) => {
                            const stepStatus = status(step);
                            const message = state.steps[step.id]?.message;
                            return (
                                <li key={step.id} className="flex flex-col">
                                    <button
                                        type="button"
                                        className={`btn btn-sm justify-start h-auto min-h-8 py-1 whitespace-normal text-left${open === step ? ' btn-active' : ' btn-ghost'}`}
                                        aria-current={open === step ? 'step' : undefined}
                                        disabled={stepStatus === 'blocked'}
                                        onClick={() => {
                                            setSaved(undefined);
                                            setAdvance(undefined);
                                            setChosen({ view, step: step.id });
                                        }}
                                    >
                                        <span>
                                            {index + 1}. {step.title}
                                        </span>
                                        <span className={`badge badge-sm ${STATUS_BADGE[stepStatus]}`}>{STATUS_LABEL[stepStatus]}</span>
                                    </button>
                                    {message && <span className="text-xs text-base-content/60 ps-3">{message}</span>}
                                </li>
                            );
                        })}
                    </ol>
                    {linkProblem && (
                        <div role="alert" className="alert alert-info text-sm" data-testid="wizard-link-problem">
                            <span>{linkProblem}</span>
                        </div>
                    )}
                    {open ? (
                        <>
                            {saved && (
                                <div className="alert alert-success text-sm" data-testid="wizard-saved">
                                    <span>
                                        Saved {saved.title}.{saved.message && ` ${saved.message}`}
                                    </span>
                                    {proposal && <ProposalReviewButton extension={extension} proposal={proposal} />}
                                </div>
                            )}
                            {stepContent(open)}
                        </>
                    ) : (
                        complete && (
                            <div className="alert alert-success text-sm" data-testid="wizard-complete">
                                <span>All steps are done.{saved?.message && ` ${saved.message}`}</span>
                                {next && <ScreenLink link={next} className="link" />}
                                {proposal && <ProposalReviewButton extension={extension} proposal={proposal} />}
                            </div>
                        )
                    )}
                </>
            )}
            {/* Always in the page: a screen reader may not read a live region that is added with its text. */}
            <p role="status" className="sr-only">
                {saved ? `${wizard.title}: ${saved.title} saved.${complete ? ' All steps are done.' : ''}` : ''}
            </p>
        </section>
    );
}
