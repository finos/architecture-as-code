import { createHash } from 'node:crypto';
import catalog from '../fixtures/ccc-rules/core-v2026.11-requirement-index.json' with { type: 'json' };
import type { HubClient } from './hub-client.js';
import { decorator, ruleSetTarget, ruleSetType } from './payload-schemas.js';
import { Problem } from './problem.js';
import { readRuleSet } from './rule-set.js';

export async function loadRuleSet(hub: HubClient, namespace: string, reviewer: string) {
    const [current] = await hub.decorators(namespace, ruleSetTarget, ruleSetType);
    if (!current || current.value.createdBy !== reviewer) {
        throw new Problem(422, 'No current compliance rule set from the configured reviewer');
    }
    const { data } = current.value;
    try {
        const { ruleSet } = readRuleSet(data, catalog);
        const ruleSetHash = createHash('sha256').update(JSON.stringify(data)).digest('hex');
        return { ruleSet, ruleSetHash };
    } catch {
        throw new Problem(422, 'The current compliance rule set is invalid');
    }
}

export function ruleSetDecorator(data: unknown) {
    const { ruleSet } = readRuleSet(data, catalog);
    return decorator(ruleSetType, ruleSet.version, ruleSetTarget, ruleSet, ['rule-set']);
}
