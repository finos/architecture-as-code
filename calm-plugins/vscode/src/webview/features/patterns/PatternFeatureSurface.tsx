import React, { useEffect, useState } from 'react';
import { useCanvasStore } from '../../stores/canvas-store';
import { flowToCalm } from '../../transforms/calm-editor-transformer';
import { notifyCanvasChanged } from '../../stores/sync-bridge';
import { acceptEdit } from '../../stores/schema-guard';
import { applyPatternTo, withPattern } from './merge-pattern';
import type { CanvasFeatureRuntime } from '../types';
import { PatternPicker } from '../../panels/PatternPicker';
import { openPatternPicker } from './commands';

export function PatternFeatureSurface({ runtime }: { runtime: CanvasFeatureRuntime }) {
    const [mode, setMode] = useState<'new' | 'apply' | null>(null);
    const patterns = useCanvasStore((state) => state.loadedPatterns);

    // Toolbar commands target this feature without making the core know about its picker state.
    useEffect(() => openPatternPicker.subscribe(setMode), []);

    const handleApply = (pattern: any, patternId?: string) => {
        const applying = mode === 'apply';
        setMode(null);
        // Runs on the canvas as it is then, and not at all if the document reloads first
        runtime.afterSchemas(() => {
            // The file can have become read-only while the picker was open
            if (useCanvasStore.getState().readonlyMode) return;
            const current = flowToCalm(
                runtime.getCurrentNodes(),
                runtime.getCurrentEdges(),
                useCanvasStore.getState().documentControls,
                useCanvasStore.getState().flows,
            ) as Record<string, unknown>;
            let architecture: Record<string, unknown> = pattern;
            if (applying && patternId) architecture = applyPatternTo(current, pattern, patternId);
            else if (patternId) architecture = withPattern(pattern, patternId);

            // A new document from a pattern replaces the text. A merge changes it.
            const json = applying && patternId ? runtime.editedDocument(architecture) : JSON.stringify(architecture, null, 2);
            // Against the text of the file: the rebuilt document can fail where the file passes
            const base = runtime.documentText();
            if (acceptEdit(base, json)) {
                runtime.loadArchitecture(json);
                notifyCanvasChanged(json, base);
            }
        });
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