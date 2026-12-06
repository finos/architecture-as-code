import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { ValueTable } from './ValueTable.js';

describe('ValueTable', () => {
    const header = 'Test Header';
    const values = ['Value 1', 'Value 2', 'Value 3'];

    it('renders the header', () => {
        render(
            <ValueTable
                header={header}
                values={values}
                callback={() => {}}
                currentValue={undefined}
            />
        );
        expect(screen.getByText(header)).toBeInTheDocument();
    });

    it('renders all values', () => {
        render(
            <ValueTable
                header={header}
                values={values}
                callback={() => {}}
                currentValue={undefined}
            />
        );
        values.forEach((value) => {
            expect(screen.getByText(value)).toBeInTheDocument();
        });
    });

    it('calls callback with correct value when a value is clicked', () => {
        const callback = vi.fn();
        render(
            <ValueTable
                header={header}
                values={values}
                callback={callback}
                currentValue={undefined}
            />
        );
        fireEvent.click(screen.getByText('Value 2'));
        expect(callback).toHaveBeenCalledWith('Value 2');
    });

    it('applies selected style to the currentValue', () => {
        render(
            <ValueTable
                header={header}
                values={values}
                callback={() => {}}
                currentValue="Value 3"
            />
        );
        const selected = screen.getByText('Value 3');
        // Check for bg-base-200 at the end (not as part of hover:bg-base-200)
        expect(selected.className).toMatch(/ bg-base-200$/);
    });

    it('does not apply selected style to non-current values', () => {
        render(
            <ValueTable
                header={header}
                values={values}
                callback={() => {}}
                currentValue="Value 1"
            />
        );
        const notSelected = screen.getByText('Value 2');
        // Should only have hover:bg-base-200, not bg-base-200 at the end
        expect(notSelected.className).not.toMatch(/ bg-base-200$/);
    });

    it('renders nothing if values array is empty', () => {
        render(
            <ValueTable header={header} values={[]} callback={() => {}} currentValue={undefined} />
        );
        expect(screen.queryByText('Value 1')).not.toBeInTheDocument();
        expect(screen.queryByText('Value 2')).not.toBeInTheDocument();
        expect(screen.queryByText('Value 3')).not.toBeInTheDocument();
    });

    it('renders each value as a button', () => {
        render(
            <ValueTable
                header={header}
                values={values}
                callback={() => {}}
                currentValue={undefined}
            />
        );
        expect(screen.getAllByRole('button')).toHaveLength(values.length);
        values.forEach((value) => {
            expect(screen.getByRole('button', { name: value })).toHaveAttribute('type', 'button');
        });
    });

    it('moves focus through the values with Tab', async () => {
        const user = userEvent.setup();
        render(
            <ValueTable
                header={header}
                values={values}
                callback={() => {}}
                currentValue={undefined}
            />
        );
        await user.tab();
        expect(screen.getByRole('button', { name: 'Value 1' })).toHaveFocus();
        await user.tab();
        expect(screen.getByRole('button', { name: 'Value 2' })).toHaveFocus();
    });

    it('calls callback when Enter is pressed on a focused value', async () => {
        const user = userEvent.setup();
        const callback = vi.fn();
        render(
            <ValueTable
                header={header}
                values={values}
                callback={callback}
                currentValue={undefined}
            />
        );
        await user.tab();
        await user.tab();
        await user.keyboard('{Enter}');
        expect(callback).toHaveBeenCalledTimes(1);
        expect(callback).toHaveBeenCalledWith('Value 2');
    });

    it('calls callback when Space is pressed on a focused value', async () => {
        const user = userEvent.setup();
        const callback = vi.fn();
        render(
            <ValueTable
                header={header}
                values={values}
                callback={callback}
                currentValue={undefined}
            />
        );
        await user.tab();
        await user.keyboard(' ');
        expect(callback).toHaveBeenCalledTimes(1);
        expect(callback).toHaveBeenCalledWith('Value 1');
    });

    it('reflects the currentValue in aria-pressed', () => {
        render(
            <ValueTable
                header={header}
                values={values}
                callback={() => {}}
                currentValue="Value 2"
            />
        );
        expect(screen.getByRole('button', { name: 'Value 1' })).toHaveAttribute(
            'aria-pressed',
            'false'
        );
        expect(screen.getByRole('button', { name: 'Value 2' })).toHaveAttribute(
            'aria-pressed',
            'true'
        );
        expect(screen.getByRole('button', { name: 'Value 3' })).toHaveAttribute(
            'aria-pressed',
            'false'
        );
    });
});
