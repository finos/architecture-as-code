import { useEffect, useSyncExternalStore } from 'react';
import { useExtensionService, useExtensions } from './ExtensionsContext.js';

/**
 * The `caller` screens that each extension's menu route lists for the user, by extension id. An extension is missing
 * while its reply loads and after a failure, so its `caller` screens stay out of the menu. The service holds one map
 * for the app, so the menu and the home page show the same reply, and a retry that one mount starts updates both.
 */
export function useCallerScreens(): ReadonlyMap<string, ReadonlySet<string>> {
    const service = useExtensionService();
    const extensions = useExtensions();
    const screens = useSyncExternalStore(
        (listener) => service.subscribeCallerScreens(listener),
        () => service.callerScreens()
    );
    useEffect(() => service.requestCallerScreens(extensions), [service, extensions]);
    return screens;
}
