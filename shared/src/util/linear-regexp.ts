import { RE2JS } from 're2js';
import { getErrorMessage } from '../error-utils';

// The time for a match is the text length times the program size, so a pattern with large repeats is still slow.
const MAX_PROGRAM_SIZE = 10_000;

// An estimate for all matches together: the program size times the text length. The slowest expressions take some seconds.
const MAX_WORK = 1e8;

// The work to compile an expression, in the same unit: a fixed part, and a part for each character and instruction.
const COMPILE_WORK = 1000;
const COMPILE_WORK_PER_CHARACTER = 30;
const COMPILE_WORK_PER_INSTRUCTION = 10;

// re2js keeps up to 8 MB of matching state for each compiled expression.
const MAX_CACHED = 16;

// An escape, a character class, the start of a group with modifiers, or a repeat count that starts with 0.
const TOKENS = /\\[upP]\{[^}]*\}|\\[^]|\[(?:\\[^]|[^\\\]])*(?:\]|$)|\(\?[a-z-]+:|\{(?:\d+,)?0\d[\d,]*\}/g;

export type LinearRegExpCompiler = (expression: string) => (text: string) => boolean;

/**
 * Returns a compiler with one limit for the work of all its expressions. Use one compiler for each run of a command,
 * because a document can hold many expressions and texts that are each below a limit.
 */
export function createLinearRegExpCompiler(): LinearRegExpCompiler {
    const cache = new Map<string, RE2JS>();
    let work = 0;
    let failure: Error | undefined;

    const addWork = (amount: number) => {
        if (failure) throw failure;
        work += amount;
        if (work > MAX_WORK) {
            failure = new Error('The regular expressions need too much work to match');
            throw failure;
        }
    };

    const compile = (expression: string) => {
        addWork(COMPILE_WORK + expression.length * COMPILE_WORK_PER_CHARACTER);
        let regex: RE2JS;
        try {
            regex = compileLinearRegExp(expression);
        } catch (err) {
            failure = new Error(`Cannot use the regular expression ${JSON.stringify(expression)}: ${getErrorMessage(err)}`, { cause: err });
            throw failure;
        }
        addWork(regex.programSize() * COMPILE_WORK_PER_INSTRUCTION);
        if (cache.size === MAX_CACHED) cache.clear();
        cache.set(expression, regex);
        return regex;
    };

    return (expression) => {
        // With Promise.all, the other items continue after an error in one of them. They must not do more work.
        if (failure) throw failure;
        const regex = cache.get(expression) ?? compile(expression);
        const size = regex.programSize();
        return (text) => {
            addWork(size * (text.length + 1));
            return regex.test(text);
        };
    };
}

/**
 * Compiles a regular expression that comes from a document, which can be slow on purpose. RE2 matches in linear
 * time, but does not support all of ECMA-262. This throws for an expression that would not mean the same in RE2.
 */
export function compileLinearRegExp(expression: string): RE2JS {
    // JSON Schema expressions are Unicode expressions. This refuses what only RE2 accepts, such as \A.
    const ecmaExpression = new RegExp(expression, 'u');
    for (const token of expression.match(TOKENS) ?? []) {
        if (/^\\[1-9]/.test(token)) throw new Error('back references are not supported');
        if (token.startsWith('(')) throw new Error(`modifiers are not supported: ${token}`);
        // re2js reads this count as text.
        if (token.startsWith('{')) throw new Error(`a repeat count that starts with 0 is not supported: ${token}`);
        // RE2 reads [:alpha:] in a character class as a POSIX class.
        if (token.includes('[:', 1)) throw new Error(`[: is not supported in a character class: ${token}`);
    }
    const compiled = RE2JS.compile(RE2JS.translateRegExp(ecmaExpression));
    if (compiled.programSize() > MAX_PROGRAM_SIZE) throw new Error('the expression is too large');
    return compiled;
}
