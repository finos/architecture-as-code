export interface StandardNodeDef {
    id: string;
    name: string;
    controls: Record<string, unknown>;
    category?: string;
    categoryPath?: string[];
    nodeType?: string;
    description?: string;
    /** Absolute path of the workspace file. */
    filePath?: string;
    /** Files of the same name in the other folder, which this entry takes the place of. */
    hides?: string[];
    /** The whole node that a drop copies. `null` when a Hub Standard holds none. */
    template?: Record<string, unknown> | null;
    /** Hub namespace — present when this node was fetched from a remote CalmHub. */
    namespace?: string;
    /** Latest version string — present when this node was fetched from a remote CalmHub. */
    sha?: string;
    /** All versions reported by the Hub, so a saved CURIE can still identify its resource. */
    versions?: string[];
    /** Hub string resource ID, used for version and definition API calls. */
    hubId?: string;
    /** Folder path and variant that disambiguate same-named GitHub resources. */
    tags?: { path?: string; variant?: string };
}

/** A locally-authored standalone control requirement discovered under `controls/`. */
export interface LocalControlDef {
    /** File stem, e.g. "micro-segmentation". */
    id: string;
    /** `properties.control-id.const` from the requirement schema. */
    controlId: string;
    /** `properties.name.const`. */
    name: string;
    /** `properties.description.const`. */
    description: string;
    /** Absolute path on disk. */
    filePath: string;
    /** Normalized workspace-relative path — used for local file resolution. */
    relativePath: string;
    /** Domain derived from the first subdirectory under `controls/`, if any. */
    domain?: string;
}

export interface PatternEntry {
    id: string;
    name: string;
    description: string;
    category: string;
    schema: unknown;
    sha?: string;
}
