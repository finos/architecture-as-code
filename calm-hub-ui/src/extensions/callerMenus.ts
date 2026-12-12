import { useEffect, useSyncExternalStore } from 'react';
import type { CallerMenu } from '../model/extensions.js';
import { useExtensionService, useExtensions } from './ExtensionsContext.js';

/**
 * The `caller` screens and chat entries that each extension's menu route lists for the user, by extension id. An
 * extension is missing while its reply loads and after a failure, so its `caller` entries stay out of the menu. The
 * service holds one map for the app, so the menu and the home page show the same reply, and a retry that one mount
 * starts updates both.
 */
export function useCallerMenus(): ReadonlyMap<string, CallerMenu> {
    const service = useExtensionService();
    const extensions = useExtensions();
    const menus = useSyncExternalStore(
        (listener) => service.subscribeCallerMenus(listener),
        () => service.callerMenus()
    );
    useEffect(() => service.requestCallerMenus(extensions), [service, extensions]);
    return menus;
}
