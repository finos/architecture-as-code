import { createContext } from 'react';
import { ChatAttachment, ChatContext } from '../../model/extensions.js';
import { ExtensionService } from '../../service/extension-service.js';
import { streamReply } from './chatReply.js';
import { ChatTurn, chatMessages, newId, openingTurn } from './chatSession.js';

/** The conversation of the inspector chat for one resource version. */
export interface ChatPane {
    turns: ChatTurn[];
    draft: string;
    /** The files attached to the draft, in memory only. */
    files: ChatAttachment[];
    /** The pane shares the resource on show and the selected node until the user turns it off. */
    share: boolean;
}

interface PaneEntry extends ChatPane {
    conversationId: string;
}

export interface ChatTarget {
    service: ExtensionService;
    provider: { extension: string; contribution: { id: string } };
}

/** The key of a pane: the chat entry and the resource version. The selected node is not in it. */
export const chatPaneKey = (provider: ChatTarget['provider'], context: ChatContext) =>
    JSON.stringify([provider.extension, provider.contribution.id, context.namespace, context.resourceType, context.resourceId, context.version]);

/**
 * The inspector chat conversations, in memory only, one per resource version. A store outside React, so a reply keeps
 * streaming into its conversation while the user looks at another resource.
 */
export class ChatPanes {
    private readonly panes = new Map<string, PaneEntry>();
    private readonly flights = new Map<string, { attempt: string; controller: AbortController }>();
    private readonly listeners = new Set<() => void>();
    // The replies of each pane that ended with done. A new conversation keeps the count, so it only goes up.
    private readonly done = new Map<string, number>();
    // Share is one value for every pane, so an opt-out holds for a new conversation, another version and another provider.
    private empty: ChatPane = { turns: [], draft: '', files: [], share: true };
    // The version that gets the route's opening: the first one a pane shows after the user picks the chat. It lives
    // here, not in the pane, because Hub unmounts the pane between versions.
    private opening: { key?: string } = {};

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    get = (key: string | undefined): ChatPane => (key !== undefined && this.panes.get(key)) || this.empty;

    /** The replies of a pane that ended with `done`, not with an error or Stop. Also an opening that the route streamed. */
    repliesDone = (key: string): number => this.done.get(key) ?? 0;

    setDraft(key: string, draft: string) {
        this.change(key, (pane) => ({ ...pane, draft }));
    }

    setFiles(key: string, files: ChatAttachment[]) {
        this.change(key, (pane) => ({ ...pane, files }));
    }

    setShare(share: boolean) {
        this.empty = { ...this.empty, share };
        this.panes.forEach((pane, key) => this.panes.set(key, { ...pane, share }));
        this.notify();
    }

    /** Only the composer passes `files`: it sends the draft files and clears them. A suggestion keeps them. */
    send(key: string, target: ChatTarget, question: string, context?: ChatContext, files?: ChatAttachment[]) {
        const text = question.trim();
        const earlier = this.get(key).turns;
        if (!text || earlier.some((turn) => turn.status === 'streaming')) return;
        const turn: ChatTurn = {
            id: newId(),
            attempt: newId(),
            question: text,
            ...(context ? { context } : {}),
            ...(files?.length ? { attachments: files } : {}),
            reply: '',
            citations: [],
            status: 'streaming',
        };
        this.change(key, (pane) => ({ ...pane, turns: [...earlier, turn], ...(files ? { files: [] } : {}) }));
        this.run(key, target, turn, earlier);
    }

    /** The user picked the chat, so the next version a pane shows gets the route's opening. */
    chooseChat() {
        this.opening = {};
    }

    /** True only for the version on show when the user picked the chat. */
    opensFor(key: string) {
        this.opening.key ??= key;
        return this.opening.key === key;
    }

    /** Asks the route for the opening of a conversation that has not started. */
    open(key: string, target: ChatTarget, context: ChatContext) {
        if (this.get(key).turns.length > 0) return;
        const turn = openingTurn(context);
        this.change(key, (pane) => ({ ...pane, turns: [turn] }));
        this.run(key, target, turn, []);
    }

    /** Sends the last question again with the same message id and context. An opening goes again only while Share is on. */
    retry(key: string, target: ChatTarget) {
        const { turns, share } = this.get(key);
        const last = turns.at(-1);
        if (!last || (last.status !== 'failed' && last.status !== 'stopped') || (last.opening && !share)) return;
        const again: ChatTurn = { ...last, attempt: newId(), reply: '', citations: [], suggestions: undefined, progress: undefined, status: 'streaming', error: undefined };
        this.change(key, (pane) => ({ ...pane, turns: [...turns.slice(0, -1), again] }));
        this.run(key, target, again, turns.slice(0, -1));
    }

    stop(key: string) {
        const flight = this.flights.get(key);
        if (!flight) return;
        this.flights.delete(key);
        this.update(key, flight.attempt, (turn) => ({ ...turn, status: 'stopped' }));
        flight.controller.abort();
    }

    newConversation(key: string) {
        this.flights.get(key)?.controller.abort();
        this.flights.delete(key);
        // A new list, so that a file read that is still pending does not reach the new conversation.
        this.panes.set(key, { ...this.empty, files: [], conversationId: newId() });
        this.notify();
    }

    /** Ends every conversation, for another chat provider or on unmount. */
    reset() {
        this.flights.forEach((flight) => flight.controller.abort());
        this.flights.clear();
        this.panes.clear();
        this.empty = { ...this.empty, files: [] };
        this.notify();
    }

    private notify() {
        this.listeners.forEach((listener) => listener());
    }

    private change(key: string, change: (pane: PaneEntry) => PaneEntry) {
        this.panes.set(key, change(this.panes.get(key) ?? { ...this.empty, conversationId: newId() }));
        this.notify();
    }

    // Only the streaming turn of this attempt changes, so a late event of an earlier attempt or conversation does nothing.
    private update(key: string, attempt: string, change: (turn: ChatTurn) => ChatTurn) {
        if (!this.panes.get(key)?.turns.some((turn) => turn.attempt === attempt && turn.status === 'streaming')) return;
        this.change(key, (pane) => ({
            ...pane,
            turns: pane.turns.map((turn) => (turn.attempt === attempt && turn.status === 'streaming' ? change(turn) : turn)),
        }));
    }

    private run(key: string, target: ChatTarget, turn: ChatTurn, earlier: ChatTurn[]) {
        const controller = new AbortController();
        const flight = { attempt: turn.attempt, controller };
        this.flights.set(key, flight);
        const request = {
            conversationId: this.panes.get(key)!.conversationId,
            messageId: turn.id,
            messages: chatMessages(earlier, turn),
            ...(turn.context ? { context: turn.context } : {}),
        };
        void streamReply(target.service, target.provider, request, controller, (change) => this.update(key, turn.attempt, change))
            .then((tooLarge) => {
                // The user can stop sharing or pick a smaller file, and send again. Not into a newer conversation or draft.
                const pane = this.panes.get(key);
                if (tooLarge && turn.attachments?.length && pane?.turns.some((t) => t.attempt === turn.attempt) && pane.files.length === 0) {
                    this.change(key, (p) => ({ ...p, files: turn.attachments! }));
                }
            })
            .finally(() => {
                if (this.flights.get(key) === flight) this.flights.delete(key);
                if (this.panes.get(key)?.turns.some((t) => t.attempt === turn.attempt && t.status === 'done')) {
                    this.done.set(key, this.repliesDone(key) + 1);
                    this.notify();
                }
            });
    }
}

export const ChatPanesContext = createContext<ChatPanes | null>(null);
