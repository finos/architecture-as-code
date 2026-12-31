import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge, Node } from 'reactflow';
import { CALM_SCHEMAS } from '../../core/calm-schemas';
import { schemaErrors } from '../../core/validation';
import { createPaletteNodeFromDrop } from '../canvas/node-drop';
import { newControl } from '../panels/control-metadata';
import { instantiateFromPattern } from '../panels/pattern-instantiation';
import { flowToCalm, setLastParsedArch, type CalmArchitecture } from './calm-editor-transformer';
import { parseCALMData } from './calm-parser';
import { makeContainment } from '../utils/containment';

const releases = [...CALM_SCHEMAS.keys()];
const position = { x: 0, y: 0 };
import { asContainer, keepEmptied } from './canvas-edits';
import { applyDrop, planDrop } from '../utils/drag-drop';

const node = (id: string, isContainer = false): Node =>
    createPaletteNodeFromDrop({ nodeType: isContainer ? 'system' : 'service', nodeLabel: id, isContainer, position, id });
const withData = (n: Node, data: Record<string, unknown>): Node => ({ ...n, data: { ...n.data, ...data } });
const edge = (data: Record<string, unknown> = {}): Edge =>
    ({ id: 'r', source: 'a', target: 'b', data: { calmVariant: 'connects', description: '', ...data } });

function errorsIn(arch: unknown, release: string): string[] {
    const $schema = `https://calm.finos.org/release/${release}/meta/calm.json`;
    return schemaErrors({ ...(arch as CalmArchitecture), $schema } as never);
}

/** One empty container dropped into another */
function nested(): Node[] {
    const nodes = [{ ...node('c', true), position: { x: 0, y: 0 } }, { ...node('b', true), position: { x: 900, y: 900 } }];
    return applyDrop(planDrop(['b'], { x: 1, y: 1 }, nodes, false), nodes, []).nodes;
}

describe.each(releases)('canvas output against CALM %s', (release) => {
    beforeEach(() => setLastParsedArch(null));

    const actions: [string, () => unknown][] = [
        ['adds a node', () => flowToCalm([node('a')], [])],
        ['adds an empty container', () => flowToCalm([node('c', true)], [])],
        ['puts a node in a container', () => flowToCalm([node('c', true), { ...node('a'), parentId: 'c' }], [])],
        ['makes a node part of its container', () =>
            flowToCalm([node('c', true), { ...withData(node('a'), { membershipChoice: { c: 'composed-of' } }), parentId: 'c' }], [])],
        ['makes a node a container by dropping another node on it', () =>
            flowToCalm(makeContainment('b', 'a', [node('b'), node('a')]), [])],
        ['empties a container', () => flowToCalm(keepEmptied(
            [node('c', true), { ...node('a'), parentId: 'c' }], [node('c', true), node('a')]), [])],
        ['makes a node an empty container', () => flowToCalm([asContainer(node('a'), true)], [])],
        ['nests a container', () => flowToCalm(nested(), [])],
        ['connects two nodes', () => flowToCalm([node('a'), node('b')], [edge()])],
        ['changes a relationship to interacts', () => flowToCalm([node('a'), node('b')], [edge({ calmVariant: 'interacts' })])],
        ['chooses the interfaces of a relationship', () => flowToCalm(
            [withData(node('a'), { interfaces: [{ 'unique-id': 'i' }] }), node('b')],
            [edge({ sourceEnd: { node: 'a', interfaces: ['i'] } })])],
        ['adds an interface', () => flowToCalm([withData(node('a'), { interfaces: [{ 'unique-id': 'i' }] })], [])],
        ['adds a control', () => flowToCalm([withData(node('a'), { controls: { c: newControl() } })], [])],
        ['adds a control to a Hub node', () =>
            flowToCalm([withData(node('a'), { controls: { c: newControl() }, 'definition-id': 'std' })], [])],
        ['adds a document control', () => flowToCalm([node('a')], [], { c: newControl() })],
        ['applies a pattern that leaves a relationship type open', () => instantiateFromPattern({
            properties: { relationships: { prefixItems: [{ properties: { 'unique-id': { const: 'r' } } }] } },
        })],
    ];

    it.each(actions)('%s', (_, act) => {
        expect(errorsIn(act(), release)).toEqual([]);
    });
});

describe('the nested containers of the output checks', () => {
    it('are nested', () => {
        expect(flowToCalm(nested(), []).relationships).toHaveLength(1);
    });
});

describe('a container with no members', () => {
    beforeEach(() => setLastParsedArch(null));

    const reload = (arch: CalmArchitecture) => {
        setLastParsedArch(arch);
        return parseCALMData(arch);
    };

    it('stays a container of the same type after a reload, with no relationship', () => {
        const container = withData(node('c', true), { containmentType: 'composed-of' });
        const written = flowToCalm([container], []);
        expect(written.relationships).toEqual([]);

        const [reloaded] = reload(written).nodes;
        expect(reloaded).toMatchObject({ type: 'container', data: { containmentType: 'composed-of' } });
    });

    it('loses its relationship when the last member leaves', () => {
        const arch = flowToCalm([node('c', true), { ...node('a'), parentId: 'c' }], []);
        const { nodes } = reload(arch);

        const written = flowToCalm(nodes.map(({ parentId: _, ...n }) => n), []);

        expect(written.relationships).toEqual([]);
        expect(reload(written).nodes.find((n) => n.id === 'c')!.type).toBe('container');
    });

    it('has no record in the layout once it has a member', () => {
        const written = flowToCalm([node('c', true), { ...node('a'), parentId: 'c' }], []);
        expect((written.metadata as { _layout: Record<string, object> })._layout.c).not.toHaveProperty('container');
    });
});
