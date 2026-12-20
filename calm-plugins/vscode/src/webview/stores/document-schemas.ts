import { namesPattern, protocolValues, selectCalmRelease } from '../../core/calm-schemas';
import type { LocalSchema } from '../../core/local-schema';
import { getDocumentSchema } from '../transforms/calm-editor-transformer';
import { useCanvasStore } from './canvas-store';
import { requestSchemas } from './sync-bridge';

/** Sets what the panels offer from the release of the loaded document. Call it on each load. */
export async function refreshDocumentSchemas(): Promise<void> {
    const ref = getDocumentSchema();
    const apply = (patternSchema?: string, localSchemas: LocalSchema[] = []) => {
        const { release } = selectCalmRelease(ref, patternSchema, localSchemas);
        useCanvasStore.setState({ protocols: { release, values: protocolValues(release, localSchemas) } });
    };
    // The bundled schemas answer at once, so the panel does not wait for the host.
    apply();
    const { patternSchema, localSchemas } = await requestSchemas(namesPattern(ref) ? ref : undefined);
    if (getDocumentSchema() === ref) apply(patternSchema, localSchemas);
}
