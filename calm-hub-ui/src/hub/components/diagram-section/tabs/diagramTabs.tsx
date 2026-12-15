import { IoEyeOutline, IoGitNetworkOutline } from 'react-icons/io5';
import { UsedByPanel } from '../used-by/UsedByPanel.js';
import { USED_BY_TOOLTIP, usedByLabel } from '../used-by/usedBy.js';
import { DEFAULT_DIAGRAM_TAB_ID, EXTENSION_PARAM, EXTENSIONS_TAB_ID, JSON_LENS_ID, LENS_PARAM, type DiagramTab } from './diagramTabRegistry.js';
import type { Data } from '../../../../model/calm.js';
import type { ExtensionContext } from '../../../../model/extensions.js';

/**
 * Old `?tab=` values, and the query that replaces each. JSON became a lens, and the Extensions tab the inspector beside
 * the diagram. The Decorators and Deployments tabs became decorator views on the diagram, so their filters are dropped.
 */
export const DIAGRAM_TAB_REDIRECTS: Readonly<Record<string, Record<string, string | null>>> = {
    decorators: { tab: DEFAULT_DIAGRAM_TAB_ID, type: null, schema: null },
    deployments: { tab: DEFAULT_DIAGRAM_TAB_ID, type: null, schema: null },
    json: { tab: DEFAULT_DIAGRAM_TAB_ID, [LENS_PARAM]: JSON_LENS_ID },
    [EXTENSIONS_TAB_ID]: { tab: DEFAULT_DIAGRAM_TAB_ID, [EXTENSION_PARAM]: '' },
};

export const extensionContext = (data: Data, selectedElement?: string): ExtensionContext => {
    const resourceType = data.calmType.toLowerCase();
    return {
        namespace: data.name,
        resource: `${resourceType}/${data.id}`,
        resourceType,
        resourceId: data.id,
        version: data.version,
        selectedElement,
    };
};

/** The tabs of the diagram section, in display order. */
export const DIAGRAM_TABS: readonly DiagramTab[] = [
    {
        id: DEFAULT_DIAGRAM_TAB_ID,
        label: 'Diagram',
        icon: IoEyeOutline,
        render: ({ diagram }) => <div className="w-full h-full">{diagram}</div>,
    },
    {
        id: 'used-by',
        label: ({ usedBy }) => usedByLabel(usedBy),
        title: USED_BY_TOOLTIP,
        icon: IoGitNetworkOutline,
        isVisible: ({ isArchitecture, patternName }) => !isArchitecture && patternName !== undefined,
        render: ({ usedBy }) => <UsedByPanel state={usedBy} />,
    },
];
