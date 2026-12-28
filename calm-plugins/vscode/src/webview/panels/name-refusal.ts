import { has } from '../transforms/json-text';

/** Why `name` cannot be the new name of an entry of `object`, or undefined when it can. */
export function nameRefusal(name: string, object: object, reserved: readonly string[] = []): string | undefined {
    if (!name) return 'a name cannot be empty';
    if (has(object, name)) return `the name "${name}" is already used`;
    if (reserved.includes(name)) return `the canvas uses the name "${name}" itself`;
    return undefined;
}
