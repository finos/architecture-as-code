import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { ExtensionContext, ExtensionForm, ExtensionRoute, ExtensionSummary, FormBlockValue } from '../../model/extensions.js';
import { ScreenLink } from '../ScreenLink.js';
import { parseProposal } from '../proposals/proposal.js';
import { ProposalReviewButton } from '../proposals/ProposalReviewButton.js';
import { ConfirmActionDialog } from '../ConfirmActionDialog.js';
import { useExtensionService } from '../ExtensionsContext.js';
import { useExtensionRefresh } from '../extensionRefresh.js';
import { Heading, HeadingLevel } from '../Heading.js';
import { FormDraft, formDraftKey, payloadOf, useFormDraft, useFormDrafts } from './formDrafts.js';
import { FormFieldInput } from './FormFieldInput.js';
import { checkValues, FormInput, formTarget, initialLabels, initialValues, nextLink, own, sameTarget, targetName } from './formRules.js';
import { FormTargetPicker } from './FormTargetPicker.js';
import { InlineConfirm } from './InlineConfirm.js';

/** The extension points whose slots can show a form. */
export type FormPoint = 'screen' | 'designer-tab' | 'detail-panel';

/** The slot that shows a form block: the draft key uses its point and contribution, and the context gives the target. */
export interface FormSlot {
    extension: ExtensionSummary;
    point: FormPoint;
    contributionId: string;
    context: ExtensionContext;
}

interface FormBlockProps {
    formId: string;
    /** The values that the fields show when the form opens, such as saved data, in place of the defaults. */
    values?: Record<string, FormBlockValue>;
    /** On a screen, send to the target of the screen context and show it as text, with no chooser. */
    fixedTarget?: boolean;
    slot: FormSlot;
    /** The level of the slot title. The form title goes one below it. */
    headingLevel: HeadingLevel;
    /** Runs after a 2xx, with the key of the draft that holds the reply message and `next`. A wizard moves on from it. */
    onSaved?: (draftKey: string) => void;
    /** The target of a wizard: it keeps a draft for each target, so a step never sends to a target whose progress it does not show. */
    draftTarget?: string;
}

export function FormBlock({ formId, values, fixedTarget, slot, headingLevel, onSaved, draftTarget }: FormBlockProps) {
    const form = slot.extension.contributes.form?.find((entry) => entry.id === formId);
    const route = form && slot.extension.routes.find((entry) => entry.id === form.route);
    // A read-only Hub leaves out a write form, and a newer backend can name a form that this manifest does not have.
    if (!form || !route) {
        return (
            <div role="alert" className="alert alert-warning">
                <span>This form is not available on this CALM Hub.</span>
            </div>
        );
    }
    return (
        <FormView
            form={form}
            route={route}
            values={values}
            fixedTarget={fixedTarget}
            slot={slot}
            headingLevel={headingLevel}
            onSaved={onSaved}
            draftTarget={draftTarget}
        />
    );
}

const NEEDS_TARGET = {
    resource: 'Open an architecture or a pattern to fill this form.',
    element: 'Select a node on the diagram to fill this form.',
} as const;

/** A form, or the fields of a wizard step as a form whose `id` is the wizard id and whose route is the wizard route. */
export function FormView({
    form,
    route,
    values: given,
    fixedTarget,
    slot,
    headingLevel,
    onSaved,
    draftTarget,
    wizardStep,
}: {
    form: ExtensionForm;
    route: ExtensionRoute;
    /** The id of a wizard step: the view saves to the wizard step endpoint. */
    wizardStep?: string;
} & Omit<FormBlockProps, 'formId'>) {
    const { extension, point, contributionId, context } = slot;
    const service = useExtensionService();
    const refresh = useExtensionRefresh();
    const drafts = useFormDrafts();
    // A colon is not valid in an id, so a step draft never takes the key of a form.
    const key = formDraftKey(
        extension.id,
        wizardStep ? `wizard:${form.id}:${wizardStep}` : form.id,
        `${point}:${contributionId}`,
        draftTarget
    );
    const draft = useFormDraft(drafts, key);
    const baseId = useId();
    const [confirming, setConfirming] = useState<{
        target: ExtensionContext;
        input: FormInput;
        baseline: Record<string, FormBlockValue>;
    }>();
    const [asking, setAsking] = useState<'discard' | 'forget'>();
    const [targetError, setTargetError] = useState<string>();
    // A discard or a retarget remounts the fields, so a control drops what the user typed but did not choose.
    const [resets, setResets] = useState(0);
    const submitButton = useRef<HTMLButtonElement>(null);
    const returnFocus = useRef(false);

    // A screen form has its own target picker. A typed screen link can fill it from its context.
    const picks = point === 'screen' && form.target !== 'none' && !fixedTarget;
    const live = formTarget(form, context);
    const chosen = draft?.target ?? context;
    // Only a resource context is a choice. An empty or namespace-only context is not, so an edit does not pin it, and a
    // later screen link can still fill the picker.
    const pickedContext = context.resourceType !== undefined ? context : undefined;
    // The block values are the saved data of the context target. A draft for another target uses the values pinned with it.
    const onContext = (pinned: ExtensionContext | undefined) => !pinned || sameTarget(formTarget(form, pinned), live);
    const savedOf = (from: FormDraft | undefined) => (onContext(from?.target) ? given : (from?.baseline ?? {}));
    const read = (from: FormDraft | undefined) => {
        const target = picks ? formTarget(form, from?.target ?? context) : (from?.target ?? live);
        const values = { ...initialValues(form, savedOf(from)), ...from?.values };
        const { input, errors: checkErrors } = checkValues(form, values);
        const pending = from?.phase === 'pending';
        const repeat = !!target && from?.unresolved?.payload === payloadOf(target, input);
        // The form sends nothing but a repeat until the earlier submission is settled, so the backend cannot save both.
        const held = !!from?.unresolved && !repeat;
        return { target, values, input, checkErrors, pending, repeat, held };
    };
    const { target, values, pending, repeat, held } = read(draft);
    const saved = savedOf(draft);
    const labels = { ...initialLabels(saved), ...draft?.labels };
    const next = nextLink(draft?.next);
    const proposal = parseProposal(draft?.proposal);
    const phase = draft?.phase ?? 'editing';
    // A saved value that its field refuses shows its error at once, until the user edits it.
    const savedErrors = Object.fromEntries(
        Object.entries(checkValues(form, values).errors).filter(
            ([id]) => own(saved, id) !== undefined && own(draft?.values, id) === undefined
        )
    );
    const fieldErrors = { ...savedErrors, ...draft?.fieldErrors };
    const unresolvedId = `${baseId}-unresolved`;
    const fieldId = (id: string) => `${baseId}-${id}`;
    // A reload for the pinned target changes its pinned values too, so a later change of selection does not show old ones.
    const staleBaseline =
        !!draft?.target && onContext(draft.target) && JSON.stringify(draft.baseline ?? {}) !== JSON.stringify(given ?? {});

    useEffect(() => {
        if (staleBaseline) drafts.update(key, (current) => ({ ...current, baseline: given ?? {} }));
    }, [staleBaseline, draft, given, drafts, key]);

    useEffect(() => {
        if (confirming || !returnFocus.current) return;
        returnFocus.current = false;
        submitButton.current?.focus();
    }, [confirming]);

    const send = (sendTo: ExtensionContext, sent: FormInput, baseline: Record<string, FormBlockValue>) =>
        drafts.submit(key, {
            service,
            extensionId: extension.id,
            formId: form.id,
            step: wizardStep,
            target: sendTo,
            input: sent,
            baseline,
            keepTarget: picks,
            // A readOnly route changed nothing, so the other views stay as they are.
            onSuccess: () => {
                if (!route.readOnly) refresh.refresh(extension.id);
                onSaved?.(key);
            },
        });

    const onSubmit = (event: FormEvent) => {
        event.preventDefault();
        // From the store, not from this render: an edit can come before the form shows it.
        const current = drafts.get(key);
        const { target, input, checkErrors, pending, held } = read(current);
        if (pending || held) return;
        const missingTarget = target
            ? undefined
            : picks
              ? 'Choose each part of the target.'
              : NEEDS_TARGET[form.target as 'resource' | 'element'];
        setTargetError(missingTarget);
        const first = form.fields.find((field) => own(checkErrors, field.id));
        if (first || missingTarget) {
            drafts.update(key, (current) => ({ ...current, fieldErrors: checkErrors }));
            // The first problem on the page: the target chooser is above the fields.
            const focus = missingTarget && picks ? `${baseId}-target-namespace` : first && fieldId(first.id);
            if (focus) document.getElementById(focus)?.focus();
            return;
        }
        const baseline = savedOf(current) ?? {};
        if (route.readOnly) send(target!, input, baseline);
        else setConfirming({ target: target!, input, baseline });
    };

    const notice = !picks && draft?.target && !sameTarget(draft.target, live);
    // In a node panel only the node changes, so the button names only the node.
    const sameResource =
        live &&
        draft?.target &&
        targetName({ ...live, selectedElement: undefined }) === targetName({ ...draft.target, selectedElement: undefined });
    const liveName = live && (sameResource && live.selectedElement ? `node ${live.selectedElement}` : targetName(live));
    const sentTo = draft?.sentTo && form.target !== 'none' ? ` for ${targetName(draft.sentTo)}` : '';
    const errorCount = form.fields.filter((field) => own(fieldErrors, field.id)).length;
    const problemCount = errorCount + (targetError ? 1 : 0);
    const formHeading = Math.min(headingLevel + 1, 6) as HeadingLevel;
    // A screen form with a fixed target and no context to give it cannot send anywhere, so it shows no button.
    const noFixedTarget = !!fixedTarget && point === 'screen' && form.target !== 'none' && !target;

    return (
        <form
            className="flex flex-col gap-4 rounded-box border border-base-300 bg-base-100 p-4 min-w-0"
            aria-labelledby={`${baseId}-title`}
            noValidate
            onSubmit={onSubmit}
        >
            <div>
                <Heading level={formHeading} className="text-base font-semibold">
                    <span id={`${baseId}-title`}>{form.title}</span>
                </Heading>
                {form.description && <p className="text-sm text-base-content/70">{form.description}</p>}
            </div>
            {problemCount > 0 && phase !== 'failed' && (
                <p role="alert" className="text-sm text-error">
                    Check the {problemCount === 1 ? 'part' : `${problemCount} parts`} marked below.
                </p>
            )}

            {picks ? (
                <FormTargetPicker
                    target={chosen}
                    element={form.target === 'element'}
                    disabled={pending}
                    idPrefix={`${baseId}-target`}
                    error={targetError}
                    onChange={(next) => {
                        setTargetError(undefined);
                        // The block values belong to the context target: another target opens with the field defaults.
                        drafts.update(key, (current) => ({ ...current, target: next, baseline: onContext(next) ? (given ?? {}) : {} }));
                    }}
                />
            ) : (
                form.target !== 'none' && (
                    <div className="text-sm" data-testid="form-target">
                        {target ? (
                            <>
                                <p>
                                    <span className="text-base-content/60">Sends to </span>
                                    <span className="font-mono break-words">{targetName(target)}</span>
                                </p>
                                {draft?.target && (
                                    <p className="text-xs text-base-content/60">This form keeps this target while you complete it.</p>
                                )}
                            </>
                        ) : (
                            <p id={`${baseId}-target-error`} className={targetError ? 'text-error' : 'text-base-content/60'}>
                                {noFixedTarget ? 'This form needs a target.' : NEEDS_TARGET[form.target]}
                            </p>
                        )}
                    </div>
                )
            )}
            {notice && (
                <div className="alert alert-info text-sm flex flex-wrap gap-2" data-testid="retarget-notice">
                    <span>
                        The selection changed. This form still sends to <span className="font-mono">{targetName(draft!.target!)}</span>.
                    </span>
                    {live && !pending && (
                        <button
                            type="button"
                            className="btn btn-xs h-auto min-h-6 py-1 whitespace-normal text-left"
                            onClick={() => {
                                drafts.update(key, (current) => ({ ...current, target: live, baseline: given }));
                                setResets((count) => count + 1);
                            }}
                        >
                            Send to {liveName} instead
                        </button>
                    )}
                </div>
            )}

            {form.fields.length > 0 && (
                <fieldset className="flex flex-col gap-3 min-w-0" disabled={pending}>
                    <legend className="sr-only">{form.title}</legend>
                    {form.fields.map((field) => (
                        <FormFieldInput
                            key={`${field.id}:${resets}`}
                            field={field}
                            id={fieldId(field.id)}
                            value={own(values, field.id) ?? ''}
                            error={own(fieldErrors, field.id)}
                            onChange={(value, label) => drafts.edit(key, field.id, value, picks ? pickedContext : live, label, given)}
                            extension={extension}
                            target={target}
                            label={own(labels, field.id)}
                            disabled={pending}
                        />
                    ))}
                </fieldset>
            )}

            {phase === 'unknown' && (
                <div role="alert" className="alert alert-warning text-sm flex flex-wrap gap-2">
                    <span id={unresolvedId}>
                        CALM Hub cannot confirm whether {extension.name} saved {held ? 'your earlier submission' : 'this'}
                        {sentTo}. It may have been saved.{' '}
                        {held
                            ? `You changed the input or the target, so the form does not send until the earlier submission is settled. To send it again, change the input back. Or check ${extension.name}, then forget it.`
                            : `Check before you send it again. If you send the same input again, ${extension.name} can see that it is a repeat.`}
                        {draft?.message && ` CALM Hub did not send the last try: ${draft.message}`}
                    </span>
                    {held &&
                        (asking === 'forget' ? (
                            <InlineConfirm
                                question="Forget the earlier submission?"
                                detail={`Check ${extension.name} first. If it saved the submission, a new send can save it a second time.`}
                                confirmLabel="Forget"
                                cancelLabel="Keep it"
                                onConfirm={() => {
                                    drafts.forget(key);
                                    setAsking(undefined);
                                    submitButton.current?.focus();
                                }}
                                onCancel={() => setAsking(undefined)}
                            />
                        ) : (
                            <button
                                type="button"
                                className="btn btn-xs h-auto min-h-6 py-1 whitespace-normal text-left"
                                onClick={() => setAsking('forget')}
                            >
                                Forget the earlier submission
                            </button>
                        ))}
                </div>
            )}
            {phase === 'failed' && (
                <div role="alert" className="alert alert-error text-sm">
                    <span>
                        Not saved. {draft?.message ?? 'The request failed.'}
                        {errorCount > 0 && ' Check the fields marked above.'} Your input is kept.
                    </span>
                </div>
            )}
            {phase === 'success' && (
                <div className="alert alert-success text-sm" data-testid="form-success">
                    <span>
                        Sent to {extension.name}
                        {sentTo}.{draft?.message && ` ${draft.message}`}
                    </span>
                    {next && <ScreenLink link={next} className="link" />}
                    {proposal && <ProposalReviewButton extension={extension} proposal={proposal} />}
                </div>
            )}

            {!noFixedTarget && (
                <div className="flex flex-wrap items-center gap-2">
                    {/* aria-disabled, not disabled: focus goes back to the button after the dialog. */}
                    <button
                        ref={submitButton}
                        type="submit"
                        className={`btn btn-primary btn-sm${pending || held ? ' btn-disabled' : ''}`}
                        aria-disabled={pending || held}
                        aria-describedby={held ? unresolvedId : undefined}
                    >
                        {pending ? 'Sending…' : repeat ? 'Send again' : (form.submitLabel ?? 'Submit')}
                    </button>
                    {(draft?.dirty || draft?.unresolved) && !pending && asking !== 'discard' && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking('discard')}>
                            Clear
                        </button>
                    )}
                    {asking === 'discard' && (
                        <InlineConfirm
                            question="Discard your input?"
                            detail={
                                draft?.unresolved
                                    ? `${extension.name} may have saved your earlier submission. Discarding does not undo it.`
                                    : undefined
                            }
                            confirmLabel="Discard"
                            cancelLabel="Keep editing"
                            onConfirm={() => {
                                drafts.discard(key);
                                setResets((count) => count + 1);
                                setAsking(undefined);
                                submitButton.current?.focus();
                            }}
                            onCancel={() => setAsking(undefined)}
                        />
                    )}
                </div>
            )}
            {/* Always in the page: a screen reader may not read a live region that is added with its text. */}
            <p role="status" className="sr-only">
                {pending ? `${form.title}: sending…` : phase === 'success' ? `${form.title}: sent.` : ''}
            </p>

            {confirming && (
                <ConfirmActionDialog
                    title={form.title}
                    heading="Confirm submission"
                    question={`Send ${form.title} to ${extension.name}?`}
                    confirmLabel="Send"
                    target={confirming.target}
                    onConfirm={() => {
                        returnFocus.current = true;
                        const { target: sendTo, input: sent, baseline } = confirming;
                        setConfirming(undefined);
                        send(sendTo, sent, baseline);
                    }}
                    onCancel={() => {
                        returnFocus.current = true;
                        setConfirming(undefined);
                    }}
                />
            )}
        </form>
    );
}
