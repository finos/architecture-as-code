/** The link for a URL that a CALM document holds. A relative URL is on the Hub. Only http and https are linked. */
export function documentHref(url: unknown): string | undefined {
    if (typeof url !== 'string' || url === '') return undefined;
    try {
        const resolved = new URL(url, window.location.origin);
        return resolved.protocol === 'http:' || resolved.protocol === 'https:' ? resolved.href : undefined;
    } catch {
        return undefined;
    }
}
