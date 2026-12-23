import { ChatAttachment, ChatAttachmentRules, ChatContext, ChatMessage, ExtensionContribution, ExtensionSummary, ScreenLinkValue } from '../../model/extensions.js';
import { isDestination, isWithin } from '../../navigation/destinations.js';
import { checkFile } from '../forms/formRules.js';
import type { ExtensionProposal } from '../proposals/proposal.js';

/** The limits that Hub checks on each chat message (ExtensionChat). */
export const MAX_MESSAGES = 100;
export const MAX_MESSAGE_CHARS = 16_000;
/** More citations than this in one reply are left out, so that one reply cannot fill the page. */
export const MAX_CITATIONS = 20;
/** More proposals than this in one reply are left out. */
export const MAX_PROPOSALS = 5;
/** The limits of the opening and the suggestions of a chat entry and of a `suggestions` event (ExtensionChat). */
export const MAX_OPENING_CHARS = 500;
export const MAX_SUGGESTIONS = 4;
export const MAX_SUGGESTION_CHARS = 200;
/** The limit of the text of a `status` event (ExtensionChat). */
export const MAX_STATUS_CHARS = 200;

export const newId = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export type ReplyStatus = 'streaming' | 'done' | 'stopped' | 'failed';

/**
 * What Hub did with a proposal of a reply when the chat applies proposals (#4108). `not-applied` gives the reason that
 * the UI shows beside Review. A proposal with no state shows Review alone.
 */
export type ProposalApply =
    | { kind: 'applying' }
    | {
          kind: 'applied';
          version: string;
          base: string;
          /** The document of `base` before the change, which Undo saves over the snapshot again. */
          before: Record<string, unknown>;
          undo?: { kind: 'undoing' } | { kind: 'undone' } | { kind: 'failed'; message: string };
      }
    | { kind: 'not-applied'; reason: string };

/**
 * Whether Hub is saving a change of this conversation, or its Undo. The next message waits for it: it must share the
 * version that the save makes, else its change would be made from the version before.
 */
export const savingChange = (turns: ChatTurn[]) =>
    turns.some((turn) => turn.applies?.some((apply) => apply?.kind === 'applying' || (apply?.kind === 'applied' && apply.undo?.kind === 'undoing')));

/** Whether Hub is saving or saved a change of this reply. Such a reply is not retried: a retry would lose its Undo. */
export const savedChange = (turn: ChatTurn) => !!turn.applies?.some((apply) => apply && apply.kind !== 'not-applied');

/** One question and its reply. `id` is the message id that a retry sends again; `attempt` is new for each try. */
export interface ChatTurn {
    id: string;
    attempt: string;
    question: string;
    /** The opening that the route streams for a new conversation. It has no question. */
    opening?: true;
    /** The resource shared with this question, if any. */
    context?: ChatContext;
    /** The files attached to this question, with their content. Only this question sends the content. */
    attachments?: ChatAttachment[];
    reply: string;
    citations: ScreenLinkValue[];
    /** Documents that the provider proposed in this reply, for the user to review and save (#4048). */
    proposals?: ExtensionProposal[];
    /** What Hub did with each proposal, at the same index. */
    applies?: (ProposalApply | undefined)[];
    /** Replies that the user can send next, from the last `suggestions` event of this reply. */
    suggestions?: string[];
    /** What the route is doing, from the last `status` event before the reply had text. Not part of the reply. */
    progress?: string;
    status: ReplyStatus;
    error?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value !== '' && value.length <= max;

/**
 * A context from router state. The UI wrote it, but history state can come from anywhere, so it is checked. A namespace
 * alone has no other field; a resource has all of them.
 */
export function isChatContext(value: unknown): value is ChatContext {
    if (!isObject(value) || !isText(value.namespace, 256)) return false;
    if (value.resourceType === undefined && value.resourceId === undefined && value.version === undefined && value.selectedElement === undefined) {
        return true;
    }
    return (
        (value.resourceType === 'architectures' || value.resourceType === 'patterns') &&
        isText(value.resourceId, 256) &&
        isText(value.version, 128) &&
        (value.selectedElement === undefined || isText(value.selectedElement, 256))
    );
}

export const sameContext = (a?: ChatContext, b?: ChatContext) =>
    a?.namespace === b?.namespace &&
    a?.resourceType === b?.resourceType &&
    a?.resourceId === b?.resourceId &&
    a?.version === b?.version &&
    a?.selectedElement === b?.selectedElement;

/** A citation event: a label and one destination that Hub can open (`isDestination`). Anything else is left out. */
export function parseCitation(data: string): ScreenLinkValue | undefined {
    let value: unknown;
    try {
        value = JSON.parse(data);
    } catch {
        return undefined;
    }
    if (!isObject(value) || !isText(value.label, 200)) return undefined;
    const { href, hub, screen } = value;
    const destination = { href, hub, screen };
    return isDestination(destination) ? ({ label: value.label, ...destination } as ScreenLinkValue) : undefined;
}

const isLine = (value: unknown, max: number): value is string =>
    typeof value === 'string' && value.trim() !== '' && isWithin(value, max) && !/\p{Cc}/u.test(value);

const isSuggestion = (value: unknown): value is string => isLine(value, MAX_SUGGESTION_CHARS);

const suggestionList = (value: unknown): string[] | undefined =>
    Array.isArray(value) && value.length <= MAX_SUGGESTIONS && value.every(isSuggestion) ? value : undefined;

/** A `suggestions` event: 1 to 4 replies within the limits that Hub checks. Anything else is left out. */
export function parseSuggestions(data: string): string[] | undefined {
    try {
        const value: unknown = JSON.parse(data);
        const suggestions = isObject(value) ? suggestionList(value.suggestions) : undefined;
        return suggestions?.length ? suggestions : undefined;
    } catch {
        return undefined;
    }
}

/** A `status` event: one line within the limits that Hub checks. Anything else is left out. */
export function parseStatus(data: string): string | undefined {
    try {
        const value: unknown = JSON.parse(data);
        return isObject(value) && isLine(value.text, MAX_STATUS_CHARS) ? value.text : undefined;
    } catch {
        return undefined;
    }
}

/** The text of the live region for the last reply: its state or its progress, never its text, so each word is not read. */
export function replyAnnouncement(turn: ChatTurn | undefined, name: string): string {
    if (turn?.status === 'streaming') return progressOf(turn) ?? `${name} is replying`;
    return turn?.status === 'done' ? 'Reply complete' : turn?.status === 'stopped' ? 'Reply stopped' : '';
}

/** The progress to show: only while the reply streams. The first delta with text clears it. */
export const progressOf = (turn: ChatTurn) => (turn.status === 'streaming' ? turn.progress : undefined);

/** The opening and the suggestions of a chat entry. Hub checked them at start-up; the registry is untyped at run time. */
export function chatOpening(entry: ExtensionContribution): { opening?: string; suggestions: string[] } {
    const opening = typeof entry.opening === 'string' && entry.opening.trim() !== '' && isWithin(entry.opening, MAX_OPENING_CHARS) ? entry.opening : undefined;
    return { opening, suggestions: suggestionList(entry.suggestions) ?? [] };
}

/** The attachments of a chat entry, or undefined when it takes none. Hub checked them; the registry is untyped at run time. */
export function chatAttachments(entry: ExtensionContribution): ChatAttachmentRules | undefined {
    const value: unknown = entry.attachments;
    if (!isObject(value) || !Array.isArray(value.accept) || value.accept.length === 0 || !value.accept.every((type) => typeof type === 'string')) {
        return undefined;
    }
    const whole = (n: unknown, max: number) => (Number.isSafeInteger(n) && (n as number) >= 1 && (n as number) <= max ? (n as number) : undefined);
    const maxBytes = whole(value.maxBytes, Number.MAX_SAFE_INTEGER);
    return { accept: value.accept as string[], max: whole(value.max, 5) ?? 1, ...(maxBytes ? { maxBytes } : {}) };
}

/** The message for files that the chat refuses, or undefined. The same messages as ExtensionChat in calm-hub. */
export function attachmentsError(rules: ChatAttachmentRules, files: readonly ChatAttachment[]): string | undefined {
    const max = rules.max ?? 1;
    if (files.length > max) return `Attach at most ${max} ${max === 1 ? 'file' : 'files'}.`;
    for (const [index, file] of files.entries()) {
        const error = checkFile(rules, file);
        if (error) return `${file.name || `Attachment ${index + 1}`}: ${error}`;
    }
    return undefined;
}

/** An opening that failed or finished with nothing to show. The entry's opening and suggestions show in its place. */
export const isAbsentOpening = (turn: ChatTurn) =>
    turn.opening === true &&
    (turn.status === 'failed' || turn.status === 'done') &&
    turn.reply.trim() === '' &&
    turn.citations.length === 0 &&
    !turn.proposals?.length &&
    !turn.suggestions?.length;

/** The turn that asks the route for the opening of a new conversation that shares `context`. */
export const openingTurn = (context: ChatContext): ChatTurn => ({
    id: newId(),
    attempt: newId(),
    question: '',
    opening: true,
    context,
    reply: '',
    citations: [],
    status: 'streaming',
});

/** The text of a `delta` event, or of the `message` of an `error` event. */
export function eventText(data: string, field: 'text' | 'message'): string | undefined {
    try {
        const value: unknown = JSON.parse(data);
        return isObject(value) && typeof value[field] === 'string' ? (value[field] as string) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * The messages for the next turn: each earlier question, and each reply that the user saw in full or stopped, also the
 * route's opening. A failed reply is left out. The oldest messages go first when the conversation is longer than Hub
 * allows. An opening turn sends no messages. A file goes with its own question only: an earlier question names each
 * file with its name, type and size.
 */
export function chatMessages(earlier: readonly ChatTurn[], next: ChatTurn): ChatMessage[] {
    if (next.opening) return [];
    const messages: ChatMessage[] = earlier.flatMap((turn) => [
        ...(turn.opening ? [] : [question(turn, false)]),
        ...((turn.status === 'done' || turn.status === 'stopped') && turn.reply.trim() !== ''
            ? [{ role: 'assistant' as const, content: turn.reply.slice(0, MAX_MESSAGE_CHARS) }]
            : []),
    ]);
    return [...messages, question(next, true)].slice(-MAX_MESSAGES);
}

function question(turn: ChatTurn, withContent: boolean): ChatMessage {
    const attachments = turn.attachments?.map(({ name, type, size, content }) => (withContent ? { name, type, size, content } : { name, type, size }));
    return { role: 'user', content: turn.question, ...(attachments?.length ? { attachments } : {}) };
}

/**
 * The data that Hub adds to a message that shares something, from the `hubData` of the chat route, in words for the
 * notice under the composer. Undefined when the route has none.
 */
export function sharedHubData(extension: ExtensionSummary, entry: ExtensionContribution): string | undefined {
    const values = extension.routes.find((route) => route.id === entry.route)?.hubData ?? [];
    if (values.length === 0) return undefined;
    const names = values.map((value) => value.replace(/-/g, ' '));
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    return `the ${list} of its namespace and of the parent namespaces that you can read`;
}

export const contextLabel = (context: ChatContext) =>
    context.resourceType === undefined
        ? `namespace ${context.namespace}`
        : `${context.namespace} / ${context.resourceType}/${context.resourceId} ${context.version}`;
