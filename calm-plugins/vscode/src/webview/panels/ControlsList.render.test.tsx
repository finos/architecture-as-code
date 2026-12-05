// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ControlsList } from './ControlsList';
import { useCanvasStore } from '../stores/canvas-store';
import type { ControlEntry } from './control-metadata';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REF = './controls/rate-limit.json';

const controls: Record<string, ControlEntry> = {
    'rate-limit': {
        description: 'Limit request rate',
        requirements: [{ 'requirement-url': REF }],
    },
};

const render = (expandControl: string | null, list = controls): string => {
    const el = document.createElement('div');
    const root = createRoot(el);
    act(() => root.render(<ControlsList controls={list} onUpdate={() => {}} expandControl={expandControl} />));
    const html = el.innerHTML;
    act(() => root.unmount());
    return html;
};

describe('ControlsList', () => {
    beforeEach(() => {
        useCanvasStore.getState().setResolvedRequirement(REF, {
            identity: { controlId: 'rate-limit', name: 'Rate Limit', description: '' },
            properties: { 'max-rps': { type: 'integer', required: true } },
        });
    });

    afterEach(() => useCanvasStore.setState({ resolvedRequirements: {} }));

    it('is collapsed when no control is requested', () => {
        const html = render(null);
        expect(html).not.toContain('Rate Limit');
        expect(html).not.toContain('max-rps');
    });

    it('expands the section and the requested control', () => {
        const html = render('rate-limit');
        expect(html).toContain('Rate Limit');
        expect(html).toContain('max-rps');
        expect(html).toContain('type="number"');
    });

    it('expands the section but no control when the requested key is unknown', () => {
        const html = render('missing');
        expect(html).toContain('Rate Limit');
        expect(html).not.toContain('max-rps');
    });

    it('reads properties from the resolved requirement, not a metadata.validation copy', () => {
        useCanvasStore.setState({ resolvedRequirements: {} });
        const html = render('rate-limit', {
            'rate-limit': {
                ...controls['rate-limit'],
                metadata: {
                    validation: {
                        identity: { controlId: 'rate-limit', name: 'Rate Limit', description: '' },
                        properties: { 'max-rps': { type: 'integer', required: true } },
                    },
                },
            },
        });
        expect(html).not.toContain('Rate Limit');
        expect(html).not.toContain('max-rps');
        expect(html).toContain('Enter value...');
    });
});
