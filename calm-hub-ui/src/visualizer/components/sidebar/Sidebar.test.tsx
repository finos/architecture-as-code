import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Sidebar } from './Sidebar.js';
import { createMemoryStorage } from '../../../test-support/memory-storage.js';

describe('Sidebar Component', () => {
    const panelWidth = (container: HTMLElement) => (container.firstChild as HTMLElement).style.getPropertyValue('--details-width');
    const panel = (storage = createMemoryStorage(), hidden = false) => (
        <Sidebar id="inspector" label="Inspector" hidden={hidden} storage={storage}>
            <input aria-label="Draft" />
        </Sidebar>
    );

    it('shows its content in a labelled region', () => {
        render(panel());

        expect(screen.getByRole('complementary', { name: 'Inspector' })).toHaveAttribute('id', 'inspector');
        expect(screen.getByRole('textbox', { name: 'Draft' })).toBeInTheDocument();
    });

    it('keeps its content mounted while it is hidden, so state in it stays', () => {
        const storage = createMemoryStorage();
        const { rerender } = render(panel(storage));
        fireEvent.change(screen.getByRole('textbox', { name: 'Draft' }), { target: { value: 'kept' } });

        rerender(panel(storage, true));
        expect(screen.queryByRole('complementary', { name: 'Inspector' })).not.toBeInTheDocument();

        rerender(panel(storage));
        expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('kept');
    });

    describe('resizing', () => {
        it('widens the panel when its handle is dragged left, and keeps the width when it is opened again', () => {
            const storage = createMemoryStorage();
            const { container, unmount } = render(panel(storage));
            const handle = screen.getByRole('separator', { name: 'Resize Inspector' });
            fireEvent.pointerDown(handle, { clientX: 900, pointerId: 1 });
            fireEvent.pointerMove(handle, { clientX: 800, pointerId: 1 });
            fireEvent.pointerUp(handle, { clientX: 800, pointerId: 1 });
            expect(panelWidth(container)).toBe('484px');
            unmount();

            const reopened = render(panel(storage));
            expect(panelWidth(reopened.container)).toBe('484px');
        });

        it('does not shrink below its minimum, and moving the pointer without a drag does nothing', () => {
            const { container } = render(panel());
            const handle = screen.getByRole('separator', { name: 'Resize Inspector' });
            fireEvent.pointerMove(handle, { clientX: 100, pointerId: 1 });
            expect(panelWidth(container)).toBe('384px');
            fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
            fireEvent.pointerMove(handle, { clientX: 900, pointerId: 1 });
            expect(panelWidth(container)).toBe('320px');
        });

        it('opens at the width an extension prefers, keeps a resize for that extension only, and resets to it', () => {
            const storage = createMemoryStorage();
            const sized = (preferred?: { key: string; width?: number }) => (
                <Sidebar id="inspector" label="Inspector" storage={storage} preferred={preferred}>
                    <input aria-label="Draft" />
                </Sidebar>
            );
            const reviews = { key: 'reviews', width: 560 };
            const { container, rerender } = render(sized(reviews));
            expect(panelWidth(container)).toBe('560px');
            const handle = () => screen.getByRole('separator', { name: 'Resize Inspector' });
            fireEvent.keyDown(handle(), { key: 'ArrowRight' });
            expect(panelWidth(container)).toBe('528px');

            rerender(sized());
            expect(panelWidth(container)).toBe('384px');
            rerender(sized({ key: 'other', width: 2000 }));
            // Kept within 60% of the window, which jsdom makes 1024 pixels wide.
            expect(panelWidth(container)).toBe('614px');
            // An extension that asks for no width opens at the default width, and keeps its own resize too.
            rerender(sized({ key: 'plain' }));
            expect(panelWidth(container)).toBe('384px');
            fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
            expect(panelWidth(container)).toBe('416px');
            rerender(sized());
            expect(panelWidth(container)).toBe('384px');
            rerender(sized(reviews));
            expect(panelWidth(container)).toBe('528px');
            fireEvent.doubleClick(handle());
            expect(panelWidth(container)).toBe('560px');
        });

        it('resizes with the arrow keys', () => {
            const { container } = render(panel());
            const handle = screen.getByRole('separator', { name: 'Resize Inspector' });
            fireEvent.keyDown(handle, { key: 'ArrowLeft' });
            expect(panelWidth(container)).toBe('416px');
        });
    });

    describe('with the default storage', () => {
        const WIDTH_KEY = 'calmHub.detailsPanelWidth';
        const defaultPanel = (hidden = false) => (
            <Sidebar id="inspector" label="Inspector" hidden={hidden}>
                <input aria-label="Draft" />
            </Sidebar>
        );

        /** When the browser blocks site data, reading the `sessionStorage` global itself throws. */
        function blockSessionStorage() {
            const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
            Object.defineProperty(globalThis, 'sessionStorage', {
                configurable: true,
                get() {
                    throw new DOMException('denied', 'SecurityError');
                },
            });
            return () => {
                if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor);
            };
        }

        it('mounts hidden, keeps its content, and resizes without keeping the width, when reading sessionStorage throws', () => {
            const restore = blockSessionStorage();
            try {
                expect(() => sessionStorage).toThrow(DOMException);
                const { container, rerender, unmount } = render(defaultPanel(true));
                expect(screen.queryByRole('complementary', { name: 'Inspector' })).not.toBeInTheDocument();

                rerender(defaultPanel());
                fireEvent.change(screen.getByRole('textbox', { name: 'Draft' }), { target: { value: 'kept' } });
                fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Inspector' }), { key: 'ArrowLeft' });
                expect(panelWidth(container)).toBe('416px');
                rerender(defaultPanel(true));
                rerender(defaultPanel());
                expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('kept');
                expect(panelWidth(container)).toBe('416px');
                unmount();

                expect(panelWidth(render(defaultPanel()).container)).toBe('384px');
            } finally {
                restore();
            }
        });

        it('keeps the width in sessionStorage when the browser allows it', () => {
            try {
                const { unmount } = render(defaultPanel());
                fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Inspector' }), { key: 'ArrowLeft' });
                expect(sessionStorage.getItem(WIDTH_KEY)).toBe('416');
                unmount();

                expect(panelWidth(render(defaultPanel()).container)).toBe('416px');
            } finally {
                sessionStorage.removeItem(WIDTH_KEY);
            }
        });
    });
});
