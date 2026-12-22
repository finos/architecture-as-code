import { IFunctionResult, RulesetFunctionContext } from '@stoplight/spectral-core';

/**
 * Checks that the input, the container of a composed-of or deployed-in relationship, is not an actor.
 * An actor is a person or a role, so nothing can sit inside it.
 */
export function containerIsNotActor(input: unknown, _: unknown, context: RulesetFunctionContext): IFunctionResult[] {
    if (!input) {
        return [];
    }
    const nodes = (context.document.data as { nodes?: unknown })?.nodes;
    const isActorContainer = Array.isArray(nodes) && nodes.some(
        node => node?.['node-type'] === 'actor' && node['unique-id'] === input
    );

    if (!isActorContainer) {
        return [];
    }
    return [{
        message: `'${input}' is an actor and cannot be the container of a composed-of or deployed-in relationship.`,
        path: [...context.path],
    }];
}
