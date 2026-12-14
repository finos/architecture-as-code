import { useEffect, useMemo, useState } from 'react';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { parseCALMData } from '../../visualizer/components/reactflow/utils/calmTransformer.js';
import { ElkLayoutCancelled, ElkLayoutTimeout, layoutWithElk } from '../../visualizer/components/reactflow/utils/elkLayout.js';
import { resetElk, sharedElk } from '../../utils/elk.js';
import { usePresentationMode } from '../../theme/usePresentationMode.js';
import { useDiagramTextScale } from '../../theme/useDiagramTextScale.js';
import type { DiffSource, DiffSourceType } from '../model/diff-ui-types.js';
import { compareLayout, unionGraph, type CompareLayout } from './utils/compareLayout.js';

/**
 * One ELK layout, as the main diagram has, of the nodes and edges of every version given, so that a node in two
 * versions stands in the same place in each pane. `undefined` while a source is missing or ELK runs; `null` when the
 * panes keep their own dagre layout: for a pattern, as the pattern view does, or when ELK fails or times out.
 */
export function useCompareLayout(sourceType: DiffSourceType, ...sources: (DiffSource | null)[]): CompareLayout | null | undefined {
    const { presenting } = usePresentationMode();
    const { scale } = useDiagramTextScale();
    const [sourceA, sourceB] = sources;
    const count = sources.length;
    const request = useMemo(
        () => ({ sources: [sourceA, sourceB].slice(0, count), sourceType, presenting, scale }),
        [sourceA, sourceB, count, sourceType, presenting, scale],
    );
    const architecture = sourceType === 'Architectures';
    const complete = request.sources.every((source) => source !== null);
    const [result, setResult] = useState<{ request: typeof request; layout: CompareLayout | null }>();

    useEffect(() => {
        if (!architecture || !complete) return;
        const graphs = request.sources.map((source) => parseCALMData(source as CalmArchitectureSchema));
        const sizing = { presenting: request.presenting, scale: request.scale };
        const { graph, sizes } = unionGraph(graphs, sizing);
        let current = true;
        const cancel = new AbortController();
        const done = (layout: CompareLayout | null) => {
            if (current) setResult({ request, layout });
        };
        if (graph.nodes.length === 0) {
            void Promise.resolve(null).then(done);
        } else {
            void sharedElk()
                .then((elk) => layoutWithElk(graph.nodes, graph.edges, sizing, elk, sizes, cancel.signal))
                .then((laid) => done(compareLayout(laid, sizes)))
                .catch((error: unknown) => {
                    if (error instanceof ElkLayoutCancelled) return;
                    if (error instanceof ElkLayoutTimeout) resetElk(error.elk);
                    console.error('Automatic layout failed, so the comparison uses the basic layout:', error);
                    done(null);
                });
        }
        return () => {
            current = false;
            cancel.abort();
        };
    }, [request, architecture, complete]);

    if (!architecture) return null;
    return result?.request === request ? result.layout : undefined;
}
