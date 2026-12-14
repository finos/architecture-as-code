import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authStore } from '../service/utils/auth-store.js';
import { IMAGE_ASSET_MAX_BYTES, ImageAssetLoader } from './image-asset-loader.js';
import { startMswServer } from '../test-support/msw-server.js';

vi.mock('../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({ Authorization: 'Bearer user-token' }) }));

const LOGO = '/api/calm/extensions/ext/logo/light';
const reply = (body: BodyInit | null, headers: Record<string, string> = {}, status = 200) => new HttpResponse(body, { status, headers });
const bytesOf = (dataUrl: string) => Uint8Array.from(atob(dataUrl.split(',')[1]), (c) => c.charCodeAt(0));

const { server, requests } = startMswServer();
let loader: ImageAssetLoader;

beforeEach(() => {
    loader = new ImageAssetLoader(axios.create());
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe('ImageAssetLoader', () => {
    it('gives the bytes as a data URL of the reply type, without its parameters, and sends the user credentials to Hub', async () => {
        server.use(http.get(LOGO, () => reply(new TextEncoder().encode('<svg/>'), { 'content-type': 'Image/SVG+xml; charset=UTF-8' })));

        expect(await loader.load(LOGO)).toBe(`data:image/svg+xml;base64,${btoa('<svg/>')}`);
        expect(requests[0].headers.get('authorization')).toBe('Bearer user-token');
    });

    it('keeps every byte of an image at the size limit', async () => {
        const bytes = Uint8Array.from({ length: IMAGE_ASSET_MAX_BYTES }, (_, i) => (i * 7 + (i >> 13)) % 256);
        server.use(http.get(LOGO, () => reply(bytes, { 'content-type': 'image/png' })));

        const src = await loader.load(LOGO);

        expect(src.startsWith('data:image/png;base64,')).toBe(true);
        expect(bytesOf(src)).toEqual(bytes);
    });

    it('refuses an image over the size limit and an empty one', async () => {
        server.use(
            http.get(LOGO, () => reply(new Uint8Array(IMAGE_ASSET_MAX_BYTES + 1), { 'content-type': 'image/png' }), { once: true }),
            http.get(LOGO, () => reply(new ArrayBuffer(0), { 'content-type': 'image/png' }), { once: true }),
        );

        await expect(loader.load(LOGO)).rejects.toThrow('Error loading image asset');
        await expect(loader.load(LOGO)).rejects.toThrow('Error loading image asset');
    });

    it.each(['text/html', 'application/json', 'image/gif', 'image/svg', ''])('refuses a reply of type "%s"', async (type) => {
        server.use(http.get(LOGO, () => reply(new TextEncoder().encode('<svg/>'), type ? { 'content-type': type } : {})));

        await expect(loader.load(LOGO)).rejects.toThrow('Error loading image asset');
    });

    it.each(['https://images.example.com/logo.png', '//images.example.com/api/calm/logo.png', '/calm/logo.png', 'api/calm/x', '/api/calm/'])(
        'never sends a request, with credentials, to %s',
        async (url) => {
            server.use(http.all('*', () => reply(new ArrayBuffer(1), { 'content-type': 'image/png' })));

            await expect(loader.load(url)).rejects.toThrow('Error loading image asset');
            expect(requests).toHaveLength(0);
        }
    );

    it('reads each asset once and keeps it for a remount', async () => {
        server.use(http.get(LOGO, () => reply(new TextEncoder().encode('<svg/>'), { 'content-type': 'image/svg+xml' })));

        expect(loader.cached(LOGO)).toBeUndefined();
        const [first, second] = await Promise.all([loader.load(LOGO), loader.load(LOGO)]);

        expect(second).toBe(first);
        expect(await loader.load(LOGO)).toBe(first);
        expect(loader.cached(LOGO)).toBe(first);
        expect(requests).toHaveLength(1);
    });

    it('reads a failed asset again for the next caller', async () => {
        server.use(
            http.get(LOGO, () => reply(null, {}, 503), { once: true }),
            http.get(LOGO, () => reply(new TextEncoder().encode('<svg/>'), { 'content-type': 'image/svg+xml' }), { once: true }),
        );

        await expect(loader.load(LOGO)).rejects.toThrow();
        expect(loader.cached(LOGO)).toBeUndefined();
        expect(await loader.load(LOGO)).toMatch(/^data:image\/svg\+xml;base64,/);
        expect(requests).toHaveLength(2);
    });

    it('does not open the sign-in prompt when an image gets 401', async () => {
        const setAuthError = vi.spyOn(authStore, 'setAuthError');
        server.use(http.get(LOGO, () => reply(null, {}, 401)));

        await expect(loader.load(LOGO)).rejects.toThrow();
        expect(setAuthError).not.toHaveBeenCalled();
    });
});
