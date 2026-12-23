// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Sidebar } from './Sidebar';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const panes = [
    { id: 'first', title: 'First', content: <input defaultValue="" /> },
    { id: 'second', title: 'Second', content: <span>second body</span> },
];

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

const headers = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-controls]')];
const body = (id: string) => host.querySelector<HTMLDivElement>(`#calm-pane-${id}`)!;

describe('Sidebar', () => {
    it('shows each pane open with its title', () => {
        act(() => root.render(<Sidebar panes={panes} />));

        expect(headers().map((h) => h.textContent)).toEqual(['▾First', '▾Second']);
        expect(headers().every((h) => h.getAttribute('aria-expanded') === 'true')).toBe(true);
        expect(body('first').hidden).toBe(false);
    });

    it('collapses one pane and keeps its content state', () => {
        act(() => root.render(<Sidebar panes={panes} />));
        body('first').querySelector('input')!.value = 'typed';

        act(() => headers()[0].click());

        expect(headers()[0].getAttribute('aria-expanded')).toBe('false');
        expect(body('first').hidden).toBe(true);
        expect(body('second').hidden).toBe(false);

        act(() => headers()[0].click());

        expect(body('first').hidden).toBe(false);
        expect(body('first').querySelector('input')!.value).toBe('typed');
    });

    it('moves height between two open panes, down to a minimum', () => {
        act(() => root.render(<Sidebar panes={panes} />));
        const sections = [...host.querySelectorAll<HTMLElement>('section')];
        sections.forEach((section) => Object.defineProperty(section, 'offsetHeight', { value: 200, configurable: true }));
        const press = (key: string) => act(() => {
            host.querySelector('[role="separator"]')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        });

        press('ArrowDown');
        expect(sections.map((s) => s.style.flexGrow)).toEqual(['220', '180']);

        sections.forEach((section, i) => Object.defineProperty(section, 'offsetHeight', { value: [330, 70][i], configurable: true }));
        press('ArrowDown');
        expect(sections.map((s) => s.style.flexGrow)).toEqual(['340', '60']);
    });

    it('has no resize line next to a collapsed pane', () => {
        act(() => root.render(<Sidebar panes={panes} />));

        act(() => headers()[0].click());

        expect(host.querySelector('[role="separator"]')).toBeNull();
    });

    it('renders nothing without panes', () => {
        act(() => root.render(<Sidebar panes={[]} />));
        expect(host.innerHTML).toBe('');
    });
});
