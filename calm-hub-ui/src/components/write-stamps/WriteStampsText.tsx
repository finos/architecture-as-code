import { Fragment } from 'react';
import type { WriteStamps } from '../../model/calm.js';
import { formatStampTime, stampParts } from './stampText.js';

interface WriteStampsTextProps {
    stamps?: WriteStamps;
    /** Show only the most recent change, as a list does. */
    latestOnly?: boolean;
    className?: string;
}

/**
 * Who created and last updated a resource or version (#3912). The update shows only when it differs from the
 * creation. A time shows in the reader's time zone, with the stored UTC time as its tooltip. Renders nothing when
 * there are no stamps.
 */
export function WriteStampsText({ stamps, latestOnly = false, className = '' }: WriteStampsTextProps) {
    if (!stamps) return null;
    const parts = stampParts(stamps, latestOnly);
    if (parts.length === 0) return null;
    return (
        <span data-testid="write-stamps" className={`text-xs text-base-content/60 ${className}`}>
            {parts.map((part, index) => (
                <Fragment key={part.label}>
                    {index > 0 && ' · '}
                    {part.label}
                    {part.dateTime && (
                        <>
                            {' '}
                            <time dateTime={part.dateTime} title={part.dateTime}>
                                {formatStampTime(part.dateTime)}
                            </time>
                        </>
                    )}
                    {part.by && ` by ${part.by}`}
                </Fragment>
            ))}
        </span>
    );
}
