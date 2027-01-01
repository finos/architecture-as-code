// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PatternPicker } from './PatternPicker';
import { requestStandards } from '../stores/sync-bridge';
import { useCanvasStore } from '../stores/canvas-store';

vi.mock('../stores/sync-bridge', () => ({ requestStandards: vi.fn() }));

const url = 'https://hub.example.com/calm/namespaces/acme/standards/payments/versions/1.0.0';
const pattern = { id: 'p', name: 'Payments pattern', description: '', category: '', schema: { properties: { nodes: { prefixItems: [{ $ref: url }] } } } };

describe('PatternPicker with a Standard', () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    let shown = true;

    const apply = () => {
        render(<PatternPicker visible patterns={[pattern]} onApply={onApply} onClose={onClose} holdDocument={() => () => shown} />);
        fireEvent.click(screen.getByText('Payments pattern'));
    };
    const read = (entries: [string, { node: Record<string, unknown>; definitionId: string }][]) =>
        vi.mocked(requestStandards).mockResolvedValue(new Map(entries));

    beforeEach(() => {
        shown = true;
        onApply.mockClear();
        useCanvasStore.setState({ rejectedEdit: null, documentText: '', standardNodes: [] });
    });
    afterEach(cleanup);

    it('asks the host for the Standards and then applies the pattern', async () => {
        read([[url, { node: { 'unique-id': 'x', 'node-type': 'service', name: 'Pay' }, definitionId: 'acme:standards:payments@1.0.0' }]]);
        apply();

        expect(requestStandards).toHaveBeenCalledWith([url]);
        await vi.waitFor(() => expect(onApply).toHaveBeenCalled());
        expect(onApply.mock.calls[0]![0].nodes[0]['definition-id']).toBe('acme:standards:payments@1.0.0');
    });

    it('does not apply when a node cannot be built, and says so', async () => {
        read([]);
        apply();

        await vi.waitFor(() => expect(useCanvasStore.getState().rejectedEdit?.[0]).toContain('could not be read'));
        expect(onApply).not.toHaveBeenCalled();
    });

    it('says that it reads, and applies nothing after the user closes it', async () => {
        let answer: (value: Map<string, never>) => void = () => {};
        vi.mocked(requestStandards).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
        apply();

        expect(screen.getByRole('status').textContent).toContain('Reading');
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText('×'));
        answer(new Map());
        await new Promise((resolve) => setTimeout(resolve));

        expect(onApply).not.toHaveBeenCalled();
        expect(useCanvasStore.getState().rejectedEdit).toBeNull();
    });

    it('does not apply to another document', async () => {
        read([[url, { node: { 'node-type': 'service' }, definitionId: 'd' }]]);
        shown = false;
        apply();

        await vi.waitFor(() => expect(useCanvasStore.getState().rejectedEdit?.[0]).toContain('document changed'));
        expect(onApply).not.toHaveBeenCalled();
    });
});
