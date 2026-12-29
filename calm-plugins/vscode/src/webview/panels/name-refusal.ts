import { has } from '../transforms/json-text';

/**
 * Why `name` cannot be the new name of an entry of `object`, or undefined when it can. An assignment to
 * `__proto__` sets the prototype of an object and adds no entry, so the value would be lost.
 */
export function nameRefusal(name: string, object: object, reserved: readonly string[] = [], what = 'name'): string | undefined {
    if (!name.trim()) return `a ${what} cannot be empty`;
    if (name === '__proto__') return `the ${what} "${name}" cannot be used`;
    if (has(object, name)) return `the ${what} "${name}" is already used`;
    if (reserved.includes(name)) return `the canvas uses the ${what} "${name}" itself`;
    return undefined;
}
