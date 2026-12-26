// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CustomMetadata } from './CustomMetadata';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const render = (metadata: unknown) => {
    const onUpdate = vi.fn();
    const el = document.body.appendChild(document.createElement('div'));
    act(() => { root = createRoot(el); root.render(<CustomMetadata metadata={metadata} onUpdate={onUpdate} />); });
    return onUpdate;
};
const keys = () => Array.from(document.querySelectorAll('input')).filter((_, i) => i % 2 === 0).map((input) => input.value);
const click = (text: string) => act(() => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === text)!.click());

afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
});

describe('CustomMetadata with a list', () => {
    it('shows the fields of each item, without the tool keys', () => {
        render([{ owner: 'a', _style: {} }, { tier: '1' }]);

        expect(keys()).toEqual(['owner', 'tier']);
    });

    it('adds a field to the first item, and adds no item', () => {
        const onUpdate = render([{ owner: 'a' }, { tier: '1' }]);

        click('+ Add Field');

        const [list] = onUpdate.mock.calls[0]!;
        expect(list).toHaveLength(2);
        expect(Object.keys(list[0])).toEqual(['owner', expect.stringContaining('custom-')]);
    });

    it('makes the first item of an empty list', () => {
        const onUpdate = render([]);

        click('+ Add Field');

        expect(onUpdate.mock.calls[0]![0]).toHaveLength(1);
    });
});

describe('CustomMetadata rename', () => {
    const inputs = () => Array.from(document.querySelectorAll('input'));
    const type = (input: HTMLInputElement, text: string) => act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const rename = (input: HTMLInputElement, name: string) => act(() => {
        input.focus();
        input.value = name;
        input.blur();
    });

    afterEach(() => { vi.useRealTimers(); });

    it('keeps a value that was typed just before', () => {
        vi.useFakeTimers();
        const onUpdate = render({ owner: 'old' });

        type(inputs()[1]!, 'new');
        act(() => { vi.advanceTimersByTime(100); });
        rename(inputs()[0]!, 'team');
        act(() => { vi.advanceTimersByTime(400); });

        expect(onUpdate.mock.calls).toEqual([[{ team: 'new' }]]);
    });

    it('refuses a name that the item has, and shows the old name again', () => {
        const onUpdate = render([{ owner: 'a', tier: '1' }]);

        rename(inputs()[0]!, 'tier');

        expect(onUpdate).not.toHaveBeenCalled();
        expect(inputs()[0]!.value).toBe('owner');
    });

    it('takes a name that only another item has', () => {
        const onUpdate = render([{ owner: 'a' }, { tier: '1' }]);

        rename(inputs()[0]!, 'tier');

        expect(onUpdate).toHaveBeenCalledWith([{ tier: 'a' }, { tier: '1' }]);
    });
});
