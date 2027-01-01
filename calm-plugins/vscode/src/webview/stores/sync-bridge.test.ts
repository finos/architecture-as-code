import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Capture posted messages and the registered window 'message' listener so we can
// drive the correlation logic without a real webview.
const { posted } = vi.hoisted(() => ({ posted: [] as Array<Record<string, unknown>> }));
vi.mock('../vscode-api', () => ({
    postMessage: (m: Record<string, unknown>) => {
        posted.push(m);
    },
}));

let listeners: Array<(e: { data: unknown }) => void>;

import {
    initBridge,
    setHubLoadingCallback, setSaveRequestedCallback,
    requestControlBrowse,
    requestStandards,
    requestControlsForDomain,
    requestControlVersions,
    requestControlResolve,
    requestSaveControl,
    notifyOpenControlInHub,
} from './sync-bridge';

function dispatch(msg: unknown): void {
    for (const l of listeners) l({ data: msg });
}

function lastRequestId(type: string): string {
    const msg = [...posted].reverse().find((m) => m.type === type);
    return msg?.requestId as string;
}

let bridgeStarted = false;

beforeEach(() => {
    posted.length = 0;
    listeners = [];
    vi.stubGlobal('window', {
        addEventListener: (type: string, cb: (e: { data: unknown }) => void) => {
            if (type === 'message') listeners.push(cb);
        },
        removeEventListener: () => {},
    });
    // initBridge registers the message listener exactly once for the module.
    if (!bridgeStarted) {
        initBridge();
        bridgeStarted = true;
    } else {
        // Re-register the listener against the fresh stub for subsequent tests.
        initBridge();
    }
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('control request correlation', () => {
    it('round-trips a browse request to its callback by requestId', () => {
        const cb = vi.fn();
        requestControlBrowse(cb);
        const requestId = lastRequestId('requestControlBrowse');
        expect(requestId).toBeTruthy();

        dispatch({ type: 'controlBrowseResult', requestId, ok: true, groups: [] });
        expect(cb).toHaveBeenCalledWith({ ok: true, groups: [] });
    });

    it('delivers error results', () => {
        const cb = vi.fn();
        requestControlsForDomain('security', cb);
        const requestId = lastRequestId('requestControlsForDomain');
        dispatch({ type: 'controlDomainResult', requestId, ok: false, error: 'boom' });
        expect(cb).toHaveBeenCalledWith({ ok: false, error: 'boom' });
    });

    it('ignores a response with an unknown requestId (stale)', () => {
        const cb = vi.fn();
        requestControlVersions('security', 'x', cb);
        dispatch({ type: 'controlVersionsResult', requestId: 'nope', ok: true, versions: ['1.0.0'] });
        expect(cb).not.toHaveBeenCalled();
    });

    it('routes each concurrent request to its own callback', () => {
        const cb1 = vi.fn();
        const cb2 = vi.fn();
        requestControlResolve('controls/a.requirement.json', cb1);
        const id1 = lastRequestId('requestControlResolve');
        requestControlResolve('controls/b.requirement.json', cb2);
        const id2 = lastRequestId('requestControlResolve');
        expect(id1).not.toBe(id2);

        const parsed = { identity: { controlId: 'c', name: 'n', description: 'd' }, properties: {} };
        dispatch({ type: 'controlResolveResult', requestId: id2, ok: true, parsed, warnings: [] });
        expect(cb2).toHaveBeenCalledWith({ ok: true, parsed, warnings: [] });
        expect(cb1).not.toHaveBeenCalled();
    });

    it('emits the control identity from requestControlVersions', () => {
        requestControlVersions('security', 'seg', vi.fn(), {
            domain: 'security', controlName: 'seg', hubId: 'aws/prod/seg', path: 'aws/prod', variant: 'markdown',
        });
        const msg = [...posted].reverse().find((m) => m.type === 'requestControlVersions');
        expect(msg).toMatchObject({
            domain: 'security', controlName: 'seg', hubId: 'aws/prod/seg', path: 'aws/prod', variant: 'markdown',
        });
    });

    it('emits the control identity from requestControlResolve', () => {
        requestControlResolve('security:controls:seg', vi.fn(), {
            domain: 'security', controlName: 'seg', hubId: 'aws/prod/seg', path: 'aws/prod', variant: 'markdown',
        });
        const msg = [...posted].reverse().find((m) => m.type === 'requestControlResolve');
        expect(msg).toMatchObject({
            ref: 'security:controls:seg', hubId: 'aws/prod/seg', path: 'aws/prod', variant: 'markdown',
        });
    });

    it('omits identity fields when no identity is supplied', () => {
        requestControlVersions('security', 'seg', vi.fn());
        const msg = [...posted].reverse().find((m) => m.type === 'requestControlVersions');
        expect(msg).not.toHaveProperty('hubId');
        expect(msg).not.toHaveProperty('path');
    });

    it('emits the identity on openControlInHub links', () => {
        notifyOpenControlInHub('security:controls:seg', {
            domain: 'security', controlName: 'seg', hubId: 'aws/prod/seg', path: 'aws/prod', variant: 'markdown',
        });
        const msg = [...posted].reverse().find((m) => m.type === 'openControlInHub');
        expect(msg).toMatchObject({
            ref: 'security:controls:seg', hubId: 'aws/prod/seg', path: 'aws/prod', variant: 'markdown',
        });
    });

    it('does not double-fire a callback for a duplicate response', () => {
        const cb = vi.fn();
        requestSaveControl('x.requirement.json', '{}', cb);
        const requestId = lastRequestId('saveControl');
        dispatch({ type: 'saveControlResult', requestId, ok: true });
        dispatch({ type: 'saveControlResult', requestId, ok: true });
        expect(cb).toHaveBeenCalledTimes(1);
    });
});

describe('timeout cleanup', () => {
    it('invokes the callback with a timeout error after the deadline', () => {
        vi.useFakeTimers();
        const cb = vi.fn();
        requestControlBrowse(cb);
        vi.advanceTimersByTime(15000);
        expect(cb).toHaveBeenCalledWith({ ok: false, error: 'timeout' });
    });

    it('a late response after timeout does not fire the callback again', () => {
        vi.useFakeTimers();
        const cb = vi.fn();
        requestControlBrowse(cb);
        const requestId = lastRequestId('requestControlBrowse');
        vi.advanceTimersByTime(15000);
        cb.mockClear();
        dispatch({ type: 'controlBrowseResult', requestId, ok: true, groups: [] });
        expect(cb).not.toHaveBeenCalled();
    });

    it('saveControl has no timeout — a slow reply still reaches the caller', () => {
        vi.useFakeTimers();
        const cb = vi.fn();
        requestSaveControl('ctrl.requirement.json', '{}', cb);
        const requestId = lastRequestId('saveControl');
        vi.advanceTimersByTime(120000);
        expect(cb).not.toHaveBeenCalled();
        dispatch({ type: 'saveControlResult', requestId, ok: true });
        expect(cb).toHaveBeenCalledWith({ ok: true });
    });
});

describe('hubLoading callback', () => {
    it('dispatches hubLoading messages to the registered callback', () => {
        const cb = vi.fn();
        setHubLoadingCallback(cb);
        dispatch({ type: 'hubLoading', loading: true });
        expect(cb).toHaveBeenCalledWith(true);
        dispatch({ type: 'hubLoading', loading: false });
        expect(cb).toHaveBeenCalledWith(false);
    });
});

describe('save request', () => {
    it('gives the focused field its blur, then passes the request on', () => {
        const field = { blur: vi.fn(), focus: vi.fn() };
        vi.stubGlobal('document', { activeElement: field });
        const cb = vi.fn(() => expect(field.blur).toHaveBeenCalled());
        setSaveRequestedCallback(cb);

        dispatch({ type: 'saveRequested', requestId: 3 });

        expect(field.focus).toHaveBeenCalled();
        expect(cb).toHaveBeenCalledWith(3);
    });
});

describe('requestStandards', () => {
    const reply = (data: unknown) => listeners.forEach((listener) => listener({ data } as MessageEvent));

    it('asks the host, and gives its answer by URL', async () => {
        const result = requestStandards(['u']);
        const sent = posted[posted.length - 1] as { type: string; requestId: string; urls: string[] };
        expect(sent).toMatchObject({ type: 'requestStandards', urls: ['u'] });

        reply({ type: 'standardsResult', requestId: sent.requestId, standards: [{ url: 'u', node: {}, definitionId: 'd' }] });

        expect((await result).get('u')?.definitionId).toBe('d');
    });

    it('gives nothing when the host does not answer', async () => {
        vi.useFakeTimers();
        const result = requestStandards(['u']);
        await vi.advanceTimersByTimeAsync(15000);
        expect((await result).size).toBe(0);
        vi.useRealTimers();
    });
});
