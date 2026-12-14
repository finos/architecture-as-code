import { afterEach, describe, expect, it } from 'vitest';
import { setLastParsedArch } from '../../transforms/calm-editor-transformer';
import { validateCanvas } from './validate-canvas';

afterEach(() => setLastParsedArch(null));

describe('validating documents without node and relationship keys', () => {
    it('validates an empty document without requiring a nodes array', () => {
        setLastParsedArch({});
        const result = validateCanvas({ nodes: [], edges: [], documentControls: {}, flows: [], standardNodes: [] });
        expect(result).toContainEqual(expect.objectContaining({
            severity: 'info',
            message: expect.stringContaining('0 node(s)'),
        }));
    });
});

describe('validating controls inherited from a standard node', () => {
    const nodes = [{
        id: 'svc', type: 'service', position: { x: 0, y: 0 },
        data: { calmId: 'svc', calmType: 'service', label: 'Service', description: 'd', metadata: { 'source-standard-node': 'std' } },
    }];
    const standardNodes = [{ id: 'std', controls: { gw: { requirements: [{ 'requirement-url': './gw.json' }] } } }];
    const resolvedRequirements = {
        './gw.json': { identity: { controlId: 'gw', name: 'Gateway', description: '' }, properties: {}, schema: { type: 'object', required: ['gateway'] } },
    };

    it('checks them without adding them to the node', () => {
        const issues = validateCanvas({ nodes, edges: [], documentControls: {}, flows: [], standardNodes, resolvedRequirements });

        expect(issues).toContainEqual(expect.objectContaining({ severity: 'error', nodeId: 'svc', message: expect.stringContaining('gateway') }));
        expect(nodes[0].data).not.toHaveProperty('controls');
    });
});
