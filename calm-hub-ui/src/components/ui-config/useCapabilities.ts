import type { UiCapabilities } from '../../model/ui-config.js';
import { useUiConfig } from './UiConfigContext.js';

/** A missing section, or a config that did not load, means "not supported": the actions stay hidden. */
export function useCapabilities(): UiCapabilities {
    const { capabilities } = useUiConfig();
    const writable = capabilities?.writable === true;
    return { writable, archive: writable && capabilities?.archive === true };
}
