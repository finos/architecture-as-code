import { namesPattern, protocolValues, selectCalmRelease } from '../../core/calm-schemas';
import type { LocalSchema } from '../../core/local-schema';
import { getDocumentSchema } from '../transforms/calm-editor-transformer';
import { useCanvasStore } from './canvas-store';
import { requestSchemas } from './sync-bridge';

let latestRequest = 0;
let openRequest: Promise<void> | undefined;

/** Set while the host reads the schemas of the loaded document. A check that needs them waits for it. */
export function whenSchemasKnown(): Promise<void> | undefined {
    return openRequest;
}

/** Sets what the panels offer from the release of the loaded document. Call it on each load. */
export function refreshDocumentSchemas(): Promise<void> {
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
    let answered = false;
    const answer = ({ patternSchema, localSchemas }: { patternSchema?: string; localSchemas: LocalSchema[] }) => {
        if (answered) return;
        answered = true;
        // Two documents can name the same pattern file, and each folder holds its own file
        if (request === latestRequest && getDocumentSchema() === ref) apply(patternSchema, localSchemas);
        if (openRequest === done) openRequest = undefined;
    };
    const done: Promise<void> = requestSchemas(namesPattern(ref) ? ref : undefined, answer).then(answer);
    openRequest = done;
    return done;
}
