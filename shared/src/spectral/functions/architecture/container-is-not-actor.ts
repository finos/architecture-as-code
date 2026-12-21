import { JSONPath } from 'jsonpath-plus';
import { IFunctionResult, RulesetFunctionContext } from '@stoplight/spectral-core';

/**
 * Checks that the input, the container of a composed-of or deployed-in relationship, is not an actor.
 * An actor is a person or a role, so nothing can sit inside it.
 */
export function containerIsNotActor(input: unknown, _: unknown, context: RulesetFunctionContext): IFunctionResult[] {
    if (!input) {
        return [];
    }
    const actorIds = JSONPath({
        path: '$.nodes[?(@["node-type"] === "actor")]["unique-id"]',
        json: context.document.data as object,
    });

    if (!actorIds.includes(input)) {
        return [];
    }
    return [{
        message: `'${input}' is an actor and cannot be the container of a composed-of or deployed-in relationship.`,
        path: [...context.path],
    }];
}
