import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ExtensionsContext, ExtensionsProvider } from './ExtensionsContext.js';
import { ExtensionRegistryError, ExtensionService, extensionRequest } from '../service/extension-service.js';
import { ExtensionScreenPage } from './ExtensionScreenPage.js';
import { fakeExtension } from '../test-support/fake-extensions.js';
import type { ExtensionSummary } from '../model/extensions.js';

vi.mock('../components/navbar/Navbar.js', () => ({ Navbar: () => <nav>Navbar</nav> }));
afterEach(() => vi.restoreAllMocks());

function NamespacePage() {
    return <pre data-testid="namespace-state">{JSON.stringify(useLocation().state)}</pre>;
}

const renderAt = (path: string, extension: ExtensionSummary = fakeExtension(1)) =>
    render(
        <MemoryRouter initialEntries={[path]}>
            <ExtensionsContext.Provider value={[extension]}>
                <Routes>
                    <Route path="/extensions/:extensionId/:contributionId" element={<ExtensionScreenPage />} />
                    <Route path="/namespace/:ns" element={<NamespacePage />} />
                </Routes>
            </ExtensionsContext.Provider>
        </MemoryRouter>
    );

it('loads a screen from route parameters', async () => {
    vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, blocks: [] });
    renderAt('/extensions/ext-1/screen');
    expect(await screen.findByRole('heading', { name: 'screen 1', level: 1 })).toBeInTheDocument();
});

it('fills {namespace} in the route path of a record screen from a namespace alone, and names the namespace', async () => {
    const base = fakeExtension(1);
    const route = { id: 'review', method: 'GET', path: '/reviews/{namespace}/{id}', scope: 'read', readOnly: true };
    const extension = {
        ...base,
        routes: [...base.routes, route],
        contributes: { screen: [{ id: 'review', title: 'Review', route: 'review', menu: false }] },
    };
    const call = vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, blocks: [] });
    renderAt('/extensions/ext-1/review?namespace=demo&id=r-42', extension);
    expect(await screen.findByRole('heading', { name: 'Review', level: 1 })).toBeInTheDocument();
    const [id, sent, context] = call.mock.calls[0];
    expect(context).toEqual({ namespace: 'demo', id: 'r-42' });
    expect(extensionRequest(id, sent, context).url).toBe('/api/calm/extensions/ext-1/api/reviews/demo/r-42');
    expect(screen.getByRole('link', { name: 'demo' })).toHaveAttribute('href', '/namespace/demo');

    // The namespace page offers Back to this screen, with its query.
    fireEvent.click(screen.getByRole('link', { name: 'demo' }));
    const state = JSON.parse((await screen.findByTestId('namespace-state')).textContent ?? 'null');
    expect(state.returnTo).toEqual([
        expect.objectContaining({ page: { kind: 'screen', extension: 'ext-1', screen: 'review' }, search: '?namespace=demo&id=r-42' }),
    ]);
});

it('names the extension, with its logo, above the screen heading', async () => {
    vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, blocks: [] });
    render(
        <MemoryRouter initialEntries={['/extensions/ext-1/screen']}>
            <ExtensionsContext.Provider value={[fakeExtension(1)]}>
                <Routes>
                    <Route path="/extensions/:extensionId/:contributionId" element={<ExtensionScreenPage />} />
                </Routes>
            </ExtensionsContext.Provider>
        </MemoryRouter>
    );
    const owner = screen.getByTestId('extension-screen-owner');
    expect(owner).toHaveTextContent('Extension 1');
    expect(owner.querySelector('[data-testid="extension-marker"]')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'screen 1', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
});

it('says so for an unknown screen', () => {
    renderAt('/extensions/ext-1/nothing');
    expect(screen.getByText('Extension screen unavailable.')).toBeInTheDocument();
});

const renderWithRegistry = (fetchExtensions: Promise<ReturnType<typeof fakeExtension>[]>) => {
    const service = new ExtensionService();
    vi.spyOn(service, 'fetchExtensions').mockReturnValue(fetchExtensions);
    return render(
        <MemoryRouter initialEntries={['/extensions/ext-1/screen']}>
            <ExtensionsProvider service={service}>
                <Routes>
                    <Route path="/extensions/:extensionId/:contributionId" element={<ExtensionScreenPage />} />
                </Routes>
            </ExtensionsProvider>
        </MemoryRouter>
    );
};

it('shows a loading state, not "unavailable", until the registry loads', async () => {
    vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, blocks: [] });
    let complete: (value: ReturnType<typeof fakeExtension>[]) => void = () => {};
    renderWithRegistry(
        new Promise((resolve) => {
            complete = resolve;
        })
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading extension');
    expect(screen.queryByText('Extension screen unavailable.')).not.toBeInTheDocument();
    complete([fakeExtension(1)]);
    expect(await screen.findByRole('heading', { name: 'screen 1' })).toBeInTheDocument();
});

it('says so when the registry fails to load', async () => {
    renderWithRegistry(Promise.reject(new Error('down')));
    expect(await screen.findByRole('alert')).toHaveTextContent('Extensions could not be loaded.');
    expect(screen.queryByText('Extension screen unavailable.')).not.toBeInTheDocument();
});

it('asks the user to sign in when the registry gives 401', async () => {
    renderWithRegistry(Promise.reject(new ExtensionRegistryError('Error fetching extensions', true)));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in to see extensions.');
});

it('has an h1 while the registry loads', () => {
    renderWithRegistry(new Promise(() => {}));
    expect(screen.getByRole('heading', { level: 1, name: 'Extension screen' })).toBeInTheDocument();
});

it('has an h1 after the registry fails to load', async () => {
    renderWithRegistry(Promise.reject(new Error('down')));
    await screen.findByText('Extensions could not be loaded.');
    expect(screen.getByRole('heading', { level: 1, name: 'Extension screen' })).toBeInTheDocument();
});

it('keeps the screen h1 while the screen loads and after its request fails', async () => {
    let fail: (error: Error) => void = () => {};
    vi.spyOn(ExtensionService.prototype, 'call').mockReturnValue(new Promise((_, reject) => (fail = reject)));
    renderAt('/extensions/ext-1/screen');
    expect(screen.getByRole('status')).toHaveTextContent('Loading extension');
    expect(screen.getByRole('heading', { level: 1, name: 'screen 1' })).toBeInTheDocument();
    fail(new Error('down'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Extension request failed.');
    expect(screen.getByRole('heading', { level: 1, name: 'screen 1' })).toBeInTheDocument();
});

it('keeps the screen h1 when the reply cannot be shown', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, blocks: [{ type: 'table', columns: 'bad', rows: [] }] });
    renderAt('/extensions/ext-1/screen');
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot show');
    expect(screen.getByRole('heading', { level: 1, name: 'screen 1' })).toBeInTheDocument();
});

it('keeps the contribution title as the h1 when the reply has its own title, and shows that title under it', async () => {
    vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, title: 'Releases this week', blocks: [] });
    renderAt('/extensions/ext-1/screen');
    expect(await screen.findByText('Releases this week')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('screen 1');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
});

it.each([
    ['the registry fails to load', () => renderWithRegistry(Promise.reject(new Error('down'))), 'Extension screen'],
    ['the screen is unknown', () => renderAt('/extensions/ext-1/nothing'), 'Extension screen'],
])('names the region that holds the h1 when %s', async (_name, renderPage, title) => {
    renderPage();
    const region = await screen.findByRole('region', { name: title });
    expect(region).toContainElement(screen.getByRole('heading', { level: 1, name: title }));
});

it('keeps the h1 in the named region when the reply cannot be shown', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, blocks: [{ type: 'table', columns: 'bad', rows: [] }] });
    renderAt('/extensions/ext-1/screen');
    const alert = await screen.findByRole('alert');
    const region = screen.getByRole('region', { name: 'screen 1' });
    expect(region).toContainElement(alert);
    expect(region).toContainElement(screen.getByRole('heading', { level: 1, name: 'screen 1' }));
});

it('names the page and the browser tab with the reply heading, and with the screen title until it loads', async () => {
    document.title = 'CALM';
    let reply: (value: unknown) => void = () => {};
    vi.spyOn(ExtensionService.prototype, 'call').mockReturnValue(
        new Promise((resolve) => {
            reply = resolve;
        })
    );
    const view = renderAt('/extensions/ext-1/screen');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('screen 1');
    expect(document.title).toBe('screen 1 · CALM');
    reply({ hubApi: 0, heading: 'Review r-42: Payments gateway', title: 'Opened 3 Dec', blocks: [] });
    expect(await screen.findByRole('heading', { level: 1, name: 'Review r-42: Payments gateway' })).toBeInTheDocument();
    expect(screen.getByText('Opened 3 Dec')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Review r-42: Payments gateway · CALM'));
    view.unmount();
    expect(document.title).toBe('CALM');
});

it.each(['', 'Two\nlines', 'x'.repeat(201)])('keeps the screen title for a heading it cannot show: %j', async (heading) => {
    vi.spyOn(ExtensionService.prototype, 'call').mockResolvedValue({ hubApi: 0, heading, blocks: [{ type: 'markdown', text: 'ready' }] });
    renderAt('/extensions/ext-1/screen');
    await screen.findByText('ready');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('screen 1');
});
