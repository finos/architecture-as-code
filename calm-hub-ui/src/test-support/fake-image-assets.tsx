import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { ReactNode } from 'react';
import { ImageAssetLoader } from '../assets/image-asset-loader.js';
import { ImageAssetContext } from '../assets/useImageAsset.js';
import type { startMswServer } from './msw-server.js';

export const svgDataUrl = (svg: string) => `data:image/svg+xml;base64,${btoa(svg)}`;

export const logoSvg = (colour: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4" fill="${colour}"/></svg>`;

/** A loader whose Hub replies are SVG text, or a status code for a failure. `msw` is what `startMswServer()` returned. */
export function fakeImageAssets(msw: ReturnType<typeof startMswServer>, replies: Record<string, string | number>) {
    const { server, requests } = msw;
    for (const [url, reply] of Object.entries(replies)) {
        server.use(
            http.get(url.split('?')[0], () =>
                typeof reply === 'number'
                    ? new HttpResponse(null, { status: reply })
                    : new HttpResponse(new TextEncoder().encode(reply), { headers: { 'content-type': 'image/svg+xml' } })
            )
        );
    }
    const loader = new ImageAssetLoader(axios.create());
    const wrap = (children: ReactNode) => <ImageAssetContext.Provider value={loader}>{children}</ImageAssetContext.Provider>;
    return { loader, server, requests, wrap };
}
