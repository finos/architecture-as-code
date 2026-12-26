import type { CalmArchitectureSchema } from '@finos/calm-models/types';

function requireShape(condition: unknown, path: string): asserts condition {
    if (!condition) throw new Error(`Invalid input at ${path}`);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function compareIds(left: string, right: string): number {
    return left < right ? -1 : Number(left > right);
}

export function architectureInput(input: unknown): CalmArchitectureSchema {
    requireShape(isRecord(input), 'architecture');
    for (const collection of ['nodes', 'relationships'] as const) {
        const elements = input[collection] ?? [];
        requireShape(Array.isArray(elements), collection);
        for (const [index, element] of elements.entries()) {
            const path = `${collection}[${index}]`;
            requireShape(isRecord(element) && typeof element['unique-id'] === 'string', path);
            requireShape(collection === 'nodes' ? typeof element['node-type'] === 'string'
                : isRecord(element['relationship-type']), `${path}.type`);
            const metadata = element.metadata;
            requireShape(metadata === undefined || isRecord(metadata)
                || (Array.isArray(metadata) && metadata.every(isRecord)), `${path}.metadata`);
            if (element.controls === undefined) continue;
            requireShape(isRecord(element.controls), `${path}.controls`);
            for (const [key, control] of Object.entries(element.controls)) {
                const controlPath = `${path}.controls.${key}`;
                requireShape(isRecord(control) && Array.isArray(control.requirements), controlPath);
                for (const [entryIndex, entry] of control.requirements.entries()) {
                    requireShape(isRecord(entry) && typeof entry['requirement-url'] === 'string'
                        && ((isRecord(entry.config) && entry['config-url'] === undefined)
                            || (entry.config === undefined && typeof entry['config-url'] === 'string')),
                    `${controlPath}.requirements[${entryIndex}]`);
                }
            }
        }
    }
    return input as CalmArchitectureSchema;
}
