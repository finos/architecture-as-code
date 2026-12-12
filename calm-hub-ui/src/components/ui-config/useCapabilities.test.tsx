import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { UiConfig } from '../../model/ui-config.js';
import { UiConfigContext } from './UiConfigContext.js';
import { useCapabilities } from './useCapabilities.js';

const capabilitiesFor = (config: UiConfig) =>
    renderHook(() => useCapabilities(), {
        wrapper: ({ children }: { children: ReactNode }) => (
            <UiConfigContext.Provider value={config}>{children}</UiConfigContext.Provider>
        ),
    }).result.current;

describe('useCapabilities', () => {
    it('reports what the hub says it can do', () => {
        expect(capabilitiesFor({ capabilities: { writable: true, archive: true } })).toEqual({ writable: true, archive: true });
    });

    it('reports a read-only hub as unable to write or archive', () => {
        expect(capabilitiesFor({ capabilities: { writable: false, archive: false } })).toEqual({ writable: false, archive: false });
    });

    it('treats a missing section, as after a failed config load, as not supported', () => {
        expect(capabilitiesFor({})).toEqual({ writable: false, archive: false });
    });

    it('never offers archive on a hub that cannot write', () => {
        expect(capabilitiesFor({ capabilities: { writable: false, archive: true } })).toEqual({ writable: false, archive: false });
    });

    it('accepts only the value true', () => {
        const odd = { capabilities: { writable: 'yes', archive: 1 } } as unknown as UiConfig;

        expect(capabilitiesFor(odd)).toEqual({ writable: false, archive: false });
    });
});
