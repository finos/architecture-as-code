import { describe, it, expect } from 'vitest';
import { registerGlobalTemplateHelpers } from './widget-helpers';

describe('Widget Helpers', () => {
    const helpers = registerGlobalTemplateHelpers();

    // Alphabetical order makes helpers easier to find and reduces merge conflicts
    // when multiple contributors add helpers simultaneously.
    it('helpers are defined in alphabetical order', () => {
        const keys = Object.keys(helpers);
        expect(keys).toEqual([...keys].sort());
    });

    describe('eq helper', () => {
        it('returns true for equal values', () => {
            expect(helpers.eq(5, 5)).toBe(true);
            expect(helpers.eq('hello', 'hello')).toBe(true);
            expect(helpers.eq(null, null)).toBe(true);
        });

        it('returns false for unequal values', () => {
            expect(helpers.eq(5, 10)).toBe(false);
            expect(helpers.eq('hello', 'world')).toBe(false);
            expect(helpers.eq(null, undefined)).toBe(false);
        });
    });

    describe('ne helper', () => {
        it('returns false for equal values', () => {
            expect(helpers.ne(5, 5)).toBe(false);
            expect(helpers.ne('hello', 'hello')).toBe(false);
        });

        it('returns true for unequal values', () => {
            expect(helpers.ne(5, 10)).toBe(true);
            expect(helpers.ne('hello', 'world')).toBe(true);
        });
    });

    describe('nodeLabel helper', () => {
        it('returns the mapped name when the id is present in the map', () => {
            expect(helpers.nodeLabel('svc-a', { 'svc-a': 'Service Alpha' })).toBe('Service Alpha');
        });

        it('falls back to the id when the map has no entry for it', () => {
            expect(helpers.nodeLabel('svc-a', { 'svc-b': 'Service Beta' })).toBe('svc-a');
        });

        it('falls back to the id when no map is provided', () => {
            expect(helpers.nodeLabel('svc-a', undefined)).toBe('svc-a');
        });

        it('falls back to the id when the mapped value is not a non-empty string', () => {
            expect(helpers.nodeLabel('svc-a', { 'svc-a': '' })).toBe('svc-a');
            expect(helpers.nodeLabel('svc-a', { 'svc-a': 42 })).toBe('svc-a');
        });

        it('returns an empty string for a non-string id', () => {
            expect(helpers.nodeLabel(undefined, { x: 'X' })).toBe('');
            expect(helpers.nodeLabel(42, { x: 'X' })).toBe('');
        });
    });

    describe('currentTimestamp helper', () => {
        it('returns ISO timestamp string', () => {
            const timestamp = helpers.currentTimestamp();
            expect(timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        });
    });

    describe('currentDate helper', () => {
        it('returns date in YYYY-MM-DD format', () => {
            const date = helpers.currentDate();
            expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        });
    });

    describe('lookup helper', () => {
        it('returns property value for string keys', () => {
            const obj = { name: 'John', age: 30 };
            expect(helpers.lookup(obj, 'name')).toBe('John');
            expect(helpers.lookup(obj, 'age')).toBe(30);
        });

        it('returns property value for numeric keys', () => {
            const arr = ['a', 'b', 'c'];
            expect(helpers.lookup(arr, 0)).toBe('a');
            expect(helpers.lookup(arr, 2)).toBe('c');
        });

        it('returns undefined for non-existent keys', () => {
            const obj = { name: 'John' };
            expect(helpers.lookup(obj, 'missing')).toBeUndefined();
        });

        it('returns undefined for invalid inputs', () => {
            expect(helpers.lookup(null, 'key')).toBeUndefined();
            expect(helpers.lookup({}, null)).toBeUndefined();
            expect(helpers.lookup({}, {})).toBeUndefined();
        });
    });

    describe('json helper', () => {
        it('stringifies objects with proper formatting', () => {
            const obj = { name: 'John', age: 30 };
            const result = helpers.json(obj);
            expect(result).toBe('{\n  "name": "John",\n  "age": 30\n}');
        });

        it('handles arrays', () => {
            const arr = [1, 2, 3];
            const result = helpers.json(arr);
            expect(result).toBe('[\n  1,\n  2,\n  3\n]');
        });

        it('handles primitive values', () => {
            expect(helpers.json('hello')).toBe('"hello"');
            expect(helpers.json(42)).toBe('42');
            expect(helpers.json(true)).toBe('true');
        });
    });

    describe('mermaidInitConfig helper', () => {
        it('returns elk layout config when layoutEngine is "elk"', () => {
            const result = helpers.mermaidInitConfig('elk');
            expect(result).toBe('%%{init: {"layout": "elk", "flowchart": {"htmlLabels": false}}}%%');
        });

        it('returns dagre layout config when layoutEngine is "dagre"', () => {
            const result = helpers.mermaidInitConfig('dagre');
            expect(result).toBe('%%{init: {"layout": "dagre", "flowchart": {"htmlLabels": false}}}%%');
        });

        it('defaults to elk layout for invalid string values', () => {
            const result = helpers.mermaidInitConfig('invalid');
            expect(result).toBe('%%{init: {"layout": "elk", "flowchart": {"htmlLabels": false}}}%%');
        });

        it('defaults to elk layout for non-string inputs', () => {
            expect(helpers.mermaidInitConfig(123)).toBe('%%{init: {"layout": "elk", "flowchart": {"htmlLabels": false}}}%%');
            expect(helpers.mermaidInitConfig(null)).toBe('%%{init: {"layout": "elk", "flowchart": {"htmlLabels": false}}}%%');
            expect(helpers.mermaidInitConfig(undefined)).toBe('%%{init: {"layout": "elk", "flowchart": {"htmlLabels": false}}}%%');
            expect(helpers.mermaidInitConfig({})).toBe('%%{init: {"layout": "elk", "flowchart": {"htmlLabels": false}}}%%');
        });

        it('defaults to elk layout for empty string', () => {
            const result = helpers.mermaidInitConfig('');
            expect(result).toBe('%%{init: {"layout": "elk", "flowchart": {"htmlLabels": false}}}%%');
        });
    });

    describe('mermaidId helper', () => {
        it('returns sanitized identifiers for Mermaid', () => {
            expect(helpers.mermaidId('my-node')).toBe('my-node');
            expect(helpers.mermaidId('service')).toBe('service');
        });

        it('prefixes IDs that are exactly reserved words', () => {
            expect(helpers.mermaidId('end')).toBe('node_end');
            expect(helpers.mermaidId('graph')).toBe('node_graph');
            expect(helpers.mermaidId('subgraph')).toBe('node_subgraph');
            expect(helpers.mermaidId('END')).toBe('node_END');
        });

        it('prefixes IDs that contain reserved words at word boundaries', () => {
            expect(helpers.mermaidId('end-user')).toBe('node_end-user');
            expect(helpers.mermaidId('my-end-service')).toBe('node_my-end-service');
            expect(helpers.mermaidId('graph-node')).toBe('node_graph-node');
            expect(helpers.mermaidId('node-end')).toBe('node_node-end');
        });

        it('does not prefix IDs where reserved word is part of a larger word', () => {
            expect(helpers.mermaidId('endpoint')).toBe('endpoint');
            expect(helpers.mermaidId('backend')).toBe('backend');
            expect(helpers.mermaidId('graphql')).toBe('graphql');
        });

        it('sanitizes special characters', () => {
            expect(helpers.mermaidId('my/node')).toBe('my_node');
            expect(helpers.mermaidId('node with spaces')).toBe('node_with_spaces');
        });

        it('handles non-string input', () => {
            expect(helpers.mermaidId(null)).toBe('node_empty');
            expect(helpers.mermaidId(undefined)).toBe('node_empty');
            expect(helpers.mermaidId(123)).toBe('node_empty');
            expect(helpers.mermaidId('')).toBe('node_empty');
        });
    });

    describe('mermaidQuotedText helper', () => {
        it('preserves parentheses, brackets, braces, pipes, and plain hashes literally', () => {
            expect(helpers.mermaidQuotedText('(RabbitMQ)')).toBe('(RabbitMQ)');
            expect(helpers.mermaidQuotedText('test (with brackets)')).toBe('test (with brackets)');
            expect(helpers.mermaidQuotedText('[array]')).toBe('[array]');
            expect(helpers.mermaidQuotedText('{object}')).toBe('{object}');
            expect(helpers.mermaidQuotedText('A | B')).toBe('A | B');
            expect(helpers.mermaidQuotedText('#tag')).toBe('#tag');
            expect(helpers.mermaidQuotedText('#1')).toBe('#1');
            expect(helpers.mermaidQuotedText('C#;')).toBe('C#;');
        });

        it('breaks Mermaid entity sequences (#word;) with a zero-width space', () => {
            expect(helpers.mermaidQuotedText('Issue #42; user')).toBe('Issue #\u200B42; user');
            expect(helpers.mermaidQuotedText('Ticket #123; system')).toBe('Ticket #\u200B123; system');
            expect(helpers.mermaidQuotedText('#quot;')).toBe('#\u200Bquot;');
        });

        it('prefixes a leading backtick with a zero-width space so it does not open a markdown string', () => {
            expect(helpers.mermaidQuotedText('`code` thing')).toBe('\u200B`code` thing');
            expect(helpers.mermaidQuotedText('`wrapped`')).toBe('\u200B`wrapped`');
            expect(helpers.mermaidQuotedText('mid `code` ok')).toBe('mid `code` ok');
        });

        it('replaces double quotes with apostrophes', () => {
            expect(helpers.mermaidQuotedText('"quoted"')).toBe('\'quoted\'');
        });

        it('returns empty string for non-string input', () => {
            expect(helpers.mermaidQuotedText(null)).toBe('');
            expect(helpers.mermaidQuotedText(undefined)).toBe('');
            expect(helpers.mermaidQuotedText(123)).toBe('');
        });

        it('handles empty string and plain text', () => {
            expect(helpers.mermaidQuotedText('')).toBe('');
            expect(helpers.mermaidQuotedText('simple text')).toBe('simple text');
        });
    });

    // A line break lets text close the ``` fence around a diagram and add raw HTML to the page.
    describe.each(['mermaidText', 'mermaidQuotedText', 'mermaidSequenceText'])('%s line breaks', (name) => {
        it('puts the text on one line', () => {
            expect(helpers[name]('a\nb\r\nc\rd\n\ne')).toBe('a b c d e');
        });
    });

    describe('markdownLink helper', () => {
        it.each(['https://example.com/adr/1', 'HTTP://example.com', 'docs/adr/0001.md', '../adr.md#a:b', '//example.com/a'])(
            'links %s',
            (url) => {
                expect(helpers.markdownLink(url)).toMatch(/^\[.*\]\(.*\)$/);
            }
        );

        it.each(['javascript:alert`1`', 'JavaScript:x', 'data:text/html,x', 'file:///etc/hosts', 'java\nscript:x', ' javascript:x'])(
            'shows %j as text',
            (url) => {
                expect(helpers.markdownLink(url)).not.toMatch(/(?<!\\)\]\(/);
            }
        );

        it('does not let an entity or a bracket change the destination', () => {
            expect(helpers.markdownLink('javascript&#58;x')).toContain('](javascript&amp;#58;x)');
            expect(helpers.markdownLink('https://a/(b)')).toContain('](https://a/%28b%29)');
            expect(helpers.markdownLink('data:x](y)')).toBe('data:x\\]\\(y\\)');
        });

        it('returns an empty string for a value that is not a string', () => {
            expect(helpers.markdownLink({})).toBe('');
        });
    });

    describe('mermaidSequenceText helper', () => {
        it('escapes hash and semicolon without double-escaping', () => {
            expect(helpers.mermaidSequenceText('#tag')).toBe('#35;tag');
            expect(helpers.mermaidSequenceText('a; b')).toBe('a#59; b');
            expect(helpers.mermaidSequenceText('#tag; next')).toBe('#35;tag#59; next');
        });

        it('escapes colons, commas, and angle brackets', () => {
            expect(helpers.mermaidSequenceText('Svc: v2')).toBe('Svc#58; v2');
            expect(helpers.mermaidSequenceText('Payments, EU')).toBe('Payments#44; EU');
            expect(helpers.mermaidSequenceText('A < B > C')).toBe('A #60; B #62; C');
        });

        it('replaces newlines with spaces', () => {
            expect(helpers.mermaidSequenceText('Line 1\nLine 2\r\nLine 3')).toBe('Line 1 Line 2 Line 3');
        });

        it('preserves readable characters valid in sequence diagrams', () => {
            expect(helpers.mermaidSequenceText('Customer\'s Browser')).toBe('Customer\'s Browser');
            expect(helpers.mermaidSequenceText('Identity & Access (v2)')).toBe('Identity & Access (v2)');
            expect(helpers.mermaidSequenceText('Ledger [EU] {prod} | "v1"')).toBe('Ledger [EU] {prod} | "v1"');
        });

        it('returns empty string for non-string input', () => {
            expect(helpers.mermaidSequenceText(null)).toBe('');
            expect(helpers.mermaidSequenceText(undefined)).toBe('');
            expect(helpers.mermaidSequenceText(123)).toBe('');
        });
    });

    describe('mermaidText helper', () => {
        it('escapes parentheses', () => {
            expect(helpers.mermaidText('(RabbitMQ)')).toBe('#40;RabbitMQ#41;');
            expect(helpers.mermaidText('test (value)')).toBe('test #40;value#41;');
        });

        it('escapes brackets', () => {
            expect(helpers.mermaidText('[array]')).toBe('#91;array#93;');
            expect(helpers.mermaidText('{object}')).toBe('#123;object#125;');
        });

        it('escapes pipe character', () => {
            expect(helpers.mermaidText('A | B')).toBe('A #124; B');
        });

        it('escapes hash, semicolon, and quote characters without double-escaping', () => {
            expect(helpers.mermaidText('#tag')).toBe('#35;tag');
            expect(helpers.mermaidText('a; b')).toBe('a#59; b');
            expect(helpers.mermaidText('#tag; next')).toBe('#35;tag#59; next');
            expect(helpers.mermaidText('"quoted"')).toBe('#quot;quoted#quot;');
        });

        it('passes through HTML special characters unchanged', () => {
            expect(helpers.mermaidText('<tag>')).toBe('<tag>');
            expect(helpers.mermaidText('a & b')).toBe('a & b');
            expect(helpers.mermaidText('x > y')).toBe('x > y');
        });

        it('handles multiple special characters', () => {
            expect(helpers.mermaidText('func(a, b) -> [result]')).toBe('func#40;a, b#41; -> #91;result#93;');
        });

        it('returns empty string for non-string input', () => {
            expect(helpers.mermaidText(null)).toBe('');
            expect(helpers.mermaidText(undefined)).toBe('');
            expect(helpers.mermaidText(123)).toBe('');
        });

        it('handles empty string', () => {
            expect(helpers.mermaidText('')).toBe('');
        });

        it('passes through plain text unchanged', () => {
            expect(helpers.mermaidText('simple text')).toBe('simple text');
            expect(helpers.mermaidText('no-special-chars')).toBe('no-special-chars');
        });
    });

    describe('instanceOf helper', () => {
        it('returns true for matching constructor names', () => {
            const obj = new Date();
            expect(helpers.instanceOf(obj, 'Date')).toBe(true);
        });

        it('returns false for non-matching constructor names', () => {
            const obj = new Date();
            expect(helpers.instanceOf(obj, 'Array')).toBe(false);
        });

        it('returns false for invalid inputs', () => {
            expect(helpers.instanceOf(null, 'Date')).toBe(false);
            expect(helpers.instanceOf({}, null)).toBe(false);
            expect(helpers.instanceOf('string', 'String')).toBe(false);
        });
    });

    describe('kebabToTitleCase helper', () => {
        it('converts kebab-case to Title Case', () => {
            expect(helpers.kebabToTitleCase('hello-world')).toBe('Hello World');
            expect(helpers.kebabToTitleCase('api-gateway-service')).toBe('Api Gateway Service');
            expect(helpers.kebabToTitleCase('single')).toBe('Single');
        });

        it('handles empty and invalid inputs', () => {
            expect(helpers.kebabToTitleCase('')).toBe('');
            expect(helpers.kebabToTitleCase(null)).toBe('');
            expect(helpers.kebabToTitleCase(undefined)).toBe('');
            expect(helpers.kebabToTitleCase(123)).toBe('');
        });

        it('handles already capitalized words', () => {
            expect(helpers.kebabToTitleCase('API-Gateway')).toBe('API Gateway');
        });
    });

    describe('linkId helper', () => {
        it('returns sourceId when the item is a copy of another node', () => {
            expect(helpers.linkId({ id: 'ns__in__cluster-a', sourceId: 'ns' })).toBe('ns');
        });

        it('returns id when the item has no sourceId', () => {
            expect(helpers.linkId({ id: 'ns' })).toBe('ns');
        });

        it('returns an empty string for invalid input', () => {
            expect(helpers.linkId(undefined)).toBe('');
            expect(helpers.linkId('ns')).toBe('');
        });
    });

    describe('kebabCase helper', () => {
        it('converts strings to kebab-case', () => {
            expect(helpers.kebabCase('Hello World')).toBe('hello-world');
            expect(helpers.kebabCase('API Gateway Service')).toBe('api-gateway-service');
            expect(helpers.kebabCase('camelCaseString')).toBe('camelcasestring');
        });

        it('handles special characters', () => {
            expect(helpers.kebabCase('Hello & World!')).toBe('hello-world');
            expect(helpers.kebabCase('Test@123#456')).toBe('test-123-456');
        });

        it('handles empty and invalid inputs', () => {
            expect(helpers.kebabCase('')).toBe('');
            expect(helpers.kebabCase(null)).toBe('');
            expect(helpers.kebabCase(undefined)).toBe('');
            expect(helpers.kebabCase(123)).toBe('');
        });

        it('removes leading and trailing dashes', () => {
            expect(helpers.kebabCase('  hello world  ')).toBe('hello-world');
            expect(helpers.kebabCase('---test---')).toBe('test');
        });
    });

    describe('isObject helper', () => {
        it('returns true for plain objects', () => {
            expect(helpers.isObject({})).toBe(true);
            expect(helpers.isObject({ key: 'value' })).toBe(true);
        });

        it('returns false for arrays', () => {
            expect(helpers.isObject([])).toBe(false);
            expect(helpers.isObject([1, 2, 3])).toBe(false);
        });

        it('returns false for null and undefined', () => {
            expect(helpers.isObject(null)).toBe(false);
            expect(helpers.isObject(undefined)).toBe(false);
        });

        it('returns false for primitive values', () => {
            expect(helpers.isObject('string')).toBe(false);
            expect(helpers.isObject(123)).toBe(false);
            expect(helpers.isObject(true)).toBe(false);
        });
    });

    describe('isArray helper', () => {
        it('returns true for arrays', () => {
            expect(helpers.isArray([])).toBe(true);
            expect(helpers.isArray([1, 2, 3])).toBe(true);
        });

        it('returns false for non-arrays', () => {
            expect(helpers.isArray({})).toBe(false);
            expect(helpers.isArray('string')).toBe(false);
            expect(helpers.isArray(null)).toBe(false);
        });
    });

    describe('notEmpty helper', () => {
        it('returns true for non-empty arrays', () => {
            expect(helpers.notEmpty([1, 2, 3])).toBe(true);
            expect(helpers.notEmpty(['a'])).toBe(true);
        });

        it('returns false for empty arrays', () => {
            expect(helpers.notEmpty([])).toBe(false);
        });

        it('returns true for non-empty objects', () => {
            expect(helpers.notEmpty({ key: 'value' })).toBe(true);
        });

        it('returns false for empty objects', () => {
            expect(helpers.notEmpty({})).toBe(false);
        });

        it('handles Maps and Sets', () => {
            expect(helpers.notEmpty(new Map([['key', 'value']]))).toBe(true);
            expect(helpers.notEmpty(new Map())).toBe(false);
            expect(helpers.notEmpty(new Set([1, 2]))).toBe(true);
            expect(helpers.notEmpty(new Set())).toBe(false);
        });

        it('returns true for non-empty strings', () => {
            expect(helpers.notEmpty('hello')).toBe(true);
        });

        it('returns false for empty or whitespace-only strings', () => {
            expect(helpers.notEmpty('')).toBe(false);
            expect(helpers.notEmpty('   ')).toBe(false);
            expect(helpers.notEmpty(' ')).toBe(false); // whitespace-only strings are treated as empty
        });

        it('returns false for null and undefined', () => {
            expect(helpers.notEmpty(null)).toBe(false);
            expect(helpers.notEmpty(undefined)).toBe(false);
        });

        it('returns boolean value for other types', () => {
            expect(helpers.notEmpty(0)).toBe(false);
            expect(helpers.notEmpty(1)).toBe(true);
            expect(helpers.notEmpty(false)).toBe(false);
            expect(helpers.notEmpty(true)).toBe(true);
        });
    });

    describe('or helper', () => {
        it('returns true if any argument is truthy', () => {
            expect(helpers.or(false, true, false)).toBe(true);
            expect(helpers.or(0, '', 'hello')).toBe(true);
            expect(helpers.or(null, undefined, 42)).toBe(true);
        });

        it('returns false if all arguments are falsy', () => {
            expect(helpers.or(false, false, false)).toBe(false);
            expect(helpers.or(0, '', null)).toBe(false);
            expect(helpers.or(undefined, false)).toBe(false);
        });

        it('handles handlebars options parameter', () => {
            const options = { fn: () => 'template' };
            expect(helpers.or(false, false, options)).toBe(false);
            expect(helpers.or(true, false, options)).toBe(true);
        });

        it('handles empty arguments', () => {
            expect(helpers.or()).toBe(false);
        });
    });

    describe('eachInMap helper', () => {
        it('iterates over object properties with primitive values', () => {
            const map = { a: 'value1', b: 'value2' };
            const mockOptions = {
                fn: (context: unknown) => {
                    const ctx = context as Record<string, unknown>;
                    return `${ctx.key}:${ctx.key === 'a' ? 'value1' : 'value2'};`;
                }
            };

            const result = helpers.eachInMap(map, mockOptions);
            expect(result).toContain('a:value1;');
            expect(result).toContain('b:value2;');
        });

        it('passes key with object values', () => {
            const map = { user1: { name: 'John' }, user2: { name: 'Jane' } };
            const mockOptions = {
                fn: (context: unknown) => {
                    const ctx = context as Record<string, unknown>;
                    return `${ctx.key}:${ctx.name};`;
                }
            };

            const result = helpers.eachInMap(map, mockOptions);
            expect(result).toContain('user1:John;');
            expect(result).toContain('user2:Jane;');
        });

        it('handles non-object values', () => {
            const map = { count: 5, flag: true };
            const mockOptions = {
                fn: (context: unknown) => {
                    const ctx = context as Record<string, unknown>;
                    return `${ctx.key};`;
                }
            };

            const result = helpers.eachInMap(map, mockOptions);
            expect(result).toContain('count;');
            expect(result).toContain('flag;');
        });

        it('returns empty string for invalid inputs', () => {
            expect(helpers.eachInMap(null, {})).toBe('');
            expect(helpers.eachInMap({}, null)).toBe('');
            expect(helpers.eachInMap({}, { notAFunction: true })).toBe('');
        });
    });
});
