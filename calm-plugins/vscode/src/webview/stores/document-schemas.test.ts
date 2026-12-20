import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLastParsedArch } from '../transforms/calm-editor-transformer';
import { useCanvasStore } from './canvas-store';
import { refreshDocumentSchemas } from './document-schemas';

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
        expect(host).toHaveBeenLastCalledWith('./my.pattern.json');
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
});
