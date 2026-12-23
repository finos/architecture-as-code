import { useEffect, useMemo, useState } from 'react';
import { diffArchitectures } from '@finos/calm-models/diff';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { DiffGraph } from '../../diff/components/DiffGraph.js';
import { useCompareLayout } from '../../diff/components/useCompareLayout.js';
import { CompareView, LayingOut } from '../../hub/components/diagram-section/compare/CompareView.js';
import { fetchVersionData } from '../../hub/components/diagram-section/compare/compareData.js';
import { InlineDiffSummary } from '../../hub/components/diagram-section/timeline/InlineDiffSummary.js';
import { CalmService } from '../../service/calm-service.js';
import { ExtensionProposal } from './proposal.js';
import '../../diff/Diff.css';

type Base = { status: 'none' } | { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; document: CalmArchitectureSchema };

interface ProposalDiagramProps {
    proposal: ExtensionProposal;
    calmService?: CalmService;
    /** The document to compare with, in place of the base version that Hub holds now. */
    base?: { version: string; document: Record<string, unknown> };
}

/**
 * The proposed diagram. With a base version in the target, the base and the proposal side by side with the changes
 * marked, and a list of the changes. The base is read with the user's own read access.
 */
export function ProposalDiagram({ proposal, calmService, base: given }: ProposalDiagramProps) {
    const service = useMemo(() => calmService ?? new CalmService(), [calmService]);
    const { namespace, id } = proposal.target ?? {};
    const baseVersion = given?.version ?? proposal.target?.baseVersion;
    const hasBase = !!(namespace && id && baseVersion);
    const [fetched, setBase] = useState<Base>(hasBase ? { status: 'loading' } : { status: 'none' });
    const givenDocument = given?.document;
    const base = useMemo<Base>(
        () => (givenDocument ? { status: 'loaded', document: givenDocument as CalmArchitectureSchema } : fetched),
        [givenDocument, fetched]
    );

    useEffect(() => {
        if (givenDocument || !namespace || !id || !baseVersion) return;
        let cancelled = false;
        fetchVersionData(service, namespace, 'Architectures', id, baseVersion)
            .then((data) => {
                if (cancelled) return;
                setBase(data.data ? { status: 'loaded', document: data.data as CalmArchitectureSchema } : { status: 'failed' });
            })
            .catch(() => {
                if (!cancelled) setBase({ status: 'failed' });
            });
        return () => {
            cancelled = true;
        };
    }, [givenDocument, service, namespace, id, baseVersion]);

    const proposed = proposal.document as CalmArchitectureSchema;
    // The proposal alone, also while the base loads, so it shows at once. CompareView lays out the comparison itself.
    const soloLayouts = useCompareLayout('Architectures', base.status === 'loaded' ? null : proposed);
    const diff = useMemo(() => (base.status === 'loaded' ? diffArchitectures(base.document, proposed) : null), [base, proposed]);

    if (base.status === 'loaded') {
        return (
            <div className="flex flex-col gap-3">
                <div className="h-[45vh] min-h-64 shrink-0 border border-base-300 rounded-lg" data-testid="proposal-compare">
                    <CompareView calmType="Architectures" versionA={baseVersion!} versionB="Proposed" sourceA={base.document} sourceB={proposed} diffResult={diff} />
                </div>
                <div className="overflow-x-auto">
                    <InlineDiffSummary diffResult={diff} />
                </div>
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-2">
            {base.status === 'loading' && <p className="text-sm text-base-content/70 m-0">Loading version {baseVersion} to compare…</p>}
            {base.status === 'failed' && (
                <p role="status" className="text-sm text-warning m-0">
                    Version {baseVersion} could not be read, so the changes are not shown.
                </p>
            )}
            <div className="h-[45vh] min-h-64 shrink-0 border border-base-300 rounded-lg overflow-hidden" data-testid="proposal-diagram">
                {soloLayouts === undefined
                    ? <LayingOut />
                    : <DiffGraph source={proposed} sourceType="Architectures" diffResult={null} isFirst={false} layout={soloLayouts?.[0]} />}
            </div>
        </div>
    );
}
