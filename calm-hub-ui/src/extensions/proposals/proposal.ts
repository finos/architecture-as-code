import { isWithin } from '../../navigation/destinations.js';

/** Where the extension suggests that the user saves a proposal. With an `id`, a new version of that architecture. */
export interface ProposalTarget {
    namespace: string;
    id?: string;
    baseVersion?: string;
}

/**
 * A CALM document that an extension proposes (#4048), from a form or wizard reply, a chat `proposal` event or a
 * `proposal` block. The UI keeps it in memory only. Nothing is saved until the user confirms a save in the review.
 */
export interface ExtensionProposal {
    label: string;
    resourceType: 'architectures';
    target?: ProposalTarget;
    document: Record<string, unknown>;
}

/** A proposal with the extension that made it. */
export interface ProposalFrom {
    extension: string;
    proposal: ExtensionProposal;
}

export const MAX_LABEL_CHARS = 200;
const NAMESPACE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$/;
/** A numeric id, or the name of an architecture on the name-based API. */
export const PROPOSAL_ID = /^(?:[1-9][0-9]{0,8}|[a-zA-Z][a-zA-Z0-9]*(?:-[a-zA-Z0-9]+)*)$/;
/** The versions that Hub saves: a semantic version, with an optional `-SNAPSHOT`. */
export const PROPOSAL_VERSION = /^(0|[1-9][0-9]*)[-.](0|[1-9][0-9]*)[-.](0|[1-9][0-9]*)(-SNAPSHOT)?$/;
export const NAME = /^[a-zA-Z][a-zA-Z0-9]*(-[a-zA-Z0-9]+)*$/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const only = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every((key) => keys.includes(key));

function isTarget(value: unknown): value is ProposalTarget {
    if (!isObject(value) || !only(value, ['namespace', 'id', 'baseVersion'])) return false;
    if (typeof value.namespace !== 'string' || !NAMESPACE.test(value.namespace)) return false;
    if (value.id !== undefined && (typeof value.id !== 'string' || !PROPOSAL_ID.test(value.id))) return false;
    if (value.baseVersion === undefined) return true;
    return value.id !== undefined && typeof value.baseVersion === 'string' && value.baseVersion !== '' && isWithin(value.baseVersion, 64);
}

/** The same rules as Hub's `ExtensionProposals` and `blocks.schema.json#/$defs/proposal`. Anything else is left out. */
export function parseProposal(value: unknown): ExtensionProposal | undefined {
    if (!isObject(value) || !only(value, ['label', 'resourceType', 'target', 'document'])) return undefined;
    const { label, resourceType, target, document } = value;
    if (typeof label !== 'string' || label.trim() === '' || !isWithin(label, MAX_LABEL_CHARS) || /\p{Cc}/u.test(label)) return undefined;
    if (resourceType !== 'architectures' || !isObject(document)) return undefined;
    if (target !== undefined && !isTarget(target)) return undefined;
    return { label, resourceType, document, ...(target ? { target } : {}) };
}

/** A proposal from the data of a chat `proposal` event. */
export function parseProposalEvent(data: string): ExtensionProposal | undefined {
    try {
        return parseProposal(JSON.parse(data));
    } catch {
        return undefined;
    }
}

/**
 * The version that the review suggests. A snapshot, so that a later proposal can be saved over it: `1.0.0-SNAPSHOT`
 * for a new architecture, and the next minor version of the base for a new version.
 */
export function suggestedVersion(baseVersion?: string): string {
    const match = baseVersion?.match(/^(0|[1-9][0-9]*)[-.](0|[1-9][0-9]*)[-.](0|[1-9][0-9]*)/);
    return match ? `${match[1]}.${Number(match[2]) + 1}.0-SNAPSHOT` : '1.0.0-SNAPSHOT';
}

/** A name for a new architecture, from the label: lower case words joined by dashes. */
export function suggestedName(label: string): string {
    const words = label.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const name = words.join('-').replace(/^[0-9-]+/, '').slice(0, 60).replace(/-+$/, '');
    return NAME.test(name) ? name : 'proposed-architecture';
}
