// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import React, { useState } from 'react';
import { InterfaceList } from './InterfaceList';
import { ControlsList } from './ControlsList';

afterEach(() => { cleanup(); onChange.mockClear(); });

const onChange = vi.fn();
const latest = () => onChange.mock.lastCall?.[0];

function Interfaces() {
    const [interfaces, setInterfaces] = useState<any[]>([{ 'unique-id': 'if', host: 'h', port: 1, conf: { inner: 'i', other: 'o' } }]);
    return <InterfaceList interfaces={interfaces} onUpdate={(next) => { onChange(next[0]); setInterfaces(next); }} />;
}

function Controls() {
    const [controls, setControls] = useState<any>({ sec: { description: 'c', requirements: [] }, two: { description: 't', requirements: [] } });
    return <ControlsList controls={controls} onUpdate={(next) => { onChange(next); setControls(next); }} />;
}

const field = (value: string) => [...document.querySelectorAll('input')].find((input) => input.value === value)!;
const click = (text: string) => fireEvent.click([...document.querySelectorAll('span, button')].find((e) => e.textContent?.startsWith(text))!);

function rename(from: string, to: string) {
    const input = field(from);
    input.focus();
    fireEvent.change(input, { target: { value: to } });
    fireEvent.keyDown(input, { key: 'Enter' });
    return input;
}

describe('a field that is renamed keeps the focus, so Backspace does not delete the node', () => {
    // A name that is a number goes first in an object
    it.each([['host', 'address'], ['host', '1'], ['inner', 'deeper'], ['inner', '1'], ['conf', 'settings']])(
        'renames the interface property "%s" to "%s"', (from, to) => {
            render(<Interfaces />);
            click('▸');

            const input = rename(from, to);

            expect(JSON.stringify(latest())).toContain(`"${to}":`);
            expect(document.activeElement).toBe(input);
            expect(input.value).toBe(to);
        });

    it.each(['address', '1'])('renames a control to "%s"', (to) => {
        render(<Controls />);
        click('Controls');

        const input = rename('sec', to);

        expect(Object.keys(latest())).toContain(to);
        expect(document.activeElement).toBe(input);
        expect(input.value).toBe(to);
    });

    it.each([['host', 'port'], ['host', 'unique-id'], ['inner', 'other']])(
        'refuses to rename "%s" to "%s", which would lose a value', (from, to) => {
            render(<Interfaces />);
            click('▸');

            const input = rename(from, to);

            expect(onChange).not.toHaveBeenCalled();
            expect(input.value).toBe(from);
        });
});
