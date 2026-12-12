import { ExtensionScreen } from '../../model/extensions.js';

/** A blocks reply that this UI can render: the extension's contract version, and a list of blocks. */
export function isBlocksReply(reply: unknown, hubApi: number): reply is ExtensionScreen {
    const value = reply as ExtensionScreen | null;
    return !!value && value.hubApi === hubApi && Array.isArray(value.blocks);
}

/** The `heading` of a screen reply, if this UI can show it: one line of 1 to 200 characters (code points). */
export function replyHeading(reply: ExtensionScreen | undefined): string | undefined {
    const heading: unknown = reply?.heading;
    if (typeof heading !== 'string' || heading.trim() === '' || /[\r\n]/.test(heading) || [...heading].length > 200) return undefined;
    return heading;
}
