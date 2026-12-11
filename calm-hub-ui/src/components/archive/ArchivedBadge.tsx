interface ArchivedBadgeProps {
    /** The text of the badge. "Archived" by default. */
    label?: string;
    /** Shown on hover, such as the archive time in UTC. */
    title?: string;
}

/** Marks an archived document or version (#2856). */
export function ArchivedBadge({ label = 'Archived', title }: ArchivedBadgeProps) {
    return (
        <span className="badge badge-neutral badge-sm whitespace-nowrap" title={title} data-testid="archived-badge">
            {label}
        </span>
    );
}
