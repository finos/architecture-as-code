// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodePalette } from './NodePalette';

describe('NodePalette sections', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        root = createRoot(container);
        act(() => root.render(<NodePalette />));
    });

    afterEach(() => act(() => root.unmount()));

    const header = (title: string) =>
        [...container.querySelectorAll('button')].find((button) => button.textContent?.includes(title))!;
    const items = (title: string) => header(title).parentElement!.children.length - 1;

    it.each(['CONTAINERS', 'CALM CORE'])('opens %s on the first click and closes it on the second', (title) => {
        expect(items(title)).toBe(0);

        act(() => header(title).click());
        expect(items(title)).toBeGreaterThan(0);

        act(() => header(title).click());
        expect(items(title)).toBe(0);
    });
});
