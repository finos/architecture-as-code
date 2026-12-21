import type { CanvasFeatureDefinition } from '../types';
import { useCanvasStore } from '../../stores/canvas-store';
import { inheritedControlsOf, validateCanvas, type StandardNodeControls } from './validate-canvas';
import { requestControlResolve, requestSchemas } from '../../stores/sync-bridge';
import { getDocumentSchema } from '../../transforms/calm-editor-transformer';
import { namesPattern } from '../../../core/calm-schemas';
import { getRequirementUrl, needsEnrichment, requirementCacheKey, type ControlEntry } from '../../panels/control-metadata';
import { withIssueCounts } from '../../transforms/canvas-edits';
import { isControlRef, isLocalControlPath } from '../../../extension/services/control-curie';
import type { CanvasFeatureRuntime } from '../types';
import { ValidationFeatureSurface } from './ValidationFeatureSurface';

function resolveRequirement(control: ControlEntry): Promise<void> {
    const ref = getRequirementUrl(control);
    // A local file can change, so it is resolved again each time.
    if (!ref || !isControlRef(ref)
        || (!isLocalControlPath(ref) && !needsEnrichment(control, useCanvasStore.getState().resolvedRequirements))) {
        return Promise.resolve();
    }
    return new Promise((done) => requestControlResolve(ref, (result) => {
        if (result.ok) useCanvasStore.getState().setResolvedRequirement(requirementCacheKey(ref, control.hubIdentity), result.parsed);
        done();
    }, control.hubIdentity));
}

let latestRequest = 0;

/** Writes results to shared state; it never changes the document. */
async function validate(runtime: CanvasFeatureRuntime): Promise<void> {
    const request = ++latestRequest;
    const standardNodes = () => useCanvasStore.getState().standardNodes as StandardNodeControls[];
    const ref = getDocumentSchema();
    const [{ patternSchema, localSchemas }] = await Promise.all([
        requestSchemas(namesPattern(ref) ? ref : undefined),
        ...inheritedControlsOf(runtime.getCurrentNodes(), standardNodes()).map(resolveRequirement),
    ]);

    // A newer request, for this or another document, has its own result.
    if (request !== latestRequest) return;

    const store = useCanvasStore.getState();
    const issues = validateCanvas({
        nodes: runtime.getCurrentNodes(),
        edges: runtime.getCurrentEdges(),
        documentControls: store.documentControls,
        flows: store.flows,
        resolvedRequirements: store.resolvedRequirements,
        standardNodes: standardNodes(),
        // Another document can be loaded while the host reads the pattern.
        patternSchema: getDocumentSchema() === ref ? patternSchema : undefined,
        localSchemas,
    });
    store.setValidationIssues(issues);
    store.setShowValidation(true);
    runtime.setNodes((current) => withIssueCounts(current, issues));
}

export const validationFeature: CanvasFeatureDefinition = {
    id: 'validation',
    toolbarActions: [
        {
            id: 'validate',
            label: 'Validate',
            group: 'validation',
            order: 10,
            execute: (runtime) => void validate(runtime),
        },
    ],
    surfaces: { overlay: ValidationFeatureSurface },
};