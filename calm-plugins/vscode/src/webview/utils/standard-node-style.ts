import { metadataValue, withMetadataKey } from '../transforms/metadata-key';
import { definitionLink } from '../../core/definition-link';
export function isStandardNode(data: Record<string, unknown>): boolean {
    return !!definitionLink(data['definition-id'], data.metadata);
}

/** User-defined per-node appearance overrides, persisted under `metadata._style` (#3194). */
export interface NodeStyleOverride {
    background?: string;
    text?: string;
}

type Item = Record<string, unknown>;

/** Where older documents keep the overrides. */
const OLD_KEY = 'standard-node-style';

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

function styleIn(metadata: unknown, key: string): Item {
    const style = metadataValue(metadata, key);
    return isItem(style) ? style : {};
}

export function getNodeStyleOverride(data: Item): NodeStyleOverride {
    const style = { ...styleIn(data.metadata, OLD_KEY), ...styleIn(data.metadata, '_style') };
    const out: NodeStyleOverride = {};
    if (typeof style.background === 'string' && style.background) out.background = style.background;
    if (typeof style.text === 'string' && style.text) out.text = style.text;
    return out;
}

/** `metadata` with the overrides under `_style` only. Undefined `override` removes them. */
export function withNodeStyle(metadata: unknown, override: NodeStyleOverride | undefined): unknown {
    const { background, text, ...others } = styleIn(metadata, '_style');
    const style = { ...others, ...override };
    const keep = Object.keys(style).length > 0;
    // Only the two colours are this control's to remove, from whichever item has them
    const strip = (item: unknown) => {
        if (!isItem(item)) return item;
        const { [OLD_KEY]: _old, _style, ...rest } = item;
        if (!isItem(_style)) return rest;
        const { background: _background, text: _text, ...kept } = _style;
        return Object.keys(kept).length > 0 ? { ...rest, _style: kept } : rest;
    };
    const stripped = Array.isArray(metadata) ? metadata.map(strip) : metadata === undefined ? undefined : strip(metadata);
    if (keep) {
        // Back into the item that it came from: stripping can leave `_style` in a later one only
        const from = Array.isArray(metadata) ? metadata.findIndex((item) => isItem(item) && '_style' in item) : -1;
        return from < 0
            ? withMetadataKey(stripped, '_style', style)
            : (stripped as unknown[]).map((item, index) => (index === from ? { ...(item as Item), _style: style } : item));
    }
    return isItem(stripped) && Object.keys(stripped).length === 0 ? undefined : stripped;
}

/** `metadata` with the overrides of the older key moved under `_style`. */
export function migrateNodeStyle(metadata: unknown): unknown {
    const old = metadataValue(metadata, OLD_KEY);
    return isItem(old) ? withNodeStyle(metadata, { ...old, ...styleIn(metadata, '_style') }) : metadata;
}
