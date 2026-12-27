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

    it('keeps a value that was typed just before', () => {
        const onUpdate = vi.fn();
        const Parent = () => {
            const [metadata, setMetadata] = React.useState<unknown>({ owner: 'old' });
            return <CustomMetadata metadata={metadata} onUpdate={(next) => { onUpdate(next); setMetadata(next); }} />;
        };
        const el = document.body.appendChild(document.createElement('div'));
        act(() => { root = createRoot(el); root.render(<Parent />); });

        type(inputs()[1]!, 'new');
        rename(inputs()[0]!, 'team');

        expect(onUpdate.mock.calls.at(-1)).toEqual([{ team: 'new' }]);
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

describe('CustomMetadata rows and pending edits', () => {
    let metadata: unknown;
    let show: (element: number) => void;

    // Keeps the metadata, and keys the panel by element, as the app does
    function Panel({ initial, reserved }: { initial: unknown; reserved?: string[] }) {
        const [elements, setElements] = React.useState<unknown[]>([initial, {}]);
        const [chosen, setChosen] = React.useState(0);
        show = setChosen;
        metadata = elements[0];
        return <CustomMetadata key={chosen} metadata={elements[chosen]} reserved={reserved}
            onUpdate={(next) => setElements((all) => all.map((other, i) => (i === chosen ? next : other)))} />;
    }

    const open = (initial: unknown, reserved?: string[]) => {
        const el = document.body.appendChild(document.createElement('div'));
        act(() => { root = createRoot(el); root.render(<Panel initial={initial} reserved={reserved} />); });
    };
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
    const deleteFirst = () => act(() => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === '×')!.click());
    const wait = () => act(() => { vi.advanceTimersByTime(400); });

    afterEach(() => { vi.useRealTimers(); });

    it('refuses a reserved name', () => {
        open({ owner: 'me' }, ['direction', '_style']);

        rename(inputs()[0]!, 'direction');
        rename(inputs()[0]!, '_style');

        expect(metadata).toEqual({ owner: 'me' });
        expect(inputs()[0]!.value).toBe('owner');
    });

    it('saves a pending edit when the panel closes, before a later edit', async () => {
        vi.useFakeTimers();
        open({ owner: 'a' });

        type(inputs()[1]!, 'typed');
        await act(async () => { show(1); });
        await act(async () => { show(0); });
        click('+ Add Field');
        wait();

        expect(Object.entries(metadata as object)).toEqual([['owner', 'typed'], [expect.stringContaining('custom-'), '']]);
    });

    it('drops the pending edit of a deleted field', () => {
        vi.useFakeTimers();
        open({ a: '1', b: '2' });

        type(inputs()[1]!, 'edited');
        deleteFirst();
        rename(inputs()[0]!, 'a');
        wait();

        expect(metadata).toEqual({ a: '2' });
    });

    it('shows the value of the field that stays after a delete', () => {
        vi.useFakeTimers();
        open({ a: 'same', b: 'same' });

        type(inputs()[1]!, 'edited');
        deleteFirst();
        wait();

        expect(metadata).toEqual({ b: 'same' });
        expect(inputs().map((input) => input.value)).toEqual(['b', 'same']);
    });

    it('keeps the order of the rows when a name is a number', () => {
        vi.useFakeTimers();
        open({ owner: 'o', tier: 't' });
        const value = inputs()[3]!;

        rename(inputs()[2]!, '0');
        type(value, 'new');
        wait();

        expect(keys()).toEqual(['owner', '0']);
        expect(metadata).toEqual({ owner: 'o', 0: 'new' });
    });
});
