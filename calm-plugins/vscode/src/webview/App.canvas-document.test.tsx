// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Edge, Node, NodeChange } from 'reactflow';

type FlowProps = {
    nodes: Node[];
    edges: Edge[];
    onNodesChange: (changes: NodeChange[]) => void;
    onNodesDelete: (nodes: Node[]) => void;
    onNodeClick: (event: unknown, node: Node) => void;
    onEdgeClick: (event: unknown, edge: Edge) => void;
    onNodeDragStop: (event: unknown, node: Node, dragged: Node[]) => void;
};
let flow: FlowProps;
// ReactFlow also gives the nodes that are dragged
const dragging = (callback: FlowProps['onNodeDragStop']) => (event: unknown, node: Node) => callback(event, node, [node]);
vi.mock('reactflow', async () => {
    const actual = await vi.importActual<typeof import('reactflow')>('reactflow');
    return {
        ...actual,
        __esModule: true,
        default: (props: FlowProps) => { flow = props; return null; },
        Background: () => null,
        Controls: () => null,
        MiniMap: () => null,
        useReactFlow: () => ({ getNodes: () => flow?.nodes ?? [], screenToFlowPosition: (p: unknown) => p, fitView: vi.fn() }),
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
const { useCanvasStore } = await import('./stores/canvas-store');
const { openPatternPicker } = await import('./features/patterns/commands');

const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id });
const deployedIn = (members: string[]) => ({
    'unique-id': 'r1', description: 'old', 'relationship-type': { 'deployed-in': { container: 'cluster', nodes: members } },
});
const at = (x: number) => ({ x, y: 0 });
const cluster = (members: string[], others: string[] = []) => ({
    nodes: ['cluster', ...members, ...others].map(node),
    relationships: [deployedIn(members)],
    metadata: { _layout: Object.fromEntries([['cluster', at(0)], ...members.map((id, i) => [id, at(20 + i * 150)]), ...others.map((id) => [id, at(900)])]) },
});
const pattern = {
    id: 'web', name: 'Web pattern', description: '', category: '',
    schema: { properties: { nodes: { prefixItems: [{ properties: { 'unique-id': { const: 'web' }, 'node-type': { const: 'system' }, name: { const: 'Web' }, description: { const: 'Web' } } }] } } },
};

let root: Root;
const send = (data: unknown) => act(() => { window.dispatchEvent(new MessageEvent('message', { data })); });
const settle = () => act(() => vi.runAllTimersAsync());
const saves = () => posted.filter((m) => m.type === 'canvasChanged');
const saved = () => JSON.parse(saves().pop()!.json!);
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(label))!;
const drawing = (id: string) => flow.nodes.find((n) => n.id === id)!;
const undo = async () => {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })); });
    await settle();
};
const open = async (arch: object) => {
    (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = JSON.stringify(arch, null, 2);
    const el = document.body.appendChild(document.createElement('div'));
    act(() => { root = createRoot(el); root.render(<App />); });
    await settle();
    posted.length = 0;
};
const changeMembership = async (id: string) => {
    act(() => flow.onNodeClick({}, drawing(id)));
    const select = [...document.querySelectorAll('select')].find((s) => s.value === 'deployed-in')!;
    act(() => {
        select.value = 'composed-of';
        select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
};
const layout = async () => {
    act(() => button('→ Layout').click());
    await settle();
};
const rename = async (id: string, name: string) => {
    act(() => flow.onNodeClick({}, drawing(id)));
    const field = document.querySelector<HTMLInputElement>('input[type="text"]:not([placeholder]):not([aria-label])')!;
    act(() => {
        field.focus();
        field.value = name;
        field.blur();
    });
    await settle();
};
const members = (type: 'deployed-in' | 'composed-of') => saved().relationships
    .filter((r: any) => r['relationship-type'][type])
    .map((r: any) => r['relationship-type'][type].nodes);

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    useCanvasStore.setState({ loadedPatterns: [] });
    vi.useRealTimers();
});

describe('App: the unique-id of an interface is changed (#4291)', () => {
    const owner = (id: string, own: string) => ({ ...node(id), interfaces: [{ 'unique-id': own }] });
    const connects = (id: string, source: string, sourceId: string, destination: string, destinationId: string) => ({
        'unique-id': id, 'relationship-type': { connects: { source: { node: source, interfaces: [sourceId] }, destination: { node: destination, interfaces: [destinationId] } } },
    });
    const ends = () => saved().relationships.map((r: any) => [r['relationship-type'].connects.source.interfaces, r['relationship-type'].connects.destination.interfaces]);

    it('changes each line that uses it, in one undo step', async () => {
        const arch = {
            nodes: [owner('a', 'ia'), owner('b', 'ib')],
            relationships: [connects('out', 'a', 'ia', 'b', 'ib'), connects('back', 'b', 'ib', 'a', 'ia')],
        };
        await open(arch);
        act(() => flow.onNodeClick({}, drawing('a')));
        act(() => [...document.querySelectorAll('span')].find((s) => s.textContent === 'ia')!.click());
        const field = [...document.querySelectorAll('input')].find((i) => i.value === 'ia')!;
        act(() => {
            field.focus();
            field.value = 'new';
            field.blur();
        });
        await settle();

        expect(saved().nodes[0].interfaces).toEqual([{ 'unique-id': 'new' }]);
        expect(ends()).toEqual([[['new'], ['ib']], [['ib'], ['new']]]);

        await undo();
        expect(saved()).toEqual(arch);
    });
});

describe('App: the unique-id of a node or relationship is changed (#4340)', () => {
    const arch = () => ({
        nodes: [node('a'), node('b')],
        relationships: [{ 'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } } }],
        flows: [{ 'unique-id': 'f', name: 'f', description: 'f', transitions: [{ 'relationship-unique-id': 'r', 'sequence-number': 1, description: 'd' }] }],
        metadata: { _layout: { a: at(0), b: at(400) } },
    });
    const idField = () => document.querySelector<HTMLInputElement>('input[aria-label="unique-id"]')!;
    const changeId = async (value: string) => {
        const field = idField();
        act(() => {
            field.focus();
            field.value = value;
            field.blur();
        });
        await settle();
    };

    it('changes a node and its references in one undo step, and keeps it in the panel', async () => {
        await open(arch());
        act(() => flow.onNodeClick({}, drawing('a')));

        await changeId('api');

        expect(saved().nodes[0]['unique-id']).toBe('api');
        expect(saved().relationships[0]['relationship-type'].connects.source.node).toBe('api');
        expect(Object.keys(saved().metadata._layout)).toEqual(['api', 'b']);
        expect(idField().value).toBe('api');

        await undo();
        expect(saved()).toEqual(arch());
    });

    it('changes a relationship and the flow that uses it, and keeps it in the panel', async () => {
        await open(arch());
        act(() => flow.onEdgeClick({}, flow.edges[0]!));

        await changeId('rpc');

        expect(saved().relationships[0]['unique-id']).toBe('rpc');
        expect(saved().flows[0].transitions[0]['relationship-unique-id']).toBe('rpc');
        expect(idField().value).toBe('rpc');
    });

    it.each([['', 'cannot be empty'], ['b', 'already used'], ['r', 'already used']])('refuses the node ID "%s"', async (id, message) => {
        await open(arch());
        act(() => flow.onNodeClick({}, drawing('a')));

        await changeId(id);

        expect(idField().value).toBe('a');
        expect(document.querySelector('[role="alert"]')?.textContent).toContain(message);
        expect(saves()).toEqual([]);
    });

    it.each([['node', 'a'], ['line', 'r']])('keeps the fields of the panel of a renamed %s, so the focus stays', async (kind) => {
        await open(arch());
        act(() => (kind === 'node' ? flow.onNodeClick({}, drawing('a')) : flow.onEdgeClick({}, flow.edges[0]!)));
        const fields = () => [...document.querySelectorAll('input[type="text"], textarea')];
        const before = fields();

        await changeId('other');

        expect(before.length).toBeGreaterThan(1);
        expect(fields().flatMap((field, i) => (field === before[i] ? [] : [`${i} ${(field as HTMLInputElement).value}`]))).toEqual([]);
    });

    it('keeps the fields for an ID that has the separator of copies in it', async () => {
        await open({ nodes: [node('a__in__b')] });
        act(() => flow.onNodeClick({}, drawing('a__in__b')));
        const name = () => document.querySelector('textarea');
        const before = name();

        await changeId('other');

        expect(name()).toBe(before);
    });

    it('does not rename in a document that replaced the one it was typed for', async () => {
        await open(arch());
        act(() => flow.onNodeClick({}, drawing('a')));
        const field = idField();
        act(() => {
            field.focus();
            field.value = 'api';
            field.blur();
        });

        send({ type: 'modelUpdated', json: JSON.stringify(cluster(['a'])), source: 'text-editor' });
        await settle();

        expect(saves()).toEqual([]);
    });

    it.each([['node', 'a'], ['relationship', 'r']])('refuses to change a %s that a decision names', async (kind, id) => {
        const chosen = arch();
        chosen.relationships.push({ 'unique-id': 'pick', 'relationship-type': { options: [{ description: 'd', nodes: ['a'], relationships: ['r'] }] } } as never);
        await open(chosen);
        act(() => (kind === 'node' ? flow.onNodeClick({}, drawing('a')) : flow.onEdgeClick({}, flow.edges[0]!)));

        await changeId('other');

        expect(idField().value).toBe(id);
        expect(document.querySelector('[role="alert"]')?.textContent).toContain(`the decision "pick" names "${id}"`);
        expect(saves()).toEqual([]);
    });

    it.each([['   ', 'cannot be empty'], ['__proto__', 'cannot be used']])('refuses the ID "%s"', async (to, reason) => {
        await open(arch());
        act(() => flow.onNodeClick({}, drawing('a')));

        await changeId(to);

        expect(idField().value).toBe('a');
        expect(document.querySelector('[role="alert"]')?.textContent).toContain(reason);
        expect(saves()).toEqual([]);
    });

    it('takes an ID that only the canvas uses, such as that of an interacts line', async () => {
        await open({ nodes: [{ ...node('a'), 'node-type': 'actor' }, node('b')],
            relationships: [{ 'unique-id': 'uses', 'relationship-type': { interacts: { actor: 'a', nodes: ['b'] } } }] });
        act(() => flow.onNodeClick({}, drawing('b')));

        await changeId(flow.edges[0]!.id);

        expect(saved().nodes[1]['unique-id']).toBe('uses#b');
    });
});

describe('App: a write is what the next one builds on (#4277)', () => {
    it('keeps a changed membership through Layout', async () => {
        await open(cluster(['service']));

        await changeMembership('service');
        await layout();

        expect(members('composed-of')).toEqual([['service']]);
        expect(members('deployed-in')).toEqual([]);
    });

    it('keeps a changed membership through a later edit', async () => {
        await open(cluster(['service', 'database']));

        await changeMembership('service');
        await rename('database', 'Renamed');

        expect(members('composed-of')).toEqual([['service']]);
        expect(members('deployed-in')).toEqual([['database']]);
    });

    it('does not give a new relationship the fields of a deleted one', async () => {
        await open(cluster(['service'], ['database']));
        const deleted = drawing('service');
        act(() => {
            flow.onNodesDelete([deleted]);
            flow.onNodesChange([{ id: 'service', type: 'remove' }]);
        });
        await settle();

        act(() => dragging(flow.onNodeDragStop)({ clientX: 50, clientY: 50 }, drawing('database')));
        await settle();

        const [relationship] = saved().relationships;
        expect(relationship['relationship-type']['deployed-in'].nodes).toEqual(['database']);
        expect(relationship.description).not.toBe('old');
    });
});

describe('App: undo of a change to the whole document (#4278)', () => {
    const start = { nodes: [node('a')], relationships: [] };
    const applyPattern = async (mode: 'new' | 'apply') => {
        act(() => useCanvasStore.setState({ loadedPatterns: [pattern] }));
        act(() => openPatternPicker.emit(mode));
        act(() => button('Web pattern').click());
        await settle();
    };
    const imported = JSON.stringify({ nodes: [node('svg')], relationships: [] });

    it.each([
        ['New from Pattern', () => applyPattern('new')],
        ['Apply Pattern', () => applyPattern('apply')],
        ['Import SVG', async () => { send({ type: 'modelUpdated', json: imported, source: 'import' }); await settle(); }],
    ])('goes back one step from %s, to the last edit', async (_, change) => {
        await open(start);
        await rename('a', 'Renamed');

        await change();
        expect(flow.nodes.map((n) => n.id)).not.toEqual(['a']);
        await undo();

        expect(saved().nodes).toEqual([{ ...node('a'), name: 'Renamed' }]);
    });

    it('has no step for a change from outside', async () => {
        await open(start);
        await rename('a', 'Renamed');
        posted.length = 0;

        send({ type: 'modelUpdated', json: imported, source: 'text-editor' });
        await settle();
        await undo();

        expect(saves()).toEqual([]);
    });
});

describe('App: a protocol that is not text (#4282)', () => {
    it('labels the line with text, and keeps the value', async () => {
        const protocol = { name: 'HTTPS' };
        await open({
            nodes: [node('a'), node('b')],
            relationships: [{ 'unique-id': 'ab', protocol, 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } } }],
        });

        expect(flow.edges[0]!.label).toBe('[object]');
        await rename('a', 'Renamed');

        expect(saved().relationships[0].protocol).toEqual(protocol);
    });
});

describe('App: a value that is a list or an object', () => {
    // `String()` throws for this one, and React cannot draw an object
    const odd = { toString: 1 };
    const b = { 'unique-id': 'b', name: odd, 'node-type': odd, description: ['d'], interfaces: [{ 'unique-id': 'i', value: odd, extra: ['x'] }], metadata: { note: ['y'] } };
    const start = {
        nodes: [node('a'), b],
        relationships: [{ 'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } }, description: odd }],
    };
    const locked = () => [...document.querySelectorAll<HTMLInputElement>('input, textarea')]
        .filter((field) => field.title === 'Edit this value in the text editor')
        .map((field) => [field.value, field.readOnly]);

    it('draws a placeholder, and keeps the value through an edit of another item', async () => {
        await open(start);

        expect(drawing('b').data).toMatchObject({ label: '[object]', calmType: '[object]', description: '[list]' });
        expect(flow.edges[0]).toMatchObject({ label: '[object]' });

        await rename('a', 'A1');

        expect(saved().nodes[1]).toEqual(b);
        expect(saved().relationships).toEqual(start.relationships);
    });

    it('shows it in the panel as a field that cannot be edited', async () => {
        await open(start);

        act(() => flow.onNodeClick({}, drawing('b')));
        act(() => [...document.querySelectorAll('span')].find((s) => s.textContent === 'i')!.click());

        // The name, the description, the list in the interface and the metadata value. An object in an
        // interface shows its properties.
        expect(locked()).toEqual([['[object]', true], ['[list]', true], ['[list]', true], ['[list]', true]]);
        expect(posted.filter((m) => m.type === 'canvasChanged')).toEqual([]);
    });

    it('pastes a copy with the values, not the placeholders', async () => {
        await open(start);

        act(() => flow.onNodeClick({}, drawing('b')));
        for (const key of ['c', 'v']) act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true })); });
        await settle();

        const copy = saved().nodes[2];
        expect(copy).toMatchObject({ name: odd, 'node-type': odd, description: ['d'] });
        expect(copy['unique-id']).toMatch(/^node-\d+$/);
    });
});

describe('App: an edit keeps the type of a value (#4284)', () => {
    const b = {
        ...node('b'),
        metadata: { count: 8, enabled: true, team: 'a', gone: null },
        interfaces: [{ 'unique-id': 'i', port: 80, secure: false }],
    };
    const fieldOf = <T extends HTMLElement = HTMLInputElement>(value: string) =>
        [...document.querySelectorAll('input, select')].find((f) => (f as HTMLInputElement).value === value) as unknown as T;
    const type = async (field: HTMLInputElement | HTMLSelectElement, value: string) => {
        act(() => {
            field.focus();
            Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
            field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
        });
        await settle();
    };
    const leave = async (field: HTMLElement) => {
        act(() => field.blur());
        await settle();
    };
    const openPanel = async () => {
        await open({ nodes: [node('a'), b] });
        act(() => flow.onNodeClick({}, drawing('b')));
        act(() => [...document.querySelectorAll('span')].find((s) => s.textContent === 'i')!.click());
    };

    it('writes a number as a number, and a choice of true or false as a boolean', async () => {
        await openPanel();

        for (const [from, to] of [['8', '9'], ['80', '443']] as const) {
            const field = fieldOf(from);
            await type(field, to);
            await leave(field);
        }
        await type(fieldOf<HTMLSelectElement>('true'), 'false');
        await type(fieldOf<HTMLSelectElement>('false'), 'true');

        expect(saved().nodes[1].metadata).toMatchObject({ count: 9, enabled: false, team: 'a', gone: null });
        expect(saved().nodes[1].interfaces).toEqual([{ 'unique-id': 'i', port: 443, secure: true }]);
    });

    it.each(['abc', '', '1e999', '0x10'])('refuses "%s" for a number', async (text) => {
        await openPanel();
        const field = fieldOf('8');

        // As typed: a number first, then more that makes it none
        await type(field, '9');
        await type(field, text);
        await leave(field);

        expect(field.value).toBe('8');
        expect(document.querySelector('[role="alert"]')?.textContent).toContain('is not a number');
        expect(posted.filter((m) => m.type === 'canvasChanged')).toEqual([]);
    });

    it('writes a number when the field is left, and not while it is typed', async () => {
        await openPanel();
        const field = fieldOf('8');

        await type(field, '1.0');
        expect(posted.filter((m) => m.type === 'canvasChanged')).toEqual([]);
        await leave(field);

        expect(saved().nodes[1].metadata.count).toBe(1);
        expect(field.value).toBe('1');
    });

    it('does not edit null', async () => {
        await openPanel();

        expect(fieldOf('null').readOnly).toBe(true);
    });
});

describe('App: the type of a new value', () => {
    const b = { ...node('b'), metadata: { team: 'a' }, interfaces: [{ 'unique-id': 'i', nested: { x: 'y' } }] };
    const add = async (button: string, type: string) => {
        const control = [...document.querySelectorAll('button')].find((e) => e.textContent === button)!;
        const choice = control.parentElement!.querySelector('select')!;
        act(() => {
            choice.value = type;
            choice.dispatchEvent(new Event('change', { bubbles: true }));
        });
        act(() => control.click());
        await settle();
    };

    it.each([['text', ''], ['number', 0], ['boolean', false]])('adds a %s field to metadata, a property and an object', async (type, initial) => {
        await open({ nodes: [node('a'), b] });
        act(() => flow.onNodeClick({}, drawing('b')));
        act(() => [...document.querySelectorAll('span')].find((s) => s.textContent === 'i')!.click());

        for (const button of ['+ Add Field', '+ Add Property', '+ Add']) await add(button, type);

        const { metadata, interfaces: [iface] } = saved().nodes[1];
        const added = (object: Record<string, unknown>, prefix: string) =>
            Object.entries(object).filter(([key]) => key.startsWith(prefix)).map(([, value]) => value);
        expect([added(metadata, 'custom-'), added(iface, 'property-'), added(iface.nested, 'field-')]).toEqual([[initial], [initial], [initial]]);
    });
});

describe('App: a line with list metadata', () => {
    it('keeps a changed direction through the next edit', async () => {
        await open({
            nodes: [node('a'), node('b')],
            relationships: [{ 'unique-id': 'ab', metadata: [], 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } } }],
        });
        act(() => flow.onEdgeClick({}, flow.edges[0]!));
        const direction = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'none'))!;
        act(() => {
            direction.value = 'none';
            direction.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await settle();

        await rename('a', 'A1');

        expect(saved().relationships[0].metadata).toEqual([{ direction: 'none' }]);
    });
});

describe('App: the panel after another node is selected (#4329)', () => {
    it('shows the sections of the selected node only', async () => {
        const withInterface = (id: string, own: string) => ({ ...node(id), interfaces: [{ 'unique-id': own }], metadata: { own } });
        await open({ nodes: [withInterface('a', 'ia'), withInterface('b', 'ib')] });

        for (const id of ['a', 'b', 'a', 'b']) act(() => flow.onNodeClick({}, drawing(id)));

        const texts = [...document.querySelectorAll('span')].map((s) => s.textContent);
        expect(texts.filter((t) => t === 'Interfaces' || t === 'Metadata')).toEqual(['Interfaces', 'Metadata']);
        expect(texts.filter((t) => t === 'ia' || t === 'ib')).toEqual(['ib']);
    });
});

describe('App: Apply Pattern (#4274)', () => {
    it.each(['', 'p'])('adds to the architecture, and can be undone, for the pattern ID "%s"', async (id) => {
        await open({ nodes: [node('a')] });
        const entry = { properties: { 'unique-id': { const: 'added' }, 'node-type': { const: 'service' }, name: { const: 'P' }, description: { const: 'P' } } };
        act(() => useCanvasStore.setState({ loadedPatterns: [{ id, name: 'Pat', description: '', category: 'general',
            schema: { properties: { nodes: { prefixItems: [entry] } } } }] }));
        act(() => openPatternPicker.emit('apply'));
        act(() => [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Pat'))!.click());
        await settle();

        expect(saved().nodes.map((n: any) => n['unique-id'])).toEqual(['a', 'added']);

        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })); });
        await settle();
        expect(saved().nodes.map((n: any) => n['unique-id'])).toEqual(['a']);
    });
});

describe('App: a pattern that names a Standard', () => {
    const url = 'https://hub.example.com/calm/namespaces/acme/standards/pay/versions/1.0.0';
    const choose = async () => {
        await open({ nodes: [node('a')] });
        act(() => useCanvasStore.setState({ loadedPatterns: [{ id: 'p', name: 'Pat', description: '', category: 'general',
            schema: { properties: { nodes: { prefixItems: [{ $ref: url }] } } } }] }));
        act(() => openPatternPicker.emit('apply'));
        act(() => [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Pat'))!.click());
        return (posted.find((m) => m.type === 'requestStandards') as unknown as { requestId: string }).requestId;
    };
    const answer = async (requestId: string) => {
        send({ type: 'standardsResult', requestId, standards: [{ url, definitionId: 'acme:standards:pay@1.0.0', node: node('pay') }] });
        await settle();
    };

    it('adds the node when the Standard arrives', async () => {
        await answer(await choose());
        expect(saved().nodes).toHaveLength(2);
    });

    it('adds nothing to a file that changed while the Standard was read', async () => {
        const requestId = await choose();
        send({ type: 'modelUpdated', json: JSON.stringify({ nodes: [node('b')] }), source: 'text-editor' });

        await answer(requestId);

        expect(saves()).toEqual([]);
    });

    it('adds nothing after the canvas opens another level', async () => {
        const requestId = await choose();
        send({ type: 'drillResult', json: JSON.stringify({ nodes: [node('b')] }), label: 'b', filePath: '/b.json', readonly: false });

        await answer(requestId);

        expect(saves()).toEqual([]);
    });
});

describe('App: several writes in a row', () => {
    const link = (from: string, to: string) => ({ 'unique-id': `${from}-${to}`, 'relationship-type': { connects: { source: { node: from }, destination: { node: to } } } });
    const start = { nodes: [node('a'), node('b'), node('first'), node('second')], relationships: [link('a', 'b')] };
    const nameOf = (id: string) => (drawing(id).data as { label: string }).label;
    const idOf = (name: string) => flow.nodes.find((n) => nameOf(n.id) === name)!.id;

    it('changes each item once, and adds none', async () => {
        await open(start);

        await rename('a', 'A1');
        await rename(idOf('second'), 'Second 1');
        await rename(idOf('Second 1'), 'Second 2');
        await rename('b', 'B1');

        expect(saved().nodes.map((n: any) => n.name)).toEqual(['A1', 'B1', 'first', 'Second 2']);
        expect(saved().relationships).toHaveLength(1);
    });

    it('keeps the right items after one of them is deleted', async () => {
        await open(start);
        const gone = drawing(idOf('first'));
        act(() => {
            flow.onNodesDelete([gone]);
            flow.onNodesChange([{ id: gone.id, type: 'remove' }]);
        });
        await settle();

        await rename(idOf('second'), 'Second 1');
        await rename('a', 'A1');

        expect(saved().nodes.map((n: any) => n.name)).toEqual(['A1', 'b', 'Second 1']);
        expect(saved().relationships).toHaveLength(1);
    });
});
