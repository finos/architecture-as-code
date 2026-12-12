import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useResourceFromRoute } from './useResourceFromRoute.js';
import { useResourceNavigationKey } from './useResourceNavigationKey.js';
import * as loaders from '../components/tree-navigation/navigation-loaders.js';

const fetchInterfacesForNamespace = vi.fn();
const fetchControlsForDomain = vi.fn();

vi.mock('../../service/calm-service.js', () => ({ CalmService: vi.fn().mockImplementation(function () { return {}; }) }));
vi.mock('../../service/adr-service/adr-service.js', () => ({ AdrService: vi.fn().mockImplementation(function () { return {}; }) }));
vi.mock('../../service/interface-service.js', () => ({
    InterfaceService: vi.fn().mockImplementation(function () { return { fetchInterfacesForNamespace }; }),
}));
vi.mock('../../service/control-service.js', () => ({
    ControlService: vi.fn().mockImplementation(function () { return { fetchControlsForDomain }; }),
}));

const callbacks = {
    onDataLoad: vi.fn(),
    onAdrLoad: vi.fn(),
    onControlLoad: vi.fn(),
    onInterfaceLoad: vi.fn(),
    onLoadError: vi.fn(),
};

function Harness() {
    useResourceFromRoute({ ...callbacks, resourceKey: useResourceNavigationKey(useLocation(), false) });
    return null;
}

const renderAt = (path: string) =>
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/" element={<Harness />} />
                <Route path="/:namespace/:type/:id/:version" element={<Harness />} />
            </Routes>
        </MemoryRouter>
    );

beforeEach(() => {
    vi.clearAllMocks();
    fetchInterfacesForNamespace.mockResolvedValue([]);
    fetchControlsForDomain.mockResolvedValue([]);
});

describe('useResourceFromRoute', () => {
    it('does nothing on a non-detail route', () => {
        const loadResource = vi.spyOn(loaders, 'loadResource');
        renderAt('/');
        expect(loadResource).not.toHaveBeenCalled();
        expect(callbacks.onDataLoad).not.toHaveBeenCalled();
    });

    it('loads a numeric architecture resource via loadResource', async () => {
        const loadResource = vi.spyOn(loaders, 'loadResource').mockImplementation(() => {});
        renderAt('/traderx/architectures/1/1.0.0');
        await waitFor(() => {
            expect(loadResource).toHaveBeenCalledWith(
                expect.objectContaining({ version: '1.0.0', type: 'Architectures', namespace: 'traderx', resourceID: '1' })
            );
        });
        loadResource.mockRestore();
    });

    it('loads a slug resource via loadResourceForId', async () => {
        const loadResourceForId = vi.spyOn(loaders, 'loadResourceForId').mockImplementation(() => {});
        renderAt('/traderx/architectures/my-arch/1.0.0');
        await waitFor(() => {
            expect(loadResourceForId).toHaveBeenCalledWith(
                '1.0.0',
                'Architectures',
                'traderx',
                'my-arch',
                expect.anything(),
                expect.any(Function),
                expect.any(Function)
            );
        });
        loadResourceForId.mockRestore();
    });

    it('loads an interface via onInterfaceLoad when the id matches', async () => {
        fetchInterfacesForNamespace.mockResolvedValue([{ id: '7', name: 'My Interface', description: 'desc' }]);
        renderAt('/traderx/interfaces/7/detail');
        await waitFor(() => {
            expect(callbacks.onInterfaceLoad).toHaveBeenCalledWith({
                namespace: 'traderx',
                interfaceId: '7',
                interfaceName: 'My Interface',
                interfaceDescription: 'desc',
            });
        });
    });

    it('loads an interface via onInterfaceLoad when the slug matches', async () => {
        fetchInterfacesForNamespace.mockResolvedValue([
            { id: '7', name: 'My Interface', description: 'desc', customId: 'my-interface' },
        ]);
        renderAt('/traderx/interfaces/my-interface/detail');
        await waitFor(() => {
            expect(callbacks.onInterfaceLoad).toHaveBeenCalledWith({
                namespace: 'traderx',
                interfaceId: '7',
                interfaceName: 'My Interface',
                interfaceDescription: 'desc',
            });
        });
    });

    it('loads a control via onControlLoad when the id matches', async () => {
        fetchControlsForDomain.mockResolvedValue([{ id: "5", name: 'Encryption', description: 'desc' }]);
        renderAt('/security/controls/5/detail');
        await waitFor(() => {
            expect(callbacks.onControlLoad).toHaveBeenCalledWith({
                domain: 'security',
                controlId: "5",
                controlName: 'Encryption',
                controlDescription: 'desc',
                controlTitle: undefined,
                path: undefined,
                variant: undefined,
            });
        });
    });

    it('reports a load error when no control matches the routed id', async () => {
        fetchControlsForDomain.mockResolvedValue([{ id: "5", name: 'Encryption', description: 'desc' }]);
        renderAt('/security/controls/999/detail');
        await waitFor(() => {
            expect(callbacks.onLoadError).toHaveBeenCalled();
        });
        expect(callbacks.onControlLoad).not.toHaveBeenCalled();
    });

    it('prefers an id match over a name match', async () => {
        fetchControlsForDomain.mockResolvedValue([
            { id: "9", name: '5', description: 'named five' },
            { id: "5", name: 'Encryption', description: 'id five' },
        ]);
        renderAt('/security/controls/5/detail');
        await waitFor(() => {
            expect(callbacks.onControlLoad).toHaveBeenCalledWith(expect.objectContaining({ controlId: "5" }));
        });
    });

    it('loads the control named by the folder path when two controls share a stem', async () => {
        fetchControlsForDomain.mockResolvedValue([
            { id: 'auth', name: 'auth', description: 'root copy', title: 'Root auth', tags: { path: '', variant: '' } },
            { id: 'auth', name: 'auth', description: 'legacy copy', title: 'Legacy auth', tags: { path: 'security/legacy', variant: '' } },
            { id: 'auth', name: 'auth', description: 'prod copy', title: 'Prod auth', tags: { path: 'security', variant: '' } },
        ]);
        renderAt('/security/controls/auth/detail?path=security/legacy&variant=');
        await waitFor(() => {
            expect(callbacks.onControlLoad).toHaveBeenCalledWith({
                domain: 'security',
                controlId: 'auth',
                controlName: 'auth',
                controlDescription: 'legacy copy',
                controlTitle: 'Legacy auth',
                path: 'security/legacy',
                variant: undefined,
            });
        });
    });

    it('loads the control named by the variant when two controls share a stem and path', async () => {
        fetchControlsForDomain.mockResolvedValue([
            { id: 'auth', name: 'auth', description: 'plain copy', title: 'Plain auth', tags: { path: 'security', variant: '' } },
            { id: 'auth', name: 'auth', description: 'v2 copy', title: 'Auth v2', tags: { path: 'security', variant: 'v2' } },
        ]);
        renderAt('/security/controls/auth/detail?path=security&variant=v2');
        await waitFor(() => {
            expect(callbacks.onControlLoad).toHaveBeenCalledWith(expect.objectContaining({
                controlDescription: 'v2 copy',
                controlTitle: 'Auth v2',
                path: 'security',
                variant: 'v2',
            }));
        });
    });

    it('uses the matched control tags when the URL has no identity query', async () => {
        fetchControlsForDomain.mockResolvedValue([
            { id: 'auth', name: 'auth', description: 'prod copy', title: 'Prod auth', tags: { path: 'security' } },
        ]);
        renderAt('/security/controls/auth/detail');
        await waitFor(() => {
            expect(callbacks.onControlLoad).toHaveBeenCalledWith({
                domain: 'security',
                controlId: 'auth',
                controlName: 'auth',
                controlDescription: 'prod copy',
                controlTitle: 'Prod auth',
                path: 'security',
                variant: undefined,
            });
        });
    });

    it('reports a load error when the controls fetch fails', async () => {
        fetchControlsForDomain.mockRejectedValue(new Error('boom'));
        renderAt('/security/controls/5/detail');
        await waitFor(() => {
            expect(callbacks.onLoadError).toHaveBeenCalled();
        });
    });

    it('loads a control by name slug (search deep-link) and passes the title', async () => {
        fetchControlsForDomain.mockResolvedValue([
            { id: "5", name: 'encryption-at-rest', description: 'desc', title: 'Encryption at rest' },
        ]);
        renderAt('/security/controls/encryption-at-rest/detail');
        await waitFor(() => {
            expect(callbacks.onControlLoad).toHaveBeenCalledWith({
                domain: 'security',
                controlId: "5",
                controlName: 'encryption-at-rest',
                controlDescription: 'desc',
                controlTitle: 'Encryption at rest',
                path: undefined,
                variant: undefined,
            });
        });
    });
});

describe('useResourceFromRoute — reloads', () => {
    function NavigateButton({ to }: { to: string }) {
        const navigate = useNavigate();
        return <button onClick={() => navigate(to)}>{to}</button>;
    }

    const renderWithNavigation = (path: string, to: string) =>
        render(
            <MemoryRouter initialEntries={[path]}>
                <Routes>
                    <Route path="/:namespace/:type/:id/:version" element={<><Harness /><NavigateButton to={to} /></>} />
                </Routes>
            </MemoryRouter>
        );

    it('does not load the resource again when only the query changes', async () => {
        const loadResource = vi.spyOn(loaders, 'loadResource').mockImplementation(() => {});
        renderWithNavigation('/traderx/architectures/1/1.0.0', '/traderx/architectures/1/1.0.0?tab=json');
        await waitFor(() => expect(loadResource).toHaveBeenCalledTimes(1));

        fireEvent.click(screen.getByRole('button'));

        expect(loadResource).toHaveBeenCalledTimes(1);
        loadResource.mockRestore();
    });

    it('loads the other control again when only its identity query changes', async () => {
        vi.clearAllMocks();
        fetchControlsForDomain.mockResolvedValue([
            { id: 'auth', name: 'auth', description: 'prod copy', title: 'Prod auth', tags: { path: 'security', variant: '' } },
            { id: 'auth', name: 'auth', description: 'legacy copy', title: 'Legacy auth', tags: { path: 'security/legacy', variant: '' } },
        ]);
        renderWithNavigation(
            '/security/controls/auth/detail?path=security&variant=',
            '/security/controls/auth/detail?path=security/legacy&variant='
        );
        await waitFor(() => {
            expect(callbacks.onControlLoad).toHaveBeenCalledWith(expect.objectContaining({ controlTitle: 'Prod auth' }));
        });

        fireEvent.click(screen.getByRole('button'));

        await waitFor(() => {
            expect(callbacks.onControlLoad).toHaveBeenCalledWith(expect.objectContaining({ controlTitle: 'Legacy auth' }));
        });
    });

    it('loads the resource again on a navigation to the same path', async () => {
        const loadResource = vi.spyOn(loaders, 'loadResource').mockImplementation(() => {});
        renderWithNavigation('/traderx/architectures/1/1.0.0', '/traderx/architectures/1/1.0.0');
        await waitFor(() => expect(loadResource).toHaveBeenCalledTimes(1));

        fireEvent.click(screen.getByRole('button'));

        await waitFor(() => expect(loadResource).toHaveBeenCalledTimes(2));
        loadResource.mockRestore();
    });
});

describe('useResourceFromRoute — load failures', () => {
    it('reports a failed slug load through onLoadError', async () => {
        vi.spyOn(loaders, 'loadResourceForId').mockImplementation(
            (_version, _type, _ns, _id, _svc, _onData, onError) => {
                onError?.(new Error('404'));
            }
        );
        renderAt('/finos/architectures/model-registry/1.0.0');
        await waitFor(() => expect(callbacks.onLoadError).toHaveBeenCalled());
        expect(callbacks.onDataLoad).not.toHaveBeenCalled();
    });

    it('reports a failed numeric-id load through onLoadError', async () => {
        vi.spyOn(loaders, 'loadResource').mockImplementation(({ onError }) => {
            onError?.(new Error('404'));
        });
        renderAt('/finos/architectures/42/1.0.0');
        await waitFor(() => expect(callbacks.onLoadError).toHaveBeenCalled());
        expect(callbacks.onDataLoad).not.toHaveBeenCalled();
    });
});

describe('useResourceFromRoute — stale results after navigation', () => {
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('drops a late numeric-id success that resolves after cleanup', async () => {
        let emitData: ((data: unknown) => void) | undefined;
        vi.spyOn(loaders, 'loadResource').mockImplementation(({ onDataLoad }) => {
            emitData = onDataLoad as (data: unknown) => void;
        });
        const { unmount } = renderAt('/finos/architectures/42/1.0.0');
        await waitFor(() => expect(emitData).toBeDefined());

        unmount();
        emitData!({ id: 'stale' });

        expect(callbacks.onDataLoad).not.toHaveBeenCalled();
    });

    it('drops a late slug success that resolves after cleanup', async () => {
        let emitData: ((data: unknown) => void) | undefined;
        vi.spyOn(loaders, 'loadResourceForId').mockImplementation(
            (_version, _type, _ns, _id, _svc, onData) => {
                emitData = onData as (data: unknown) => void;
            }
        );
        const { unmount } = renderAt('/finos/architectures/my-arch/1.0.0');
        await waitFor(() => expect(emitData).toBeDefined());

        unmount();
        emitData!({ id: 'stale' });

        expect(callbacks.onDataLoad).not.toHaveBeenCalled();
    });

    it('drops a late interface success that resolves after cleanup', async () => {
        let resolveInterfaces: (value: unknown) => void = () => undefined;
        fetchInterfacesForNamespace.mockReturnValue(new Promise((resolve) => { resolveInterfaces = resolve; }));
        const { unmount } = renderAt('/traderx/interfaces/7/detail');

        unmount();
        resolveInterfaces([{ id: '7', name: 'My Interface', description: 'desc' }]);
        await flush();

        expect(callbacks.onInterfaceLoad).not.toHaveBeenCalled();
    });

    it('drops a late control not-found that resolves after cleanup', async () => {
        let resolveControls: (value: unknown) => void = () => undefined;
        fetchControlsForDomain.mockReturnValue(new Promise((resolve) => { resolveControls = resolve; }));
        const { unmount } = renderAt('/security/controls/999/detail');

        unmount();
        resolveControls([{ id: "5", name: 'Encryption', description: 'desc' }]);
        await flush();

        expect(callbacks.onLoadError).not.toHaveBeenCalled();
    });

    it('drops a late control success that resolves after cleanup', async () => {
        let resolveControls: (value: unknown) => void = () => undefined;
        fetchControlsForDomain.mockReturnValue(new Promise((resolve) => { resolveControls = resolve; }));
        const { unmount } = renderAt('/security/controls/5/detail');

        unmount();
        resolveControls([{ id: "5", name: 'Encryption', description: 'desc' }]);
        await flush();

        expect(callbacks.onControlLoad).not.toHaveBeenCalled();
    });
});
