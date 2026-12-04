import { useId, useMemo, useState } from 'react';
import {
    ExtensionForm,
    ExtensionRoute,
    ExtensionWizard,
    ExtensionWizardStep,
    WizardState,
    WizardStepStatus,
} from '../../model/extensions.js';
import { useExtensionService } from '../ExtensionsContext.js';
import { useExtensionRevision } from '../extensionRefresh.js';
import { Heading, HeadingLevel } from '../Heading.js';
import { RetryAlert } from '../RetryAlert.js';
import { ScreenLink } from '../ScreenLink.js';
import { useRefreshingRequest } from '../useRefreshingRequest.js';
import { FormBlock, FormSlot, FormView } from './FormBlock.js';
import { useFormDrafts } from './formDrafts.js';
import { formTarget, nextLink } from './formRules.js';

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
    return <WizardView wizard={wizard} route={route} slot={slot} headingLevel={headingLevel} />;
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
    // A readOnly save route does not raise the revision of the extension, so the wizard loads its state itself.
    const [reloads, setReloads] = useState(0);
    const target = formTarget(stepForm(wizard, wizard.steps[0]), context);
    const view = JSON.stringify(target ?? null);
    const load = useMemo(() => {
        const sendTo = JSON.parse(view);
        return sendTo ? (signal: AbortSignal) => service.fetchWizardState(extension.id, wizard.id, sendTo, signal) : undefined;
    }, [service, extension.id, wizard.id, view]);
    const { value: state, loading, failed, retrying, retry } = useRefreshingRequest(view, revision + reloads, load);
    // The step that the user opened, for the target that it was opened for.
    const [chosen, setChosen] = useState<{ view: string; step?: string }>();
    // A saved step, and the state from before the save: the wizard moves on when a newer state has come.
    const [advance, setAdvance] = useState<{ view: string; from: string; before?: WizardState }>();
    const [saved, setSaved] = useState<Saved>();

    const status = (step: ExtensionWizardStep): WizardStepStatus => state?.steps[step.id]?.status ?? 'todo';
    const done = wizard.steps.filter((step) => status(step) === 'done').length;
    const complete = done === wizard.steps.length;
    const current = wizard.steps.find((step) => step.id === state?.current);
    const fallback = complete ? undefined : (current ?? wizard.steps.find((step) => status(step) !== 'done'));
    const chosenStep = chosen?.view === view ? wizard.steps.find((step) => step.id === chosen.step) : fallback;
    const advancing = advance?.view === view ? advance : undefined;
    const arrived = !!advancing && !loading && state !== advancing.before;
    // After a save: the saved step until the new state comes, then the next step that is not done, else the first one.
    const ready = (step: ExtensionWizardStep) => status(step) !== 'done' && status(step) !== 'blocked';
    const fromIndex = wizard.steps.findIndex((step) => step.id === advancing?.from);
    const open = !advancing
        ? chosenStep
        : !arrived
          ? wizard.steps[fromIndex]
          : (wizard.steps.slice(fromIndex + 1).find(ready) ?? wizard.steps.find(ready) ?? fallback);

    const onSaved = (step: ExtensionWizardStep) => (draftKey: string) => {
        const draft = drafts.get(draftKey);
        setSaved({ title: step.title, message: draft?.message, next: draft?.next });
        // The step shows the saved values from the new state, not a success notice in the form.
        drafts.discard(draftKey);
        setAdvance({ view, from: step.id, before: state });
        if (route.readOnly) setReloads((count) => count + 1);
    };

    const wizardLevel = Math.min(headingLevel + 1, 6) as HeadingLevel;
    const stepLevel = Math.min(headingLevel + 2, 6) as HeadingLevel;
    const next = nextLink(saved?.next);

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
                        <FormBlock key={formId} formId={formId} fixedTarget slot={slot} headingLevel={stepLevel} />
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
                wizardStep={{ id: step.id, onSaved: onSaved(step) }}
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
                    {open ? (
                        <>
                            {saved && (
                                <div className="alert alert-success text-sm" data-testid="wizard-saved">
                                    <span>
                                        Saved {saved.title}.{saved.message && ` ${saved.message}`}
                                    </span>
                                </div>
                            )}
                            {stepContent(open)}
                        </>
                    ) : (
                        complete && (
                            <div className="alert alert-success text-sm" data-testid="wizard-complete">
                                <span>All steps are done.{saved?.message && ` ${saved.message}`}</span>
                                {next && <ScreenLink link={next} className="link" />}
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
