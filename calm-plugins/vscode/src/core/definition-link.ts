import { metadataValue } from '../webview/transforms/metadata-key';

/** A plain `definition-id` is the name of a workspace file, without its extension. */
export function isLocalDefinition(id: unknown): boolean {
    return typeof id === 'string' && id !== '' && !/[:/]/.test(id);
}

export function isHubUrl(id: unknown): id is string {
    return typeof id === 'string' && /^https?:\/\//i.test(id);
}

/** A CALM Reference of the form `namespace:standards:name@version`, whose version a pattern can leave out, or a URL. */
export function isHubDefinition(id: unknown): id is string {
    return isHubUrl(id) || (typeof id === 'string' && /^[^:/?]+:standards:[^/?]+(\?.*)?$/.test(id));
}

/**
 * The node definition that a node links to by name. A `definition-id` wins over the older
 * `source-standard-node`, which can also name a CALM Hub Standard.
 */
export function definitionLink(definitionId: unknown, metadata: unknown): { name: string; localOnly: boolean } | undefined {
    if (isLocalDefinition(definitionId)) return { name: definitionId as string, localOnly: true };
    if (isHubDefinition(definitionId)) return undefined;
    const source = metadataValue(metadata, 'source-standard-node');
    return typeof source === 'string' && source ? { name: source, localOnly: false } : undefined;
}

interface Qualifiers {
    path?: string;
    variant?: string;
}

/** The CALM Reference of a Standard. A query names the folder and variant of a file that has them. */
export function hubReference(namespace: string, name: string, version: string, qualifiers?: Qualifiers): string {
    // A tag comes from CALM Hub. Unlike `encodeURIComponent`, this cannot throw on one.
    const parameters = new URLSearchParams();
    if (qualifiers?.path) parameters.set('path', qualifiers.path);
    if (qualifiers?.variant) parameters.set('variant', qualifiers.variant);
    const query = parameters.toString().replace(/%2F/g, '/');
    return `${namespace}:standards:${name}@${version}${query ? `?${query}` : ''}`;
}

/**
 * Takes the query off a CALM Reference first, because a folder name can contain `@` or `:`. As on CALM
 * Hub, an empty `path` is the root folder and an empty `variant` is no variant. An absent one is any.
 */
export function splitReference(id: string): { reference: string; qualifiers?: Qualifiers } {
    const at = id.indexOf('?');
    if (at === -1) return { reference: id };
    const query = new URLSearchParams(id.slice(at + 1));
    const path = query.get('path') ?? undefined;
    const variant = query.get('variant') ?? undefined;
    const named = path !== undefined || variant !== undefined;
    return { reference: id.slice(0, at), ...(named ? { qualifiers: { path, variant } } : {}) };
}

/**
 * The CALM Reference of a Standard's versioned URL, if the URL is on the CALM Hub at `hubUrl`. As on
 * CALM Hub, an `/api/calm/` URL gives a storage ID and a `/calm/` URL a name. Only the parts of the
 * URL are used, and the URL itself is never requested.
 */
export function referenceOfHubUrl(url: string, hubUrl: string): { reference: string; byStorageId: boolean } | undefined {
    try {
        const target = new URL(url);
        const hub = new URL(`${hubUrl}/`);
        if (!target.href.startsWith(hub.href)) return undefined;
        const route = /^(api\/)?calm\/namespaces\/([^/]+)\/standards\/([^/]+)\/versions\/([^/]+)\/?$/
            .exec(target.pathname.slice(hub.pathname.length));
        if (!route) return undefined;
        const [namespace, name, version] = route.slice(2).map((part) => decodeURIComponent(part));
        // These would change the meaning of the reference. `URL` has already resolved `.` and `..` segments.
        const unsafe = (part: string) => /[:/?]/.test(part);
        if (unsafe(namespace!) || unsafe(name!) || unsafe(version!) || version!.includes('@')) return undefined;
        return { reference: `${namespace}:standards:${name}@${version}${target.search}`, byStorageId: route[1] !== undefined };
    } catch {
        return undefined;
    }
}
