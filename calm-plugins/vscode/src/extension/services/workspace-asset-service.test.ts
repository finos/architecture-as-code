import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as vscode from 'vscode';
import {
    WorkspaceAssetService,
} from './workspace-asset-service';

/** The files in these tests are not on disk. A link leads to the path that this holds. */
const links = vi.hoisted(() => new Map<string, string>());
vi.mock('fs', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    realpathSync: (file: string) => links.get(file) ?? file,
}));

const encode = (s: string) => new TextEncoder().encode(s);

describe('WorkspaceAssetService.scanPatterns', () => {
    beforeEach(() => {
        (vscode.workspace as any).workspaceFolders = [
            { uri: vscode.Uri.file('/ws') },
        ];
    });

    it('discovers .pattern.json files from the configured external assets path', async () => {
        (vscode.workspace as any).getConfiguration = () => ({
            get: (key: string) =>
                key === 'externalAssetsPath' ? '/ext' : undefined,
        });
        // Only the external root contains a pattern file — the workspace root has none.
        (vscode.workspace as any).findFiles = vi.fn(
            async (glob: { base: { fsPath: string }; pattern: string }) => {
                if (
                    glob?.base?.fsPath === '/ext' &&
                    glob.pattern.startsWith('patterns/')
                ) {
                    return [
                        vscode.Uri.file(
                            '/ext/patterns/microservice.pattern.json'
                        ),
                    ];
                }
                return [];
            }
        );
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async (uri: { fsPath: string }) => {
                if (uri.fsPath === '/ext/patterns/microservice.pattern.json') {
                    return encode(
                        JSON.stringify({
                            title: 'Microservice',
                            description: 'A microservice pattern',
                            category: 'core',
                        })
                    );
                }
                throw new Error('ENOENT');
            }),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanPatterns();
        const patterns = svc.getPatterns();
        expect(patterns).toHaveLength(1);
        expect(patterns[0]).toMatchObject({
            id: 'microservice',
            name: 'Microservice',
            description: 'A microservice pattern',
            category: 'core',
        });
    });
});

describe('WorkspaceAssetService.scanPatterns, file content', () => {
    it('ignores a title, description or category that is not a string', async () => {
        (vscode.workspace as any).workspaceFolders = [{ uri: vscode.Uri.file('/ws') }];
        (vscode.workspace as any).getConfiguration = () => ({ get: () => undefined });
        (vscode.workspace as any).findFiles = vi.fn(async (glob: { pattern?: string }) =>
            glob?.pattern?.startsWith('patterns/') ? [vscode.Uri.file('/ws/patterns/odd.pattern.json')] : []);
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async () => encode(JSON.stringify({ title: 5, description: ['x'], category: {} }))),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanPatterns();

        expect(svc.getPatterns()).toEqual([expect.objectContaining({ id: 'odd', name: 'odd', description: '', category: 'general' })]);
    });
});

describe('WorkspaceAssetService.scanPatterns, a file named .pattern.json', () => {
    it('gives the pattern an ID', async () => {
        (vscode.workspace as any).workspaceFolders = [{ uri: vscode.Uri.file('/ws') }];
        (vscode.workspace as any).getConfiguration = () => ({ get: () => undefined });
        (vscode.workspace as any).findFiles = vi.fn(async (glob: { pattern?: string }) =>
            glob?.pattern?.startsWith('patterns/') ? [vscode.Uri.file('/ws/patterns/.pattern.json')] : []);
        (vscode.workspace as any).fs = { readFile: vi.fn(async () => encode('{}')) };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanPatterns();

        expect(svc.getPatterns()).toEqual([expect.objectContaining({ id: '.pattern.json', name: '.pattern.json' })]);
    });
});

describe('WorkspaceAssetService.scanStandardNodes', () => {
    it('keeps the description of the node in the file', async () => {
        (vscode.workspace as any).workspaceFolders = [{ uri: vscode.Uri.file('/ws') }];
        (vscode.workspace as any).getConfiguration = () => ({ get: () => undefined });
        (vscode.workspace as any).findFiles = vi.fn(async (glob: { pattern?: string } | string) =>
            String((glob as { pattern?: string }).pattern ?? glob).startsWith('standard-nodes/')
                ? [{ fsPath: '/ws/standard-nodes/gateway.calm.json', path: '/ws/standard-nodes/gateway.calm.json' }]
                : []);
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async () => encode(JSON.stringify({
                nodes: [{ 'unique-id': 'gw', name: 'Gateway', 'node-type': 'service', description: 'Routes requests' }],
            }))),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanStandardNodes();

        expect(svc.getStandardNodes()).toEqual([expect.objectContaining({ id: 'gateway', description: 'Routes requests', template: expect.objectContaining({ description: 'Routes requests' }) })]);
    });

    it('reads the node from the `default` of a node Standard', async () => {
        (vscode.workspace as any).workspaceFolders = [{ uri: vscode.Uri.file('/ws') }];
        (vscode.workspace as any).getConfiguration = () => ({ get: () => undefined });
        (vscode.workspace as any).findFiles = vi.fn(async (glob: { pattern?: string } | string) =>
            String((glob as { pattern?: string }).pattern ?? glob).startsWith('standard-nodes/')
                ? [{ fsPath: '/ws/standard-nodes/gateway.calm.json', path: '/ws/standard-nodes/gateway.calm.json' }]
                : []);
        const node = { 'unique-id': 'gw', name: 'Gateway', 'node-type': 'service', owner: 'payments' };
        (vscode.workspace as any).fs = { readFile: vi.fn(async () => encode(JSON.stringify({ default: node }))) };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanStandardNodes();

        expect(svc.getStandardNodes()).toEqual([expect.objectContaining({ name: 'Gateway', nodeType: 'service', template: node })]);
    });

    it('ignores a name, node type or description that is not a string, so a palette search does not throw', async () => {
        (vscode.workspace as any).workspaceFolders = [{ uri: vscode.Uri.file('/ws') }];
        (vscode.workspace as any).getConfiguration = () => ({ get: () => undefined });
        (vscode.workspace as any).findFiles = vi.fn(async (glob: { pattern?: string } | string) =>
            String((glob as { pattern?: string }).pattern ?? glob).startsWith('standard-nodes/')
                ? [{ fsPath: '/ws/standard-nodes/gateway.calm.json', path: '/ws/standard-nodes/gateway.calm.json' }]
                : []);
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async () => encode(JSON.stringify({
                nodes: [{ 'unique-id': 'gw', name: 7, 'node-type': ['service'], description: { text: 'Routes requests' } }],
            }))),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanStandardNodes();

        expect(svc.getStandardNodes()).toEqual([expect.objectContaining({ id: 'gateway', name: 'gateway', nodeType: 'system', description: undefined })]);
    });
});

describe('WorkspaceAssetService.scanControls', () => {
    const requirement = (id: string) =>
        JSON.stringify({
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            properties: {
                'control-id': { const: `${id}-001` },
                name: { const: `${id} control` },
                description: { const: `${id} description` },
                'permit-ingress': { type: 'boolean' },
            },
            required: ['control-id', 'name', 'description'],
        });

    beforeEach(() => {
        (vscode.workspace as any).workspaceFolders = [
            { uri: vscode.Uri.file('/ws') },
        ];
        (vscode.workspace as any).getConfiguration = () => ({
            get: () => undefined,
        });
    });

    it('discovers and parses .requirement.json files', async () => {
        (vscode.workspace as any).findFiles = vi.fn(
            async (glob: { base: { fsPath: string }; pattern: string }) => {
                if (glob.pattern.startsWith('controls/')) {
                    return [
                        vscode.Uri.file('/ws/controls/micro-segmentation.requirement.json'),
                    ];
                }
                return [];
            }
        );
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async (uri: { fsPath: string }) => {
                if (uri.fsPath.endsWith('micro-segmentation.requirement.json')) {
                    return encode(requirement('micro'));
                }
                throw new Error('ENOENT');
            }),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanControls();
        const controls = svc.getControls();
        expect(controls).toHaveLength(1);
        expect(controls[0]).toEqual({
            id: 'micro-segmentation',
            controlId: 'micro-001',
            name: 'micro control',
            description: 'micro description',
            filePath: '/ws/controls/micro-segmentation.requirement.json',
            relativePath: 'controls/micro-segmentation.requirement.json',
        });
    });

    it('skips malformed requirement files', async () => {
        (vscode.workspace as any).findFiles = vi.fn(async () => [
            vscode.Uri.file('/ws/controls/broken.requirement.json'),
        ]);
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async () => encode('{ not json')),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanControls();
        expect(svc.getControls()).toHaveLength(0);
    });

    it('discovers a plain .json control file (stem has no .requirement)', async () => {
        (vscode.workspace as any).findFiles = vi.fn(async () => [
            vscode.Uri.file('/ws/controls/tls.json'),
        ]);
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async () => encode(requirement('tls'))),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanControls();
        const controls = svc.getControls();
        expect(controls).toHaveLength(1);
        expect(controls[0].id).toBe('tls');
        expect(controls[0].relativePath).toBe('controls/tls.json');
    });

    it('skips a non-requirement .json under controls/', async () => {
        (vscode.workspace as any).findFiles = vi.fn(async () => [
            vscode.Uri.file('/ws/controls/index.json'),
        ]);
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async () =>
                encode(JSON.stringify({ some: 'unrelated config' }))
            ),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanControls();
        expect(svc.getControls()).toHaveLength(0);
    });

    it('accepts requirements missing identity constants using fallback identity from filename', async () => {
        (vscode.workspace as any).findFiles = vi.fn(async () => [
            vscode.Uri.file('/ws/controls/no-identity.requirement.json'),
        ]);
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async () =>
                encode(JSON.stringify({ properties: { foo: { type: 'string' } } }))
            ),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanControls();
        expect(svc.getControls()).toHaveLength(1);
        expect(svc.getControls()[0].id).toBe('no-identity');
        expect(svc.getControls()[0].controlId).toBe('no-identity');
    });

    it('uses schema title and description for fallback identity', async () => {
        (vscode.workspace as any).findFiles = vi.fn(async () => [
            vscode.Uri.file('/ws/controls/platform/resiliency-tier.requirement.json'),
        ]);
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async () =>
                encode(JSON.stringify({
                    title: 'Resiliency Tier',
                    description: 'Select the appropriate tier',
                    type: 'object',
                    properties: { value: { type: 'string', enum: ['Tier 1', 'Tier 2'] } },
                    required: ['value'],
                }))
            ),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanControls();
        expect(svc.getControls()).toHaveLength(1);
        const ctrl = svc.getControls()[0];
        expect(ctrl.id).toBe('resiliency-tier');
        expect(ctrl.name).toBe('Resiliency Tier');
        expect(ctrl.description).toBe('Select the appropriate tier');
        expect(ctrl.domain).toBe('platform');
    });

    it('deduplicates by relative path across roots (first root wins)', async () => {
        (vscode.workspace as any).workspaceFolders = [
            { uri: vscode.Uri.file('/ws') },
        ];
        (vscode.workspace as any).getConfiguration = () => ({
            get: (key: string) => (key === 'externalAssetsPath' ? '/ext' : undefined),
        });
        (vscode.workspace as any).findFiles = vi.fn(
            async (glob: { base: { fsPath: string } }) => {
                if (glob.base.fsPath === '/ws') {
                    return [vscode.Uri.file('/ws/controls/dup.requirement.json')];
                }
                if (glob.base.fsPath === '/ext') {
                    return [vscode.Uri.file('/ext/controls/dup.requirement.json')];
                }
                return [];
            }
        );
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async (uri: { fsPath: string }) =>
                encode(requirement(uri.fsPath.startsWith('/ws') ? 'ws' : 'ext'))
            ),
        };

        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanControls();
        const controls = svc.getControls();
        expect(controls).toHaveLength(1);
        expect(controls[0].controlId).toBe('ws-001');
        expect(controls[0].filePath).toBe('/ws/controls/dup.requirement.json');
    });
});

describe('WorkspaceAssetService.stem', () => {
    const svc = new WorkspaceAssetService('/ws');
    const stem = (filePath: string): string =>
        (svc as any).stem(vscode.Uri.file(filePath));

    it('strips .calm.json and .architecture.json suffixes', () => {
        expect(stem('/ws/standard-nodes/payment-service.calm.json')).toBe('payment-service');
        expect(stem('/ws/standard-nodes/checkout.architecture.json')).toBe('checkout');
    });

    it('strips .json, and keeps other parts of the name and other extensions', () => {
        expect(stem('/ws/standards/payments.json')).toBe('payments');
        expect(stem('/ws/standards/payments.dev.json')).toBe('payments.dev');
        expect(stem('/ws/standard-nodes/legacy.standard.json')).toBe('legacy.standard');
        expect(stem('/ws/standard-nodes/readme.md')).toBe('readme.md');
    });
});

describe('WorkspaceAssetService.scanAll, a file that is a link', () => {
    it('reads it only when it leads to a file in the same folder', async () => {
        const files = ['controls/c.json', 'standard-nodes/n.calm.json', 'patterns/p.pattern.json'];
        const readFile = vi.fn(async (_uri: vscode.Uri) => encode('{}'));
        (vscode.workspace as any).workspaceFolders = [{ uri: vscode.Uri.file('/ws') }];
        (vscode.workspace as any).getConfiguration = () => ({ get: () => undefined });
        (vscode.workspace as any).findFiles = vi.fn(async (glob: { pattern: string }) =>
            files.filter((file) => file.split('/')[0] === glob.pattern.split('/')[0]).map((file) => vscode.Uri.file(`/ws/${file}`)));
        (vscode.workspace as any).fs = { readFile };
        const read = async (target: string) => {
            readFile.mockClear();
            files.forEach((file) => links.set(`/ws/${file}`, `${target}/${file}`));
            await new WorkspaceAssetService('/ws').scanAll();
            links.clear();
            return readFile.mock.calls.map(([uri]) => uri.fsPath).sort();
        };

        expect(await read('/ws/shared')).toEqual(files.map((file) => `/ws/${file}`).sort());
        expect(await read('/ws-other')).toEqual([]);
    });
});

describe('WorkspaceAssetService.scanStandardNodes, both folders', () => {
    const standard = (name: string) => ({ default: { 'node-type': 'service', name } });
    const old = (...names: string[]) => ({ nodes: names.map((name) => ({ 'node-type': 'service', name })) });

    const scan = async (files: Record<string, unknown>, external?: string) => {
        (vscode.workspace as any).workspaceFolders = [{ uri: vscode.Uri.file('/ws') }];
        (vscode.workspace as any).getConfiguration = () => ({ get: () => external });
        (vscode.workspace as any).findFiles = vi.fn(async (glob: { base: { fsPath: string }; pattern: string }) =>
            Object.keys(files)
                .filter((file) => file.startsWith(`${glob.base.fsPath}/${glob.pattern.split('/')[0]}/`))
                .map((file) => vscode.Uri.file(file)));
        (vscode.workspace as any).fs = {
            readFile: vi.fn(async (uri: { fsPath: string }) => encode(JSON.stringify(files[uri.fsPath]))),
        };
        const svc = new WorkspaceAssetService('/ws');
        await (svc as any).scanStandardNodes();
        return svc.getStandardNodes();
    };

    it('reads node Standards and one-node files from standards/, and no other file', async () => {
        const nodes = await scan({
            '/ws/standards/a.json': standard('A'),
            '/ws/standards/team-one/b.json': old('B'),
            '/ws/standards/two.json': old('C', 'D'),
            '/ws/standards/schema.json': { properties: {} },
            '/ws/standards/decorator.json': { default: { decorators: [] } },
        });

        expect(nodes.map((n) => [n.id, n.category, n.filePath])).toEqual([
            ['a', 'General', '/ws/standards/a.json'],
            ['b', 'Team One', '/ws/standards/team-one/b.json'],
        ]);
    });

    it('uses the file in standards/ and records the other one', async () => {
        const nodes = await scan({
            '/ws/standard-nodes/a.calm.json': old('Old'),
            '/ws/standards/a.json': standard('New'),
        });

        expect(nodes).toEqual([expect.objectContaining({ name: 'New', hides: ['standard-nodes/a.calm.json'] })]);
    });

    it('does not let a file that is not a node definition hide one', async () => {
        const nodes = await scan({
            '/ws/standard-nodes/a.calm.json': old('Old'),
            '/ws/standards/a.json': { properties: {} },
        });

        expect(nodes).toEqual([expect.objectContaining({ name: 'Old' })]);
        expect(nodes[0].hides).toBeUndefined();
    });

    it('prefers the workspace to the shared folder', async () => {
        const nodes = await scan({
            '/ws/standard-nodes/a.calm.json': old('Workspace'),
            '/ext/standards/a.json': standard('Shared'),
        }, '/ext');

        expect(nodes).toEqual([expect.objectContaining({ name: 'Workspace', hides: ['/ext/standards/a.json'] })]);
    });

    it('takes the first path of one folder, in any search order, and records the other', async () => {
        const nodes = await scan({
            '/ws/standards/x/a.json': standard('Second'),
            '/ws/standards/a.json': standard('First'),
        });

        expect(nodes).toEqual([expect.objectContaining({ name: 'First' })]);
        expect(nodes[0].hides).toEqual(['standards/x/a.json']);
    });

    it('ignores a file with no name before its extension, and a title that is not a string', async () => {
        const nodes = await scan({
            '/ws/standards/.json': standard('No name'),
            '/ws/standards/a.json': { title: 5, default: { 'node-type': 'service' } },
        });

        expect(nodes.map((n) => [n.id, n.name])).toEqual([['a', 'a']]);
    });

    it('searches and watches all JSON files of both folders', async () => {
        await scan({});
        const globs = ['standards/**/*.json', 'standard-nodes/**/*.json'];
        const searched = vi.mocked(vscode.workspace.findFiles).mock.calls.map(([glob]) => (glob as unknown as { pattern: string }).pattern);
        expect(searched).toEqual(globs);

        const watched: string[] = [];
        (vscode.workspace as any).createFileSystemWatcher = (glob: { pattern: string }) => {
            watched.push(glob.pattern);
            return { onDidChange() {}, onDidCreate() {}, onDidDelete() {}, dispose() {} };
        };
        new WorkspaceAssetService('/ws').registerWatchers({ subscriptions: [] } as never, () => {});
        expect(watched).toEqual(expect.arrayContaining(globs));
    });

    it('does not mark a file that is found twice, because the shared folder is the workspace', async () => {
        const nodes = await scan({ '/ws/standards/a.json': standard('A') }, '/ws');

        expect(nodes).toHaveLength(1);
        expect(nodes[0].hides).toBeUndefined();
    });

    it('records a file that lost the name once, when the shared folder is the workspace', async () => {
        const nodes = await scan({
            '/ws/standards/a.json': standard('A'),
            '/ws/standards/x/a.json': standard('B'),
        }, '/ws');

        expect(nodes[0].hides).toEqual(['standards/x/a.json']);
    });

    it('records each other file of the name, of each root', async () => {
        const nodes = await scan({
            '/ws/standards/a.json': standard('A'),
            '/ws/standard-nodes/a.calm.json': old('B'),
            '/ext/standards/a.json': standard('C'),
        }, '/ext');

        expect(nodes[0].hides).toEqual(['standard-nodes/a.calm.json', '/ext/standards/a.json']);
    });

    it('takes the title when the node has no name', async () => {
        const nodes = await scan({ '/ws/standards/a.json': { title: 'Titled', default: { 'node-type': 'service' } } });

        expect(nodes[0].name).toBe('Titled');
    });
});
