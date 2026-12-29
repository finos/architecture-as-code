import { describe, expect, it } from 'vitest';
import { parseCALMData } from './calm-parser';
import { flowToCalm, setLastParsedArch } from './calm-editor-transformer';

/**
 * The canvas writes the difference between its drawing before and after an edit, both built against the
 * same file. A write makes that file the next one, so the drawing must build the same against it.
 */
describe('a drawing builds the same against the file that was written from it', () => {
    const lists = [undefined, {}, [], [{}], [{ a: 1 }], [5], [{ direction: 'none' }], [{ a: 1 }, { _style: { routing: 'step' } }]];
    const edits = [{ direction: 'none' }, { direction: 'target-to-source' }, { lineStyle: 'dashed' }, { routing: 'step' }];
    const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id });

    it.each(lists)('relationship metadata %j', (metadata) => {
        for (const edit of edits) {
            const file = {
                nodes: [node('a'), node('b')],
                relationships: [{
                    'unique-id': 'r',
                    'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } },
                    ...(metadata === undefined ? {} : { metadata }),
                }],
            };
            setLastParsedArch(file);
            const { nodes, edges } = parseCALMData(file);
            Object.assign(edges[0]!.data, edit);
            const written = flowToCalm(nodes, edges, {}, []);

            setLastParsedArch(written);

            expect(flowToCalm(nodes, edges, {}, []), JSON.stringify(edit)).toEqual(written);
        }
    });
});
