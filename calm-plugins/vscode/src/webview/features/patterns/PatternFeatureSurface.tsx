import React, { useEffect, useState } from 'react';
import { useCanvasStore } from '../../stores/canvas-store';
import { flowToCalm } from '../../transforms/calm-editor-transformer';
import { notifyCanvasChanged } from '../../stores/sync-bridge';
import { acceptEdit } from '../../stores/schema-guard';
import { whenSchemasKnown } from '../../stores/document-schemas';
import { applyPatternTo, withPattern } from './merge-pattern';
import type { CanvasFeatureRuntime } from '../types';
import { PatternPicker } from '../../panels/PatternPicker';
import { openPatternPicker } from './commands';

export function PatternFeatureSurface({ runtime }: { runtime: CanvasFeatureRuntime }) {
    const [mode, setMode] = useState<'new' | 'apply' | null>(null);
    const patterns = useCanvasStore((state) => state.loadedPatterns);

    // Toolbar commands target this feature without making the core know about its picker state.
    useEffect(() => openPatternPicker.subscribe(setMode), []);

    const handleApply = async (pattern: any, patternId?: string) => {
        const applying = mode === 'apply';
        setMode(null);
        // The guard needs the schemas of the document
        await whenSchemasKnown();
        const current = flowToCalm(
            runtime.nodes,
            runtime.edges,
            useCanvasStore.getState().documentControls,
            useCanvasStore.getState().flows,
        ) as Record<string, unknown>;
        const before = JSON.stringify(current);
        let architecture: Record<string, unknown> = pattern;
        if (applying && patternId) architecture = applyPatternTo(current, pattern, patternId);
        else if (patternId) architecture = withPattern(pattern, patternId);

        const json = JSON.stringify(architecture, null, 2);
        if (acceptEdit(before, json)) {
            runtime.loadArchitecture(json);
            notifyCanvasChanged(json);
        }
    };

    return (
        <PatternPicker
            visible={mode !== null}
            mode={mode ?? 'new'}
            patterns={patterns as any[]}
            onApply={handleApply}
            onClose={() => setMode(null)}
        />
    );
}