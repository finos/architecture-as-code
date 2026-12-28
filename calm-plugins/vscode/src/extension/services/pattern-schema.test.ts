import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HubClient } from './hub-client';
import { loadPatternSchema } from './pattern-schema';

const SCHEMA = 'https://calm.finos.org/release/1.2/meta/calm.json';
const respond = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('loadPatternSchema', () => {
    let root: string;
    let baseDir: string;

    const write = (file: string, body: unknown) => fs.writeFileSync(path.join(root, file), JSON.stringify(body));

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'pattern-schema-'));
        baseDir = path.join(root, 'workspace', 'architectures');
        fs.mkdirSync(baseDir, { recursive: true });
        write('workspace/my.pattern.json', { $schema: SCHEMA });
        write('secret.json', { $schema: SCHEMA });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        fs.rmSync(root, { recursive: true, force: true });
    });

    it('reads a pattern file relative to the document, inside a known folder', async () => {
        const roots = [path.join(root, 'workspace')];
        await expect(loadPatternSchema('../my.pattern.json', { baseDir, roots })).resolves.toBe(SCHEMA);
    });

    it('does not read a file outside the known folders, also through a symlink', async () => {
        const roots = [path.join(root, 'workspace')];
        fs.symlinkSync(path.join(root, 'secret.json'), path.join(baseDir, 'link.json'));
        await expect(loadPatternSchema('../../secret.json', { baseDir, roots })).rejects.toThrow('outside the workspace');
        await expect(loadPatternSchema('link.json', { baseDir, roots })).rejects.toThrow('outside the workspace');
    });

    it.each(['//host/share/p.json', '\\\\host\\share\\p.json'])('does not open the network path %s', async (ref) => {
        await expect(loadPatternSchema(ref, { baseDir, roots: [] })).rejects.toThrow('cannot be a network path');
    });

    it('fails for a pattern with no $schema', async () => {
        write('workspace/architectures/bare.json', {});
        await expect(loadPatternSchema('bare.json', { baseDir, roots: [] })).rejects.toThrow('has no $schema');
    });

    it.each([
        'calm://calm.finos.org/calm/namespaces/a/patterns/1/versions/1.0.0',
        'calm:calm/namespaces/a/patterns/1/versions/1.0.0',
        'https://hub.example.com/calmhub/calm/namespaces/a/patterns/1/versions/1.0.0',
    ])('reads %s from the configured CALM Hub', async (ref) => {
        const fetched = respond({ $schema: SCHEMA });
        vi.stubGlobal('fetch', fetched);
        const hub = new HubClient('https://hub.example.com/calmhub');

        await expect(loadPatternSchema(ref, { baseDir, roots: [], hub })).resolves.toBe(SCHEMA);
        expect(fetched).toHaveBeenCalledWith(
            'https://hub.example.com/calmhub/calm/namespaces/a/patterns/1/versions/1.0.0', expect.anything());
    });

    it('keeps a calm: reference that looks like a host name on the CALM Hub', async () => {
        const fetched = respond({ $schema: SCHEMA });
        vi.stubGlobal('fetch', fetched);
        const hub = new HubClient('https://hub.example.com');

        await loadPatternSchema('calm:.attacker.example/p.json', { baseDir, roots: [], hub });
        expect(fetched).toHaveBeenCalledWith('https://hub.example.com/.attacker.example/p.json', expect.anything());
    });

    it('needs a CALM Hub for a calm: reference', async () => {
        await expect(loadPatternSchema('calm://x/y', { baseDir, roots: [] })).rejects.toThrow('CALM Hub URL');
    });

    it('fetches from calm.finos.org and reports a failed request', async () => {
        vi.stubGlobal('fetch', respond({ $schema: SCHEMA }));
        const ref = 'https://calm.finos.org/a.pattern.json';
        await expect(loadPatternSchema(ref, { baseDir, roots: [] })).resolves.toBe(SCHEMA);

        vi.stubGlobal('fetch', respond({}, 404));
        await expect(loadPatternSchema(ref, { baseDir, roots: [] })).rejects.toThrow('404');
    });

    it.each(['https://example.com/a.json', 'http://calm.finos.org/a.json', 'file:///etc/passwd'])(
        'does not load %s',
        async (ref) => {
            const fetched = vi.fn();
            vi.stubGlobal('fetch', fetched);
            await expect(loadPatternSchema(ref, { baseDir, roots: [] })).rejects.toThrow('is not on');
            expect(fetched).not.toHaveBeenCalled();
        },
    );
});
