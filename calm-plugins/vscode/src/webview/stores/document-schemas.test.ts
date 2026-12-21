import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLastParsedArch } from '../transforms/calm-editor-transformer';
import { useCanvasStore } from './canvas-store';
import { refreshDocumentSchemas, whenSchemasKnown } from './document-schemas';

const host = vi.hoisted(() => vi.fn());
vi.mock('./sync-bridge', () => ({ requestSchemas: host }));

const url = (release: string) => `https://calm.finos.org/release/${release}/meta/calm.json`;
const protocols = () => useCanvasStore.getState().protocols;

describe('refreshDocumentSchemas', () => {
    afterEach(() => {
        setLastParsedArch(null);
        useCanvasStore.setState({ schemaOptions: { localSchemas: [] } });
    });

    it('takes the protocol values from the declared release', async () => {
        host.mockResolvedValue({ localSchemas: [] });
        setLastParsedArch({ $schema: url('1.3') });
        await refreshDocumentSchemas();
        expect(protocols()).toEqual({ release: '1.3', values: expect.arrayContaining(['HTTPS', 'mTLS']) });

        setLastParsedArch({ $schema: url('1.4') });
        await refreshDocumentSchemas();
        expect(protocols()).toEqual({ release: '1.4', values: undefined });
    });

    it('uses the release of the pattern once the host has read it', async () => {
        host.mockResolvedValue({ patternSchema: url('1.2'), localSchemas: [] });
        setLastParsedArch({ $schema: './my.pattern.json' });
        await refreshDocumentSchemas();
        expect(host).toHaveBeenLastCalledWith('./my.pattern.json', expect.any(Function));
        expect(protocols().release).toBe('1.2');
    });

    it('ignores a reply for a document that is no longer loaded', async () => {
        host.mockImplementation(async () => {
            setLastParsedArch({ $schema: url('1.4') });
            return { patternSchema: url('1.2'), localSchemas: [] };
        });
        setLastParsedArch({ $schema: './my.pattern.json' });
        await refreshDocumentSchemas();
        expect(protocols().release).not.toBe('1.2');
    });

    it('discards a late reply for an earlier document that names the same pattern file', async () => {
        let finishFirst!: () => void;
        host.mockReturnValueOnce(new Promise((done) => { finishFirst = () => done({ patternSchema: url('1.3'), localSchemas: [] }); }));
        host.mockResolvedValueOnce({ patternSchema: url('1.4'), localSchemas: [] });

        setLastParsedArch({ $schema: './pattern.json' });
        const first = refreshDocumentSchemas();
        setLastParsedArch({ $schema: './pattern.json' });
        await refreshDocumentSchemas();
        finishFirst();
        await first;

        expect(protocols()).toEqual({ release: '1.4', values: undefined });
    });

    it('is known while the host reads the schemas, and not before or after', async () => {
        let finish!: () => void;
        host.mockReturnValueOnce(new Promise((done) => { finish = () => done({ localSchemas: [] }); }));
        expect(whenSchemasKnown()).toBeUndefined();

        setLastParsedArch({ $schema: './my.pattern.json' });
        const refreshed = refreshDocumentSchemas();
        expect(whenSchemasKnown()).toBeDefined();

        finish();
        await refreshed;
        expect(whenSchemasKnown()).toBeUndefined();
    });

    it('stays known until the newest request is answered', async () => {
        let finishFirst!: () => void;
        let finishSecond!: () => void;
        host.mockReturnValueOnce(new Promise((done) => { finishFirst = () => done({ localSchemas: [] }); }));
        host.mockReturnValueOnce(new Promise((done) => { finishSecond = () => done({ localSchemas: [] }); }));

        setLastParsedArch({ $schema: './a.pattern.json' });
        const first = refreshDocumentSchemas();
        setLastParsedArch({ $schema: './b.pattern.json' });
        const second = refreshDocumentSchemas();

        finishFirst();
        await first;
        expect(whenSchemasKnown()).toBeDefined();
        finishSecond();
        await second;
        expect(whenSchemasKnown()).toBeUndefined();
    });
});
