import { createContext } from 'react';
import { ChatAttachment, ChatContext } from '../../model/extensions.js';
import { ExtensionService } from '../../service/extension-service.js';
import { ExtensionProposal } from '../proposals/proposal.js';
import { streamReply } from './chatReply.js';
import { ChatTurn, chatMessages, newId, openingTurn, ProposalApply, savingChange } from './chatSession.js';

/** The conversation of the inspector chat for one resource version. */
export interface ChatPane {
    turns: ChatTurn[];
    draft: string;
    /** The files attached to the draft, in memory only. */
    files: ChatAttachment[];
    /** The pane shares the resource on show and the selected node until the user turns it off. */
    share: boolean;
    /** Hub applies the proposals of this conversation, when the operator lets it (#4108). On for each new conversation. */
    apply: boolean;
}

interface PaneEntry extends ChatPane {
    conversationId: string;
}

export interface ChatTarget {
    service: ExtensionService;
    provider: { extension: string; contribution: { id: string }; applyProposals?: 'snapshot' };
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
    private empty: ChatPane = { turns: [], draft: '', files: [], share: true, apply: true };
    // A conversation that moved to the version that Hub saved, by its old key, until the pane of the new key shows.
    private readonly moved = new Map<string, string>();
    // The pane on show for each key, which opens a version that Hub saved in the view.
    private readonly followers = new Map<string, (version: string) => void>();
    // A version that Hub saved while no pane of its conversation showed, by the key it moved to. The pane opens it when
    // it shows again.
    private readonly unopened = new Map<string, string>();
    // The version that gets the route's opening: the first one a pane shows after the user picks the chat. It lives
    // here, not in the pane, because Hub unmounts the pane between versions.
    private opening: { key?: string } = {};

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    get = (key: string | undefined): ChatPane => (key !== undefined && this.panes.get(this.resolve(key))) || this.empty;

    /** The replies of a pane that ended with `done`, not with an error or Stop. Also an opening that the route streamed. */
    repliesDone = (key: string): number => this.done.get(this.resolve(key)) ?? 0;

    setApply(key: string, apply: boolean) {
        this.change(key, (pane) => ({ ...pane, apply }));
    }

    /**
     * The pane on show for `key` opens each version that Hub saves for its conversation. It also ends the move of a
     * conversation to `key`. Returns the call that stops following.
     */
    follow(key: string, open: (version: string) => void) {
        const to = this.resolve(key);
        const version = this.unopened.get(to);
        if (version !== undefined) {
            this.unopened.delete(to);
            open(version);
        }
        this.followers.set(key, open);
        this.moved.forEach((to, from) => to === key && this.moved.delete(from));
        return () => {
            if (this.followers.get(key) === open) this.followers.delete(key);
        };
    }

    /** Saves the document from before the change over the snapshot again. Only the last change that Hub applied. */
    undo(key: string, target: ChatTarget, attempt: string, index: number) {
        const pane = this.panes.get(this.resolve(key));
        const turn = pane?.turns.find((t) => t.attempt === attempt);
        const applied = turn?.applies?.[index];
        const proposal = turn?.proposals?.[index];
        if (!pane || !proposal?.target?.id || applied?.kind !== 'applied' || (applied.undo && applied.undo.kind !== 'failed')) return;
        if (savingChange(pane.turns) || pane.turns.some((t) => t.status === 'streaming')) return;
        const conversation = pane.conversationId;
        const set = (undo: Extract<ProposalApply, { kind: 'applied' }>['undo']) =>
            this.setApplyState(conversation, attempt, index, { ...applied, undo });
        set({ kind: 'undoing' });
        const back: ExtensionProposal = {
            label: 'Undo',
            resourceType: 'architectures',
            target: { namespace: proposal.target.namespace, id: proposal.target.id, baseVersion: applied.version },
            document: applied.before,
        };
        void target.service.applyProposal(target.provider.extension, back, conversation, true).then((outcome) => {
            if (outcome.kind === 'applied') {
                set({ kind: 'undone' });
                this.opened(conversation, outcome.version);
            } else {
                set({ kind: 'failed', message: outcome.kind === 'failed' ? outcome.message : 'CALM Hub did not reply, so the change may have been undone.' });
            }
        });
    }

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
        if (!text || earlier.some((turn) => turn.status === 'streaming') || savingChange(earlier)) return;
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
        // A reply that Hub saved a change of stays: a retry would lose its Undo, and could save the change again.
        if (last.applies?.some((apply) => apply && apply.kind !== 'not-applied')) return;
        const again: ChatTurn = {
            ...last,
            attempt: newId(),
            reply: '',
            citations: [],
            proposals: undefined,
            applies: undefined,
            suggestions: undefined,
            progress: undefined,
            status: 'streaming',
            error: undefined,
        };
        this.change(key, (pane) => ({ ...pane, turns: [...turns.slice(0, -1), again] }));
        this.run(key, target, again, turns.slice(0, -1));
    }

    stop(key: string) {
        key = this.resolve(key);
        const flight = this.flights.get(key);
        if (!flight) return;
        this.flights.delete(key);
        this.update(key, flight.attempt, (turn) => ({ ...turn, status: 'stopped' }));
        flight.controller.abort();
    }

    newConversation(key: string) {
        key = this.resolve(key);
        this.flights.get(key)?.controller.abort();
        this.flights.delete(key);
        this.unopened.delete(key);
        // A new list, so that a file read that is still pending does not reach the new conversation.
        this.panes.set(key, { ...this.empty, files: [], conversationId: newId() });
        this.notify();
    }

    /** Ends every conversation, for another chat provider or on unmount. */
    reset() {
        this.flights.forEach((flight) => flight.controller.abort());
        this.flights.clear();
        this.panes.clear();
        this.moved.clear();
        this.unopened.clear();
        this.empty = { ...this.empty, files: [] };
        this.notify();
    }

    private notify() {
        this.listeners.forEach((listener) => listener());
    }

    private change(key: string, change: (pane: PaneEntry) => PaneEntry) {
        key = this.resolve(key);
        this.panes.set(key, change(this.panes.get(key) ?? { ...this.empty, apply: true, conversationId: newId() }));
        this.notify();
    }

    private resolve(key: string): string {
        for (let at = 0; at < 10 && this.moved.has(key); at++) key = this.moved.get(key)!;
        return key;
    }

    private keyOf(conversation: string): string | undefined {
        for (const [key, pane] of this.panes) if (pane.conversationId === conversation) return key;
        return undefined;
    }

    // Any turn of the conversation, also one that has ended: Hub answers after the reply.
    private setApplyState(conversation: string, attempt: string, index: number, state: ProposalApply) {
        const key = this.keyOf(conversation);
        if (!key) return;
        this.change(key, (pane) => ({
            ...pane,
            turns: pane.turns.map((turn) => {
                if (turn.attempt !== attempt) return turn;
                const applies = [...(turn.applies ?? [])];
                applies[index] = state;
                return { ...turn, applies };
            }),
        }));
    }

    /**
     * Applies a proposal of the chat as a snapshot version, when the operator lets Hub, the conversation has Apply
     * changes on, and the proposal changes the version that the question shared.
     */
    private apply(key: string, target: ChatTarget, turn: ChatTurn, index: number, proposal: ExtensionProposal) {
        if (target.provider.applyProposals !== 'snapshot') return;
        const pane = this.panes.get(this.resolve(key));
        if (!pane) return;
        const conversation = pane.conversationId;
        const shared = turn.context;
        const set = (state: ProposalApply) => this.setApplyState(conversation, turn.attempt, index, state);
        if (!pane.apply) return set({ kind: 'not-applied', reason: 'Apply changes is off.' });
        if (turn.opening) return set({ kind: 'not-applied', reason: 'Hub applies a change only when you ask for it.' });
        if (index > 0) return set({ kind: 'not-applied', reason: 'Hub applies only the first change of a reply.' });
        const { namespace, id, baseVersion } = proposal.target ?? {};
        if (shared?.resourceType !== 'architectures' || namespace !== shared.namespace || id !== shared.resourceId || baseVersion !== shared.version) {
            return set({ kind: 'not-applied', reason: 'It does not change the version that you share.' });
        }
        set({ kind: 'applying' });
        void target.service.applyProposal(target.provider.extension, proposal, conversation).then((outcome) => {
            if (outcome.kind === 'applied') {
                set({ kind: 'applied', version: outcome.version, base: outcome.base, before: outcome.before });
                this.opened(conversation, outcome.version);
            } else {
                set({
                    kind: 'not-applied',
                    reason:
                        outcome.kind === 'failed'
                            ? outcome.message
                            : 'CALM Hub did not reply, so the change may have been saved. Check the versions before you save it.',
                });
            }
        });
    }

    /**
     * The conversation moves to the version that Hub saved, so the next message shares it, and the pane on show opens
     * it. A version that is on show already loads again.
     */
    private opened(conversation: string, version: string) {
        const from = this.keyOf(conversation);
        if (!from) return;
        const to = JSON.stringify([...(JSON.parse(from) as unknown[]).slice(0, -1), version]);
        const open = this.followers.get(from);
        if (to !== from) {
            this.panes.set(to, this.panes.get(from)!);
            this.panes.delete(from);
            this.done.set(to, this.done.get(from) ?? 0);
            const flight = this.flights.get(from);
            if (flight) {
                this.flights.set(to, flight);
                this.flights.delete(from);
            }
            this.moved.forEach((target, old) => target === from && this.moved.set(old, to));
            this.moved.set(from, to);
            this.notify();
        }
        if (open) open(version);
        else this.unopened.set(to, version);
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
        key = this.resolve(key);
        const controller = new AbortController();
        const flight = { attempt: turn.attempt, controller };
        this.flights.set(key, flight);
        const request = {
            conversationId: this.panes.get(key)!.conversationId,
            messageId: turn.id,
            messages: chatMessages(earlier, turn),
            ...(turn.context ? { context: turn.context } : {}),
        };
        const conversation = request.conversationId;
        // The conversation can move to a version that Hub saved while the reply streams.
        const current = () => this.keyOf(conversation) ?? key;
        void streamReply(
            target.service,
            target.provider,
            request,
            controller,
            (change) => this.update(current(), turn.attempt, change),
            (proposal, index) => this.apply(current(), target, turn, index, proposal)
        )
            .then((tooLarge) => {
                // The user can stop sharing or pick a smaller file, and send again. Not into a newer conversation or draft.
                const pane = this.panes.get(current());
                if (tooLarge && turn.attachments?.length && pane?.turns.some((t) => t.attempt === turn.attempt) && pane.files.length === 0) {
                    this.change(current(), (p) => ({ ...p, files: turn.attachments! }));
                }
            })
            .finally(() => {
                const at = current();
                if (this.flights.get(at) === flight) this.flights.delete(at);
                if (this.panes.get(at)?.turns.some((t) => t.attempt === turn.attempt && t.status === 'done')) {
                    this.done.set(at, this.repliesDone(at) + 1);
                    this.notify();
                }
            });
    }
}

export const ChatPanesContext = createContext<ChatPanes | null>(null);
