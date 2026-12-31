import type { LocalSchema } from '../../core/local-schema';
import { validateArchitecture, validateControls, type HostIssue, type ResolvedRequirements } from '../../webview/utils/validation';
import type { CalmArchitecture } from '../../webview/transforms/calm-editor-transformer';

/** A node that names a standard node and has no controls of its own, with the controls of that standard node. */
export interface Inherited {
    /** The index of the node in the document. */
    index: number;
    source: string;
    node: Record<string, unknown>;
}

/** What a check needs. It goes to another thread, so it holds only data. */
export interface ValidationInput {
    architecture: CalmArchitecture;
    inherited: Inherited[];
    requirements: ResolvedRequirements;
    patternSchema?: string;
    localSchemas: LocalSchema[];
}

/** Inherited controls are not in the document, so their issues point at the node. */
function inheritedIssues(inherited: Inherited[], requirements: ResolvedRequirements): HostIssue[] {
    return inherited.flatMap(({ index, source, node }) =>
        validateControls({ nodes: [node] } as unknown as CalmArchitecture, requirements).map((issue) => ({
            ...issue,
            message: `${issue.message} (inherited from standard node "${source}")`,
            path: `/nodes/${index}`,
        })));
}

export function checkDocument({ architecture, inherited, requirements, patternSchema, localSchemas }: ValidationInput): HostIssue[] {
    return [
        ...validateArchitecture(architecture, requirements, { patternSchema, localSchemas }),
        ...inheritedIssues(inherited, requirements),
    ];
}
