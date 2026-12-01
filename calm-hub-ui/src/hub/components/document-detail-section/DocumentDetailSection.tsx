import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IoGridOutline, IoGitNetworkOutline, IoPlayOutline, IoCodeOutline, IoCubeOutline } from 'react-icons/io5';
import Markdown from 'react-markdown';
import { CalmCore } from '@finos/calm-models/model';
import type { Architecture } from '@finos/calm-models/model';
import type { CalmCoreSchema } from '@finos/calm-models/types';
import { Data, isSlug } from '../../../model/calm.js';
import { CalmService } from '../../../service/calm-service.js';
import { sortVersionsDescending } from '../../../model/version.js';
import { JsonRenderer } from '../json-renderer/JsonRenderer.js';
import { SectionHeader } from '../section-header/SectionHeader.js';
import { TimelineBar } from '../diagram-section/timeline/TimelineBar.js';
import { momentsFromVersions } from '../diagram-section/timeline/timelineMoments.js';
import { FlowSequenceDiagram } from '../flow-sequence-diagram/FlowSequenceDiagram.js';
import { FlowArchitectureDiagram } from '../flow-sequence-diagram/FlowArchitectureDiagram.js';
import { useVersionStamps } from '../../../hooks/useVersionStamps.js';

type FlowViewMode = 'sequence' | 'architecture' | 'raw';

type ArchitectureViewState =
    | { status: 'loading' }
    | { status: 'ready'; data: CalmCoreSchema }
    | { status: 'not-matching'; message: string }
    | { status: 'error'; message: string };

const DEFAULT_ARCHITECTURE_VERSION = '1.0.0';
const ARCHITECTURE_LOADING: ArchitectureViewState = { status: 'loading' };
const NO_VERSIONS: string[] = [];

interface DocumentDetailSectionProps {
    data?: Data;
}

function getDisplayName(data: Data): string {
    const headingMatch = (data.data as string).match(/^#\s+(.+)$/m);
    return headingMatch ? headingMatch[1] : data.id;
}

// The GitHub backend serves a standard's .md sibling as a plain string; JSON documents
// arrive parsed as objects, or as a string that opens with "{".
function isMarkdownContent(data: Data): boolean {
    return typeof data.data === 'string' && !data.data.trimStart().startsWith('{');
}

function calmTypeToUrlSegment(calmType: string): string {
    switch (calmType) {
        case 'Standards': return 'standards';
        case 'Flows': return 'flows';
        default: return calmType.toLowerCase();
    }
}

export function DocumentDetailSection({ data }: DocumentDetailSectionProps) {
    const navigate = useNavigate();
    const calmService = useMemo(() => new CalmService(), []);
    const [flowView, setFlowView] = useState<FlowViewMode>('sequence');
    // Results are kept with the document they were fetched for, so a new document
    // starts from the loading state during render.
    const [loadedVersions, setLoadedVersions] = useState<{ source: Data; versions: string[] } | null>(null);
    const [loadedArchitecture, setLoadedArchitecture] = useState<{ source: Data; state: ArchitectureViewState } | null>(null);
    const versions = data && loadedVersions?.source === data ? loadedVersions.versions : NO_VERSIONS;
    const versionStamps = useVersionStamps(data?.name, data ? calmTypeToUrlSegment(data.calmType) : undefined, data?.id,
        versions);
    const architectureViewState =
        data && loadedArchitecture?.source === data ? loadedArchitecture.state : ARCHITECTURE_LOADING;

    useEffect(() => {
        if (!data) return;
        let cancelled = false;
        let fetchPromise: Promise<string[]>;
        if (isSlug(data.id)) {
            fetchPromise = calmService.fetchVersionsByCustomId(data.name, data.id, data.calmType);
        } else if (data.calmType === 'Standards') {
            fetchPromise = calmService.fetchStandardVersions(data.name, data.id);
        } else if (data.calmType === 'Flows') {
            fetchPromise = calmService.fetchFlowVersions(data.name, data.id);
        } else {
            return;
        }
        fetchPromise
            .then(sortVersionsDescending)
            .catch((): string[] => [])
            .then((list) => { if (!cancelled) setLoadedVersions({ source: data, versions: list }); });
        return () => { cancelled = true; };
    }, [calmService, data]);

    // Fetch the architecture that the flow draws over. CALM has no link from a flow to
    // its architecture. This code fetches all architectures in the namespace and selects
    // the one whose relationships best match the flow's transition ids. The match is a
    // heuristic and can select the wrong architecture. See #2950 for the schema work.
    useEffect(() => {
        if (!data || data.calmType !== 'Flows') return;
        let cancelled = false;
        const setArchitectureViewState = (state: ArchitectureViewState) =>
            setLoadedArchitecture({ source: data, state });
        (async () => {
            try {
                const archs = await calmService.fetchArchitectureSummaries(data.name);
                if (cancelled) return;
                if (!archs || archs.length === 0) {
                    setArchitectureViewState({ status: 'not-matching', message: 'No architectures found in this namespace' });
                    return;
                }
                const flowData = data.data as { transitions?: { 'relationship-unique-id': string }[] } | undefined;
                const flowRelIds = new Set((flowData?.transitions || []).map(t => t['relationship-unique-id']));

                let bestArch: CalmCoreSchema | null = null;
                let bestCount = 0;

                const archResults = await Promise.all(archs.map(async (arch) => {
                    let version = DEFAULT_ARCHITECTURE_VERSION;
                    try {
                        const versions = await calmService.fetchArchitectureVersions(data.name, String(arch.id));
                        if (versions && versions.length > 0) {
                            version = sortVersionsDescending(versions)[0];
                        }
                    } catch {
                        // Fall back to the default version if the lookup fails.
                    }
                    const result = await calmService.fetchArchitecture(data.name, String(arch.id), version);
                    return result?.data as CalmCoreSchema | undefined;
                }));

                if (cancelled) return;

                for (const archDoc of archResults) {
                    const matchCount = (archDoc?.relationships || [])
                        .filter(r => flowRelIds.has(r['unique-id'])).length;
                    if (matchCount > bestCount) {
                        bestCount = matchCount;
                        bestArch = archDoc ?? null;
                    }
                }

                if (!cancelled) {
                    setArchitectureViewState(bestArch
                        ? { status: 'ready', data: bestArch }
                        : { status: 'not-matching', message: 'No matching architecture found for this flow' });
                }
            } catch (err) {
                if (!cancelled) {
                    console.error('Failed to fetch architecture for flow overlay:', err);
                    setArchitectureViewState({ status: 'error', message: 'Failed to load architecture' });
                }
            }
        })();
        return () => { cancelled = true; };
    }, [calmService, data]);

    // This hook must stay above any early return. The hook count must not change
    // between renders.
    const architectureData = architectureViewState.status === 'ready' ? architectureViewState.data : null;
    const architecture: Architecture | null = useMemo(() => {
        if (!architectureData) return null;
        try {
            return CalmCore.fromSchema(architectureData);
        } catch (err) {
            console.error('Failed to parse architecture into CalmCore:', err);
            return null;
        }
    }, [architectureData]);

    // `versions` is newest-first. momentsFromVersions reverses it, so the bar reads
    // oldest (left) to newest (right), as on the architecture view.
    const timelineMoments = useMemo(() => momentsFromVersions(versions), [versions]);

    if (!data) return null;

    const isFlow = data.calmType === 'Flows';
    const isMarkdown = isMarkdownContent(data);

    // The route carries only the id, which is usually numeric. The breadcrumb shows
    // the document name and a singular type label: "finos / Flow / Payments / 1.0.0".
    const displayName = isFlow ? data.data?.name : isMarkdown ? getDisplayName(data) : undefined;
    const typeLabel = isFlow ? 'Flow'
        : data.calmType === 'Standards' ? 'Standard'
            : undefined;

    const handleVersionChange = (version: string) => {
        if (version === data.version) return;
        navigate(`/${data.name}/${calmTypeToUrlSegment(data.calmType)}/${data.id}/${version}`);
    };

    const getIcon = () => {
        switch (data.calmType) {
            case 'Patterns':
                return <IoGridOutline className="text-accent" />;
            case 'Flows':
                return <IoGitNetworkOutline className="text-accent" />;
            default:
                return null;
        }
    };

    const tabClass = (mode: FlowViewMode) =>
        `flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${flowView === mode ? 'bg-primary text-primary-content' : 'text-base-content/50 hover:text-base-content'}`;

    const flowToggle = isFlow ? (
        <div role="tablist" className="inline-flex rounded-lg bg-base-300 p-0.5">
            <button type="button" role="tab" aria-label="Sequence Diagram" aria-selected={flowView === 'sequence'}
                title="Sequence Diagram" className={tabClass('sequence')} onClick={() => setFlowView('sequence')}>
                <IoPlayOutline size={14} /> Sequence
            </button>
            <button type="button" role="tab" aria-label="Architecture View" aria-selected={flowView === 'architecture'}
                title="Architecture View" className={tabClass('architecture')} onClick={() => setFlowView('architecture')}>
                <IoCubeOutline size={14} /> Architecture
            </button>
            <button type="button" role="tab" aria-label="Raw JSON" aria-selected={flowView === 'raw'}
                title="Raw JSON" className={tabClass('raw')} onClick={() => setFlowView('raw')}>
                <IoCodeOutline size={14} /> JSON
            </button>
        </div>
    ) : undefined;

    return (
        <div className="w-full h-full py-4 pl-2 pr-4">
            <div className="h-full bg-base-100 rounded-box overflow-hidden flex flex-col shadow-xl">
                <SectionHeader
                    icon={getIcon()}
                    namespace={data.name}
                    id={data.id}
                    version={data.version}
                    typeSegment={calmTypeToUrlSegment(data.calmType)}
                    typeLabel={typeLabel}
                    displayName={displayName}
                    showVersion={false}
                    rightContent={flowToggle}
                />

                <div className="flex-1 min-h-0 overflow-auto bg-base-200">
                    {isFlow && flowView === 'sequence' ? (
                        <FlowSequenceDiagram flowJson={data.data ?? {}} architecture={architecture} />
                    ) : isFlow && flowView === 'architecture' ? (
                        architectureViewState.status === 'loading'
                            ? <div className="flex items-center justify-center h-full text-base-content/50">Loading architecture...</div>
                            : architectureViewState.status === 'ready'
                                ? <FlowArchitectureDiagram flowJson={data.data ?? {}} architectureJson={architectureData} architecture={architecture} />
                                : <div className="flex items-center justify-center h-full text-base-content/50">{architectureViewState.message}</div>
                    ) : isMarkdown ? (
                        <div className="prose prose-sm max-w-none p-6 bg-base-100">
                            <Markdown>{data.data as string}</Markdown>
                        </div>
                    ) : (
                        <JsonRenderer json={data} />
                    )}
                </div>

                {timelineMoments.length > 0 && (
                    <TimelineBar
                        moments={timelineMoments}
                        currentVersion={data.version}
                        versionStamps={versionStamps}
                        displayName={displayName}
                        onNavigate={handleVersionChange}
                    />
                )}
            </div>
        </div>
    );
}
