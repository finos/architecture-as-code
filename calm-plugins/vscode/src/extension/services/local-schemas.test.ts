import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLocalSchemas } from './local-schemas';

describe('loadLocalSchemas', () => {
    let root: string;

    const write = (file: string, content: string) => {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), content);
    };

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'local-schemas-'));
    });

    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it('reads the schemas with an $id in a folder and its subfolders', async () => {
        write('schemas/a.json', '{"$id":"urn:a"}');
        write('schemas/meta/b.json', '{"$id":"urn:b"}');
        write('schemas/meta/no-id.json', '{}');
        write('schemas/notes.txt', '{"$id":"urn:text"}');
        write('schemas/node_modules/c.json', '{"$id":"urn:dependency"}');

        const schemas = await loadLocalSchemas(['schemas'], [root], vi.fn());

        expect(schemas.map((s) => s.$id)).toEqual(['urn:a', 'urn:b']);
    });

    it('takes an absolute folder, and lets a later folder replace an $id', async () => {
        write('one/a.json', '{"$id":"urn:a","title":"one"}');
        write('two/a.json', '{"$id":"urn:a","title":"two"}');

        const schemas = await loadLocalSchemas(['one', path.join(root, 'two')], [root], vi.fn());

        expect(schemas).toEqual([{ $id: 'urn:a', title: 'two' }]);
    });

    it('logs a missing folder and a bad file, and reads the rest', async () => {
        write('schemas/bad.json', '{');
        write('schemas/good.json', '{"$id":"urn:good"}');
        const log = vi.fn();

        const schemas = await loadLocalSchemas(['missing', 'schemas'], [root], log);

        expect(schemas.map((s) => s.$id)).toEqual(['urn:good']);
        expect(log).toHaveBeenCalledWith(expect.stringContaining('missing'));
        expect(log).toHaveBeenCalledWith(expect.stringContaining('bad.json'));
    });
});
