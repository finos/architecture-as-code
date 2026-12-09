import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import { ProposalSaveOutcome } from '../../service/extension-service.js';
import { ExtensionProposal } from './proposal.js';

export interface SaveChoice {
    namespace: string;
    name: string;
    version: string;
    title: string;
    description: string;
}

export type ProposalSaveState =
    | { kind: 'saving' }
    | { kind: 'done'; choice: SaveChoice }
    | Exclude<ProposalSaveOutcome, { kind: 'saved' }>;

/**
 * The save of each proposal, by extension and content. It is kept outside the review, so closing and opening the
 * review again, or a remount of its Review button, cannot start a second save while one is in flight, or lose the
 * outcome.
 */
export class ProposalSaves {
    private readonly states = new Map<string, ProposalSaveState>();
    private readonly listeners = new Set<() => void>();

    state(key: string): ProposalSaveState | undefined {
        return this.states.get(key);
    }

    /** Saves, unless a save of the same proposal is in flight, has saved it, or may have saved it. */
    async save(key: string, choice: SaveChoice, run: () => Promise<ProposalSaveOutcome>): Promise<void> {
        const current = this.states.get(key)?.kind;
        if (current === 'saving' || current === 'done' || current === 'unknown') return;
        this.set(key, { kind: 'saving' });
        const outcome = await run();
        this.set(key, outcome.kind === 'saved' ? { kind: 'done', choice } : outcome);
    }

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    private set(key: string, state: ProposalSaveState) {
        this.states.set(key, state);
        this.listeners.forEach((listener) => listener());
    }
}

export const ProposalSavesContext = createContext<ProposalSaves | null>(null);

export const proposalKey = (extensionId: string, proposal: ExtensionProposal) => JSON.stringify([extensionId, proposal]);

/** The provider's saves. Outside a provider, such as in a test, each component gets its own. */
export function useProposalSaves(): ProposalSaves {
    const shared = useContext(ProposalSavesContext);
    return useMemo(() => shared ?? new ProposalSaves(), [shared]);
}

export function useProposalSaveState(saves: ProposalSaves, key: string): ProposalSaveState | undefined {
    const read = useCallback(() => saves.state(key), [saves, key]);
    return useSyncExternalStore(saves.subscribe, read, read);
}
