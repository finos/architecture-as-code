import { useEffect, useMemo, useState } from 'react';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { parseCALMData } from '../../visualizer/components/reactflow/utils/calmTransformer.js';
import { ElkLayoutCancelled, ElkLayoutTimeout, layoutWithElk } from '../../visualizer/components/reactflow/utils/elkLayout.js';
import { resetElk, sharedElk } from '../../utils/elk.js';
import { usePresentationMode } from '../../theme/usePresentationMode.js';
import { useDiagramTextScale } from '../../theme/useDiagramTextScale.js';
import type { DiffSource, DiffSourceType } from '../model/diff-ui-types.js';
import { paneLayouts, unionGraph, type PaneLayout } from './utils/compareLayout.js';

/**
 * One ELK layout, as the main diagram has, of the nodes and edges of one version, or of two versions together, so that
 * a node in both versions stands in the same place in each pane. It gives a pane layout for each version: `undefined`
 * while a source is `null` (not loaded) or ELK runs, and `null` when the panes keep their own dagre layout: for a
 * pattern, as the pattern view does, or when ELK fails or times out.
 */
export function useCompareLayout(
    sourceType: DiffSourceType,
    first: DiffSource | null,
    second?: DiffSource | null,
): PaneLayout[] | null | undefined {
    const { presenting } = usePresentationMode();
    const { scale } = useDiagramTextScale();
    const request = useMemo(
        () => ({ sources: second === undefined ? [first] : [first, second], sourceType, presenting, scale }),
        [first, second, sourceType, presenting, scale],
    );
    const architecture = sourceType === 'Architectures';
    const complete = request.sources.every((source) => source !== null);
    const [result, setResult] = useState<{ request: typeof request; layouts: PaneLayout[] | null }>();

    useEffect(() => {
        if (!architecture || !complete) return;
        const graphs = request.sources.map((source) => parseCALMData(source as CalmArchitectureSchema));
        const sizing = { presenting: request.presenting, scale: request.scale };
        const { graph, sizes, keys } = unionGraph(graphs, sizing);
        const cancel = new AbortController();
        const done = (layouts: PaneLayout[] | null) => {
            if (!cancel.signal.aborted) setResult({ request, layouts });
        };
        void sharedElk()
            .then((elk) => {
                // A job that StrictMode or a newer request replaced before ELK loaded never reaches the worker.
                if (cancel.signal.aborted) throw new ElkLayoutCancelled('A newer layout replaced this one.');
                return layoutWithElk(graph.nodes, graph.edges, sizing, elk, sizes, cancel.signal);
            })
            .then((laid) => done(paneLayouts(graphs, laid, sizes, keys)))
            .catch((error: unknown) => {
                if (error instanceof ElkLayoutCancelled) return;
                if (error instanceof ElkLayoutTimeout) resetElk(error.elk);
                console.error('Automatic layout failed, so the comparison uses the basic layout:', error);
                done(null);
            });
        return () => cancel.abort();
    }, [request, architecture, complete]);

    if (!architecture) return null;
    return result?.request === request ? result.layouts : undefined;
}
