// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import React, { useState } from 'react';
import { InterfaceList } from './InterfaceList';
import { ControlsList } from './ControlsList';
import { CustomMetadata } from './CustomMetadata';
import { useCanvasStore } from '../stores/canvas-store';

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

const refused = () => useCanvasStore.getState().rejectedEdit;

/** Types `to` over the name `from` and leaves the field. */
function leave(from: string, to: string) {
    const input = field(from);
    input.focus();
    fireEvent.change(input, { target: { value: to } });
    fireEvent.blur(input);
    return input;
}

describe('a name that cannot be used is refused, the field goes back, and the canvas says why', () => {
    afterEach(() => useCanvasStore.setState({ rejectedEdit: null, documentText: '', resolvedRequirements: {} }));

    function check(input: HTMLInputElement, from: string, reason: string) {
        expect(onChange).not.toHaveBeenCalled();
        expect(input.value).toBe(from);
        expect(refused()?.[0]).toContain(reason);
    }

    it.each([['two', 'already used'], ['  ', 'cannot be empty'], ['__proto__', 'cannot be used']])('for a control renamed to "%s"', (to, reason) => {
        render(<Controls />);
        click('Controls');

        check(leave('sec', to), 'sec', reason);
    });

    it('takes a control name that only Object.prototype has', () => {
        render(<Controls />);
        click('Controls');

        leave('sec', 'toString');

        expect(Object.keys(latest())).toEqual(['toString', 'two']);
    });

    it.each([' padded ', '  '])('leaves the control "%s" as it is when its field is only left', (name) => {
        render(<ControlsList controls={{ [name]: { description: 'd', requirements: [] } } as never} onUpdate={onChange} />);
        click('Controls');

        const input = [...document.querySelectorAll('input')].find((i) => i.value === name)!;
        input.focus();
        fireEvent.blur(input);

        expect(onChange).not.toHaveBeenCalled();
        expect(refused()).toBeNull();
    });

    it('for a control that a decision names', () => {
        useCanvasStore.setState({ documentText: JSON.stringify({ relationships: [
            { 'unique-id': 'pick', 'relationship-type': { options: [{ controls: ['sec'] }] } }] }) });
        render(<Controls />);
        click('Controls');

        check(leave('sec', 'other'), 'sec', 'the decision "pick" names the control "sec"');
    });

    it('for a control that a decision names, when it is deleted', () => {
        useCanvasStore.setState({ documentText: JSON.stringify({ relationships: [
            { 'unique-id': 'pick', 'relationship-type': { options: [{ controls: ['sec'] }] } }] }) });
        render(<Controls />);
        click('Controls');

        click('×');

        expect(onChange).not.toHaveBeenCalled();
        expect(refused()?.[0]).toContain('cannot be deleted here');
    });

    it.each(['_style', 'source-standard-node'])('for metadata renamed to "%s", which the canvas uses (#4286)', (to) => {
        render(<CustomMetadata metadata={{ count: 8 }} onUpdate={onChange} />);

        check(leave('count', to), 'count', 'the canvas uses the name');
    });

    it.each([['__proto__', 'cannot be used'], ['   ', 'cannot be empty']])('for metadata renamed to "%s"', (to, reason) => {
        render(<CustomMetadata metadata={{ count: 8 }} onUpdate={onChange} />);

        check(leave('count', to), 'count', reason);
    });

    it('for metadata renamed to a name in use', () => {
        render(<CustomMetadata metadata={{ count: 8, owner: 'o' }} onUpdate={onChange} />);

        check(leave('count', 'owner'), 'count', 'already used');
    });

    it('for an interface property renamed to a name in use', () => {
        render(<Interfaces />);
        click('▸');

        check(leave('host', 'port'), 'host', 'already used');
    });
});

describe('the name field of a control (#4292)', () => {
    const resolved = () => useCanvasStore.setState({ resolvedRequirements: { './r.json': { identity: { name: 'Data handling' }, properties: {} } as never } });

    function Named({ readonly = false }) {
        return <ControlsList controls={{ data: { description: 'd', requirements: [{ 'requirement-url': './r.json' }] } } as never}
            onUpdate={onChange} readonly={readonly} />;
    }

    it('shows the name of the control, with that of the requirement beside it', () => {
        resolved();
        render(<Named />);
        click('Controls');

        expect(field('data')).toBeDefined();
        expect(document.body.textContent).toContain('Data handling');
        const input = field('data');
        input.focus();
        fireEvent.blur(input);
        expect(onChange).not.toHaveBeenCalled();
        useCanvasStore.setState({ resolvedRequirements: {} });
    });

    it('shows both names in a read-only canvas', () => {
        resolved();
        render(<Named readonly />);
        click('Controls');

        expect(document.body.textContent).toContain('data');
        expect(document.body.textContent).toContain('Data handling');
        useCanvasStore.setState({ resolvedRequirements: {} });
    });
});

describe('the controls of another element (#4342)', () => {
    const names = () => [...document.querySelectorAll('input')].map((i) => i.value);
    const list = (owner: string, controls: string[]) => (
        <ControlsList owner={owner} onUpdate={onChange}
            controls={Object.fromEntries(controls.map((name) => [name, { description: name, requirements: [] }])) as never} />
    );

    it('are listed in the order of the file, with the section still open', () => {
        const { rerender } = render(list('a', ['third', 'own', 'first']));
        click('Controls');

        rerender(list('b', ['first', 'second', 'third']));

        expect(names()).toEqual(['first', 'second', 'third']);
    });
});

describe('an undo gives a row its place in the file again (#4342)', () => {
    const values = () => [...document.querySelectorAll('input')].map((i) => i.value);
    const controls = (names: string[]) => (
        <ControlsList owner="a" onUpdate={onChange}
            controls={Object.fromEntries(names.map((name) => [name, { description: name, requirements: [] }])) as never} />
    );

    it.each([
        ['a rename of the first', 'one', ['new', 'two', 'three']],
        ['a rename of the middle one', 'two', ['one', 'new', 'three']],
        ['a removal of the first', undefined, ['two', 'three']],
    ])('after %s', (_, renamed, changed) => {
        const { rerender } = render(controls(['one', 'two', 'three']));
        click('Controls');
        // A rename as the panel makes it keeps the place of its row
        if (renamed) leave(renamed, 'new');
        rerender(controls(changed));

        rerender(controls(['one', 'two', 'three']));

        expect(values()).toEqual(['one', 'two', 'three']);
    });

    it('after a rename of the first metadata field', () => {
        const metadata = (first: string) => <CustomMetadata metadata={{ [first]: 1, owner: 'o' }} onUpdate={onChange} />;
        const { rerender } = render(metadata('count'));
        leave('count', 'total');
        rerender(metadata('total'));

        rerender(metadata('count'));

        expect(values()).toEqual(['count', '1', 'owner', 'o']);
    });
});
