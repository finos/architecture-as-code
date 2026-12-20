import { namesPattern, protocolValues, selectCalmRelease } from '../../core/calm-schemas';
import type { LocalSchema } from '../../core/local-schema';
import { getDocumentSchema } from '../transforms/calm-editor-transformer';
import { useCanvasStore } from './canvas-store';
import { requestSchemas } from './sync-bridge';

let latestRequest = 0;

/** Sets what the panels offer from the release of the loaded document. Call it on each load. */
export async function refreshDocumentSchemas(): Promise<void> {
    const request = ++latestRequest;
    const ref = getDocumentSchema();
    const apply = (patternSchema?: string, localSchemas: LocalSchema[] = []) => {
        const { release } = selectCalmRelease(ref, patternSchema, localSchemas);
        useCanvasStore.setState({
            protocols: { release, values: protocolValues(release, localSchemas) },
            schemaOptions: { ref, patternSchema, localSchemas },
        });
    };
    // Answer at once from what is known, so the panel does not wait for the host.
    const known = useCanvasStore.getState().schemaOptions;
    apply(known.ref === ref ? known.patternSchema : undefined, known.localSchemas);
    const { patternSchema, localSchemas } = await requestSchemas(namesPattern(ref) ? ref : undefined);
    // Two documents can name the same pattern file, and each folder holds its own file
    if (request === latestRequest && getDocumentSchema() === ref) apply(patternSchema, localSchemas);
}
