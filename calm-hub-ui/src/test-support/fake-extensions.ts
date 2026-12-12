import type { ExtensionContribution, ExtensionPoint, ExtensionSummary } from '../model/extensions.js';

/** An extension that contributes `points`, each through one GET route, plus a POST action when asked. */
export function fakeExtension(index: number, points: ExtensionPoint[] = ['screen', 'landing-card', 'designer-tab', 'detail-panel', 'action']): ExtensionSummary {
    const contribution = (id: string, title: string, route: string): ExtensionContribution[] => [{ id, title, route }];
    const contributes: ExtensionSummary['contributes'] = {};
    for (const point of points) {
        contributes[point] =
            point === 'action'
                ? contribution('run', `Run ${index}`, 'run')
                : contribution(point, `${point} ${index}`, 'data');
    }
    return {
        id: `ext-${index}`,
        name: `Extension ${index}`,
        provider: `Provider ${index}`,
        hubApi: 0,
        routes: [
            { id: 'data', method: 'GET', path: '/data', scope: 'authenticated', readOnly: true },
            { id: 'run', method: 'POST', path: '/run', scope: 'authenticated', readOnly: false },
        ],
        contributes,
    };
}

/** `extension` with a screen for each title, in this order. The id of each screen and its GET route is the title in kebab case. */
export function withScreens(extension: ExtensionSummary, titles: string[]): ExtensionSummary {
    const screens = titles.map((title) => {
        const id = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        return { id, title, route: id };
    });
    return {
        ...extension,
        routes: [
            ...extension.routes,
            ...screens.map(({ id }) => ({ id, method: 'GET', path: `/${id}`, scope: 'authenticated', readOnly: true })),
        ],
        contributes: { ...extension.contributes, screen: screens },
    };
}

/** Adds a screen that shows in the menu only when the menu route `GET /menu` lists it for the user. */
export function withCallerScreen(extension: ExtensionSummary, title: string): ExtensionSummary {
    const id = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return {
        ...extension,
        menuRoute: 'menu',
        routes: [...extension.routes, { id: 'menu', method: 'GET', path: '/menu', scope: 'authenticated', readOnly: true }],
        contributes: { ...extension.contributes, screen: [...(extension.contributes.screen ?? []), { id, title, route: 'data', menu: 'caller' }] },
    };
}

/** Marks the chat entries `menu: 'caller'`, so the menu shows one only when the menu route `GET /menu` lists it for the user. */
export function withCallerChat(extension: ExtensionSummary): ExtensionSummary {
    return {
        ...extension,
        menuRoute: 'menu',
        routes: [...extension.routes, { id: 'menu', method: 'GET', path: '/menu', scope: 'authenticated', readOnly: true }],
        contributes: { ...extension.contributes, chat: extension.contributes.chat?.map((entry) => ({ ...entry, menu: 'caller' as const })) },
    };
}

export const fakeExtensions = (count: number, points?: ExtensionPoint[]) =>
    Array.from({ length: count }, (_, index) => fakeExtension(index + 1, points));
