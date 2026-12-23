import { describe, expect, it } from 'vitest';
import { changedLines } from './changed-lines';

function apply(before: string, json: string) {
    const { start, end, text } = changedLines(before, json);
    return { result: before.slice(0, start) + text + before.slice(end), replaced: before.slice(start, end), text };
}

describe('changedLines', () => {
    it('replaces only the lines that change', () => {
        const { result, replaced, text } = apply('{\n"a": 1,\n"x": 10,\n"b": 2\n}', '{\n"a": 1,\n"x": 250,\n"b": 2\n}');

        expect(result).toBe('{\n"a": 1,\n"x": 250,\n"b": 2\n}');
        expect([replaced, text]).toEqual(['"x": 10,\n', '"x": 250,\n']);
    });

    it('keeps CRLF line endings and the final newline', () => {
        const { result, replaced } = apply('{\r\n"x": 1\r\n}\r\n', '{\n"x": 2\n}');

        expect(result).toBe('{\r\n"x": 2\r\n}\r\n');
        expect(replaced).toBe('"x": 1\r\n');
    });

    it.each([
        ['{}', '{}'],
        ['', '{\n}'],
        ['{\n}', ''],
        ['{\n"a": 1\n}', '{\n"a": 1,\n"b": 2\n}'],
        ['{\n"a": 1,\n"b": 2\n}', '{\n"a": 1\n}'],
        ['[\n1,\n1\n]', '[\n1,\n1,\n1\n]'],
        ['{"a":1}', '{\n  "a": 1\n}'],
    ])('turns %j into %j', (before, after) => {
        expect(apply(before, after).result).toBe(after);
    });
});
