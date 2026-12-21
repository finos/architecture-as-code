import { beforeEach, describe, expect, it } from 'vitest';
import { flowToCalm, setLastParsedArch, type CalmArchitecture } from './calm-editor-transformer';
import { parseCALMData } from './calm-parser';

const node = (id: string) => ({ 'unique-id': id, 'node-type': 'service', name: id, description: id });
const doc = (relationship: Record<string, unknown>) => ({
    $schema: 'https://calm.finos.org/release/1.4/meta/calm.json',
    nodes: [node('a'), node('b')],
    relationships: [{ 'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } }, ...relationship }],
}) as CalmArchitecture;

const saved = (arch: CalmArchitecture, change?: (data: Record<string, unknown>) => void) => {
    setLastParsedArch(arch);
    const { nodes, edges } = parseCALMData(arch);
    if (change) change(edges[0]!.data as Record<string, unknown>);
    return flowToCalm(nodes, edges).relationships![0]!;
};

describe('the protocol of a relationship through the canvas', () => {
    beforeEach(() => setLastParsedArch(null));

    it.each([false, 0, null, '', 'HTTPS'])('keeps %j as it is', (protocol) => {
        expect(saved(doc({ protocol }))).toHaveProperty('protocol', protocol);
    });

    it('writes no protocol when the file has none', () => {
        expect(saved(doc({}))).not.toHaveProperty('protocol');
    });

    it('removes the protocol only when the user clears it', () => {
        expect(saved(doc({ protocol: 'HTTPS' }), (data) => { data.protocol = undefined; })).not.toHaveProperty('protocol');
    });
});
