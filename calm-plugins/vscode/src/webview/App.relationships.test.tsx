// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Node, Edge, Connection } from 'reactflow';

// The canvas is drawn by ReactFlow, which needs a real layout. Capture its props instead.
type FlowProps = {
    nodes: Node[];
    edges: Edge[];
    onConnect: (connection: Connection) => void;
    onEdgeClick: (event: unknown, edge: Edge) => void;
    onEdgeUpdate: (edge: Edge, connection: Connection) => void;
};
let flow: FlowProps;
vi.mock('reactflow', async () => {
    const actual = await vi.importActual<typeof import('reactflow')>('reactflow');
    return {
        ...actual,
        __esModule: true,
        default: (props: FlowProps) => {
            flow = props;
            return null;
        },
        Background: () => null,
        Controls: () => null,
        MiniMap: () => null,
        useReactFlow: () => ({
            getNodes: () => flow?.nodes ?? [],
            getEdges: () => flow?.edges ?? [],
            screenToFlowPosition: (p: { x: number; y: number }) => p,
            fitView: () => undefined,
        }),
    };
});
vi.mock('html-to-image', () => ({ toSvg: vi.fn() }));

const posted: { type: string; json?: string }[] = [];
vi.stubGlobal('acquireVsCodeApi', () => ({
    postMessage: (m: { type: string }) => posted.push(m),
    getState: () => undefined,
    setState: () => undefined,
}));

const { App } = await import('./App');

const node = (id: string, type = 'service', interfaces?: string[]) => ({
    'unique-id': id, 'node-type': type, name: id, description: id,
    ...(interfaces ? { interfaces: interfaces.map((i) => ({ 'unique-id': i })) } : {}),
});
const connects = (id: string, source: string, destination: string, extra: object = {}, interfaces?: string[]) => ({
    'unique-id': id,
    'relationship-type': {
        connects: { source: { node: source }, destination: { node: destination, ...(interfaces ? { interfaces } : {}) } },
    },
    ...extra,
});
const interacts = (id: string, actor: string, nodes: string[], extra: object = {}) =>
    ({ 'unique-id': id, 'relationship-type': { interacts: { actor, nodes } }, ...extra });
const nodes = [node('user', 'actor'), node('admin', 'actor'), node('web'), node('api', 'service', ['https', 'grpc'])];

let root: Root;
const open = (arch: object) => {
    (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = JSON.stringify(arch);
    const el = document.createElement('div');
    document.body.appendChild(el);
    act(() => {
        root = createRoot(el);
        root.render(<App />);
    });
    act(() => vi.runAllTimers());
    posted.length = 0;
};
const run = (change: () => void) => {
    act(change);
    act(() => vi.runAllTimers());
};
const lastSave = () => JSON.parse(posted.filter((m) => m.type === 'canvasChanged').at(-1)!.json!);
const relationships = () => lastSave().relationships as Record<string, any>[];
const line = (target: string) => flow.edges.find((e) => e.target === target)!;
const connect = (source: string, target: string) =>
    run(() => flow.onConnect({ source, target, sourceHandle: null, targetHandle: null }));
const move = (edge: Edge, change: Partial<Connection>) => run(() => flow.onEdgeUpdate(edge, {
    source: edge.source, target: edge.target,
    sourceHandle: edge.sourceHandle ?? null, targetHandle: edge.targetHandle ?? null, ...change,
}));
const select = (edge: Edge) => run(() => flow.onEdgeClick({}, edge));
const setType = (type: string) => run(() => {
    const field = [...document.querySelectorAll('select')].find((s) => s.querySelector('option[value="interacts"]'))!;
    field.value = type;
    field.dispatchEvent(new Event('change', { bubbles: true }));
});
const dialog = () => document.querySelector('[role="dialog"]');
const press = (label: string) => run(() =>
    [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === label)!.click());
const choose = (label: string) => run(() =>
    [...dialog()!.querySelectorAll('label')].find((l) => l.textContent === label)!.querySelector('input')!.click());
const tick = (id: string) => run(() =>
    [...document.querySelectorAll('label')].find((l) => l.textContent === id)!.querySelector('input')!.click());

beforeEach(() => {
    vi.useFakeTimers();
    posted.length = 0;
});
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    vi.useRealTimers();
});

describe('App: change the type of a line', () => {
    const two = { nodes, relationships: [interacts('r', 'user', ['web', 'api'], { description: 'uses' })] };

    it('gives the line that leaves an interacts its own id', () => {
        open(two);
        select(line('web'));
        setType('connects');

        const [kept, added] = relationships();
        expect(kept).toEqual(interacts('r', 'user', ['api'], { description: 'uses' }));
        expect(added!['unique-id']).toMatch(/^rel-[0-9-]+$/);
        expect(added!['relationship-type'].connects).toEqual({ source: { node: 'user' }, destination: { node: 'web' } });
        expect(added!.description).toBe('uses');
    });

    it('keeps the ids unique when every line leaves, and the last keeps the original', () => {
        open(two);
        select(line('web'));
        setType('connects');
        select(line('api'));
        setType('connects');

        const ids = relationships().map((r) => r['unique-id']);
        expect(new Set(ids).size).toBe(2);
        expect(ids).toContain('r');
    });

    it('gives the two relationships different ids when the file has none', () => {
        const unnamed = interacts('x', 'user', ['web', 'api']) as Record<string, unknown>;
        delete unnamed['unique-id'];
        open({ nodes, relationships: [unnamed] });
        select(line('web'));
        setType('connects');

        const ids = relationships().map((r) => r['unique-id']);
        expect(ids).toHaveLength(2);
        expect(new Set(ids).size).toBe(2);
    });

    it('asks before it removes interfaces, and keeps them on Cancel', () => {
        open({ nodes, relationships: [connects('c', 'web', 'api', {}, ['https'])] });
        select(line('api'));
        setType('interacts');
        expect(dialog()!.textContent).toContain('Destination: https');

        press('Cancel');
        expect(dialog()).toBeNull();
        expect(posted.filter((m) => m.type === 'canvasChanged')).toHaveLength(0);
        expect(line('api').data.calmVariant).toBe('connects');

        setType('interacts');
        press('Remove and change');
        expect(relationships()).toEqual([interacts('c', 'web', ['api'])]);
    });

    it('closes the question when its line changes', () => {
        open({ nodes, relationships: [connects('c', 'web', 'api', {}, ['https'])] });
        select(line('api'));
        setType('interacts');
        move(line('api'), { target: 'user' });

        expect(dialog()).toBeNull();
        expect(relationships()).toEqual([connects('c', 'web', 'user', { metadata: { _style: { 'source-handle': 'bottom', 'target-handle': 'top' } } })]);
    });

    it('offers to swap the ends so that the actor is the actor', () => {
        open({ nodes, relationships: [connects('c', 'web', 'user')] });
        select(line('user'));
        setType('interacts');
        press('Change');

        expect(relationships()).toEqual([interacts('c', 'user', ['web'])]);
    });

    const flowsOn = (direction?: string) => [{
        'unique-id': 'f', name: 'f', description: 'f',
        transitions: [{ 'relationship-unique-id': 'c', 'sequence-number': 1, description: 't', ...(direction ? { direction } : {}) }],
    }];

    it.each([
        [undefined, 'destination-to-source'],
        ['source-to-destination', 'destination-to-source'],
        ['destination-to-source', 'source-to-destination'],
    ])('reverses a flow with direction %s when the ends are swapped', (before, after) => {
        open({ nodes, relationships: [connects('c', 'web', 'user')], flows: flowsOn(before) });
        select(line('user'));
        setType('interacts');
        press('Change');

        expect(lastSave().flows).toEqual(flowsOn(after));
    });

    it('reverses a flow that also moves to the relationship that it joins', () => {
        open({ nodes, relationships: [interacts('r', 'user', ['api']), connects('c', 'web', 'user')], flows: flowsOn() });
        select(line('user'));
        setType('interacts');
        choose('Add to r');
        press('Change');

        expect(lastSave().flows[0].transitions[0]).toMatchObject({ 'relationship-unique-id': 'r', direction: 'destination-to-source' });
    });

    it('copies the other fields to the relationship of a line that leaves', () => {
        open({ nodes, relationships: [interacts('r', 'user', ['web', 'api'], { 'x-owner': 'me' })] });
        select(line('web'));
        setType('connects');
        expect(relationships().map((r) => r['x-owner'])).toEqual(['me', 'me']);

        // A later write keeps them
        select(line('web'));
        setType('interacts');
        press('Change');
        expect(relationships().map((r) => r['x-owner'])).toEqual(['me', 'me']);
    });

    it('keeps the direction when the swap is declined', () => {
        open({ nodes, relationships: [connects('c', 'web', 'user')] });
        select(line('user'));
        setType('interacts');
        choose('Swap the ends, so that user is the actor');
        press('Change');

        expect(relationships()).toEqual([interacts('c', 'web', ['user'])]);
    });

    it('combines with the interacts of the actor, and moves its flows', () => {
        open({
            nodes,
            relationships: [interacts('r', 'user', ['web'], { description: 'uses' }), connects('c', 'user', 'api', { description: 'calls' })],
            flows: [{ 'unique-id': 'f', name: 'f', description: 'f', transitions: [{ 'relationship-unique-id': 'c', 'sequence-number': 1, description: 't' }] }],
        });
        select(line('api'));
        setType('interacts');
        choose('Add to uses (r)');
        expect(dialog()!.textContent).toContain('loses its description');
        press('Change');

        expect(relationships()).toEqual([interacts('r', 'user', ['web', 'api'], { description: 'uses' })]);
        expect(lastSave().flows[0].transitions[0]['relationship-unique-id']).toBe('r');
    });

    it('keeps them separate by default', () => {
        open({ nodes, relationships: [interacts('r', 'user', ['web']), connects('c', 'user', 'api')] });
        select(line('api'));
        setType('interacts');
        press('Change');

        expect(relationships()).toEqual([interacts('r', 'user', ['web']), interacts('c', 'user', ['api'])]);
    });
});

describe('App: review cases', () => {
    const layout = () => run(() =>
        [...document.querySelectorAll('button')].find((b) => b.textContent!.includes('Layout'))!.click());

    it('keeps the copied fields after Layout', () => {
        open({ nodes, relationships: [interacts('r', 'user', ['web', 'api'], { 'x-owner': 'me' })] });
        select(line('web'));
        setType('connects');
        layout();

        expect(relationships().map((r) => r['x-owner'])).toEqual(['me', 'me']);
    });

    it('names the custom fields that a combine removes', () => {
        open({ nodes, relationships: [
            interacts('r', 'user', ['web'], { 'x-same': 1 }),
            connects('c', 'user', 'api', { 'x-owner': 'me', 'x-same': 1 }),
        ] });
        select(line('api'));
        setType('interacts');
        choose('Add to r');

        expect(dialog()!.textContent).toContain('This line loses its x-owner.');
    });

    it('does not offer a relationship with no unique-id', () => {
        const unnamed = interacts('x', 'user', ['web']) as Record<string, unknown>;
        delete unnamed['unique-id'];
        open({ nodes, relationships: [unnamed] });
        connect('user', 'api');

        expect(dialog()).toBeNull();
    });

    it('tells apart relationships with one description', () => {
        const same = { description: 'uses' };
        open({ nodes, relationships: [interacts('r1', 'user', ['web'], same), interacts('r2', 'user', ['admin'], same)] });
        connect('user', 'api');

        expect(dialog()!.textContent).toContain('Add to uses (r1)');
        expect(dialog()!.textContent).toContain('Add to uses (r2)');
    });

    it('draws no line from an actor to itself', () => {
        open({ nodes, relationships: [interacts('r', 'user', ['web'])] });
        connect('user', 'user');

        expect(flow.edges).toHaveLength(1);
        expect(dialog()).toBeNull();
        expect(posted.filter((m) => m.type === 'canvasChanged')).toHaveLength(0);
    });

    it('does not change a line from a node to itself to interacts', () => {
        open({ nodes, relationships: [connects('c', 'user', 'user')] });
        select(line('user'));
        const option = document.querySelector<HTMLOptionElement>('option[value="interacts"]')!;
        expect(option.disabled).toBe(true);
        setType('interacts');

        expect(line('user').data.calmVariant).toBe('connects');
        expect(posted.filter((m) => m.type === 'canvasChanged')).toHaveLength(0);
    });
});

describe('App: interfaces of a connects', () => {
    it('adds and removes them', () => {
        open({ nodes, relationships: [connects('c', 'web', 'api')] });
        select(line('api'));
        tick('grpc');
        expect(relationships()).toEqual([connects('c', 'web', 'api', {}, ['grpc'])]);

        tick('grpc');
        expect(relationships()).toEqual([connects('c', 'web', 'api')]);
    });

    it('drops them when the end moves to another node', () => {
        open({ nodes, relationships: [connects('c', 'web', 'api', {}, ['https'])] });
        move(line('api'), { target: 'user' });

        expect(relationships()).toEqual([connects('c', 'web', 'user', { metadata: { _style: { 'source-handle': 'bottom', 'target-handle': 'top' } } })]);
    });
});

describe('App: a new line', () => {
    it('is interacts from an actor', () => {
        open({ nodes, relationships: [] });
        connect('user', 'web');

        expect(dialog()).toBeNull();
        expect(relationships()[0]!['relationship-type']).toEqual({ interacts: { actor: 'user', nodes: ['web'] } });
    });

    it('can join the interacts of the actor', () => {
        open({ nodes, relationships: [interacts('r', 'user', ['web'])] });
        connect('user', 'api');
        choose('Add to r');
        press('OK');

        expect(relationships()).toEqual([interacts('r', 'user', ['web', 'api'])]);
    });

    it('to an actor stays connects unless the offer is taken', () => {
        open({ nodes, relationships: [] });
        connect('web', 'user');
        press('Keep connects');
        expect(relationships()[0]!['relationship-type'].connects).toBeDefined();

        connect('api', 'admin');
        press('Make interacts');
        expect(relationships()[1]!['relationship-type']).toEqual({ interacts: { actor: 'admin', nodes: ['api'] } });
    });
});

describe('App: reconnect an interacts line', () => {
    const two = { nodes, relationships: [interacts('r', 'user', ['web', 'api'])] };

    it('moves every line when the actor end of one moves', () => {
        open(two);
        move(line('api'), { source: 'admin' });

        expect(relationships()).toEqual([interacts('r', 'admin', ['web', 'api'], { metadata: { _style: { 'source-handle': 'bottom' } } })]);
        expect(flow.edges.map((e) => e.source)).toEqual(['admin', 'admin']);
    });

    it.each([
        ['the actor end onto a target', { source: 'web' }],
        ['the actor end onto its own target', { source: 'api' }],
        ['a target end onto the actor', { target: 'user' }],
    ])('refuses to move %s', (_, change) => {
        open(two);
        move(line('api'), change);

        expect(flow.edges.map((e) => [e.source, e.target])).toEqual([['user', 'web'], ['user', 'api']]);
        expect(posted.filter((m) => m.type === 'canvasChanged')).toHaveLength(0);
    });

    it('refuses a target that the relationship already has', () => {
        open(two);
        move(line('api'), { target: 'web' });

        expect(flow.edges.map((e) => e.target)).toEqual(['web', 'api']);
        expect(posted.filter((m) => m.type === 'canvasChanged')).toHaveLength(0);
    });
});
