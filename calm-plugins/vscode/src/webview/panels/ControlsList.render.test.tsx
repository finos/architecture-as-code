// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ControlsList } from './ControlsList';
import { useCanvasStore } from '../stores/canvas-store';
import { requirementCacheKey, type ControlEntry } from './control-metadata';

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

    it('locks the resolved fields of a requirement that cannot be written, and says why', () => {
        const html = render('rate-limit', {
            'rate-limit': {
                description: 'd',
                requirements: [{ 'requirement-url': REF, 'config-url': 5 as never, config: { 'max-rps': 10 } }],
            },
        });

        expect(html).toContain('The requirements of this control are not valid.');
        expect(html).toContain('max-rps');
        expect(html).toContain('>10</p>');
        expect(html).not.toContain('type="number"');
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
    });

    it('shows a note, not a Value box that would replace the config, while the requirement is unresolved', () => {
        useCanvasStore.setState({ resolvedRequirements: {} });
        const html = render('rate-limit');
        expect(html).toContain('Requirement not resolved');
        expect(html).not.toContain('Enter value...');
    });

    it('keeps the Value box for a control without a requirement-url', () => {
        const html = render('custom', { custom: { description: '', requirements: [{ 'requirement-url': '' }] } });
        expect(html).toContain('Enter value...');
    });

    it('reads the requirement of a tagged control by its Hub identity', () => {
        const CURIE = 'finos:controls:api@abc1234';
        const identity = (path: string) => ({ domain: 'finos', controlName: 'api', hubId: 'api', path });
        useCanvasStore.getState().setResolvedRequirement(requirementCacheKey(CURIE, identity('team-a')), {
            identity: { controlId: 'api', name: 'API A', description: '' },
            properties: { port: { type: 'integer', required: true } },
        });
        useCanvasStore.getState().setResolvedRequirement(requirementCacheKey(CURIE, identity('team-b')), {
            identity: { controlId: 'api', name: 'API B', description: '' },
            properties: { region: { type: 'string', required: true } },
        });
        const html = render('a', {
            a: { requirements: [{ 'requirement-url': CURIE }], hubIdentity: identity('team-a') },
        });
        expect(html).toContain('port');
        expect(html).not.toContain('region');
    });
});
