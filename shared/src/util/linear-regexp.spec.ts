import { describe, expect, it } from 'vitest';
import { compileLinearRegExp, createLinearRegExpCompiler } from './linear-regexp';

describe('createLinearRegExpCompiler', () => {
    it('does no more work after an error, and repeats that error', () => {
        const compile = createLinearRegExpCompiler();
        const matches = compile('a');

        expect(matches('cat')).toBe(true);
        expect(() => compile('(?=a)')).toThrow('Cannot use the regular expression "(?=a)"');
        expect(() => compile('a')).toThrow('"(?=a)"');
        expect(() => compile('b')).toThrow('"(?=a)"');
        expect(() => matches('cat')).toThrow('"(?=a)"');
    });

    it('counts the work to compile a repeated expression once', () => {
        const compile = createLinearRegExpCompiler();
        const large = '(a{0,1000})'.repeat(4);

        // Without the cache, these compiles are above the limit.
        for (let i = 0; i < 3000; i++) compile(large);
        expect(compile(large)('a')).toBe(true);
    });

    it('counts the length of an expression that compiles to a small program', () => {
        const compile = createLinearRegExpCompiler();
        const long = (i: number) => `${i}|${'a|'.repeat(50_000)}b`;

        // This fast match uses 96% of the limit, so that the test does not need expressions that are slow to compile.
        compile('^x' + '(a{0,1000})'.repeat(4))('b'.repeat(12_000));

        expect(compile(long(1))('b')).toBe(true);
        expect(() => compile(long(2))).toThrow('need too much work');
    });
});

describe('compileLinearRegExp', () => {
    it.each([
        ['b', ['abc', 'a']],
        ['', ['', 'a']],
        ['^a$', ['a', 'a\n', 'ba']],
        ['^.$', ['a', '.', '\n', '\r', '\u2028', '\u2029', '😀', 'é']],
        ['^\\.$', ['.', 'a']],
        ['^[.]$', ['.', 'a']],
        ['^[\\].]$', [']', '.', 'a']],
        ['^[(?i:]$', ['(', 'i', 'a']],
        ['^\\s$', [' ', '\t', ' ', ' ', '﻿', 'a']],
        ['^[^\\s.]+$', ['ab', 'a b', 'a.b']],
        ['\\bcat\\b', ['a cat', 'cats', 'écat']],
        ['^\\w\\d\\W\\D$', ['a1-b', 'é1-b', 'a1b2']],
        ['^\\p{L}+$', ['é', '1']],
        ['^\\u00e9\\u{1F600}\\/$', ['é😀/', 'é']],
        ['^(?<name>[a-z]{2,3})-(?:x|y)?$', ['ab-', 'abc-x', 'abcd-', 'a-']],
        ['^[a-z0-9]([-a-z0-9]*[a-z0-9])?$', ['a-b', 'a-', '-']],
        ['^a{0}b{0,1}c{10}$', ['cccccccccc', 'bcccccccccc', 'ab', 'c']],
        ['^\\u{0037}[{02}]\\{02\\}$', ['7{{02}', '70{02}', '7{02}']],
    ])('matches the same text as RegExp: %s', (expression, texts) => {
        const expected = new RegExp(expression, 'u');
        const linear = compileLinearRegExp(expression);

        expect(texts.filter((text) => linear.test(text))).toEqual(texts.filter((text) => expected.test(text)));
    });

    it.each([
        '(?=a)', '(?!a)', '(?<=a)', '(?<!a)', '(a)\\1', '(?<n>a)\\k<n>', '(a)(a)(a)(a)(a)(a)(a)(a)(a)(a)\\10',
        '(', '\\A', 'a++', '(?i)a', '(?i:a)', '(?s:.)', '(?m-i:^a)', '^a\\-b$', 'a{1001}', '(a{0,1000}){6}', 'a{02}', 'a{02,}', 'a{1,02}', 'a{02,3}', '^[[:alpha:][x]$', '^[^[:alpha:][x]$',
    ])('refuses %s', (expression) => {
        expect(() => compileLinearRegExp(expression)).toThrow();
    });

    it('refuses an expression that compiles to more than 10,000 instructions', () => {
        const large = '(a{0,1000})'.repeat(4);

        expect(compileLinearRegExp(`${large}(a{0,990})`).test('a')).toBe(true);
        expect(() => compileLinearRegExp(`${large}(a{0,1000})`)).toThrow('the expression is too large');
    });
});
