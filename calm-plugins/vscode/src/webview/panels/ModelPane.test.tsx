// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelPane } from './ModelPane';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const documentText = JSON.stringify({
    nodes: [{ 'unique-id': 'web', name: 'Web App', 'node-type': 'webclient' }, { 'unique-id': 'db', name: 'Ledger' }],
});

const onSelect = vi.fn();
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() => root.render(<ModelPane documentText={documentText} selected={[]} onSelect={onSelect} />));
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

const items = () => [...host.querySelectorAll('li')].map((item) => item.textContent);
const search = (value: string) => act(() => {
    const input = host.querySelector('input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
});
const nodesGroup = () => host.querySelector<HTMLButtonElement>('button[aria-expanded]')!;

describe('ModelPane', () => {
    it('lists the model and collapses a group', () => {
        expect(items()).toEqual(['Web App', 'Ledger']);

        act(() => nodesGroup().click());

        expect(items()).toEqual([]);
    });

    it('searches inside a collapsed group', () => {
        act(() => nodesGroup().click());

        search('ledg');

        expect(items()).toEqual(['Ledger']);
    });

    it('says when nothing matches', () => {
        search('zzz');

        expect(host.textContent).toContain('No matches.');
    });

    it('reports the row that is clicked', () => {
        act(() => host.querySelector<HTMLButtonElement>('li button')!.click());

        expect(onSelect).toHaveBeenCalledWith('nodes', expect.objectContaining({ id: 'web' }));
    });

    it('opens the group of a selection and marks its row', () => {
        act(() => nodesGroup().click());

        act(() => root.render(<ModelPane documentText={documentText} selected={['nodes:db']} onSelect={onSelect} />));

        expect(host.querySelector('[aria-current]')!.textContent).toBe('Ledger');
    });

    it('follows the document', () => {
        act(() => root.render(<ModelPane documentText='{"nodes":[{"unique-id":"new","name":"New"}]}' selected={[]} onSelect={onSelect} />));

        expect(items()).toEqual(['New']);
    });
});
