import { Link } from 'react-router-dom';
import { IoFolderOpenOutline } from 'react-icons/io5';
import { colors } from '../../../theme/colors.js';
import { ChatEntryLink } from '../../../extensions/chat/ChatEntryLink.js';
import { useIsMobile } from '../../../hooks/useMediaQuery.js';
import { NamespaceDescription } from './NamespaceDescription.js';

interface NamespacePageHeaderProps {
    namespace: string;
    /**
     * Total artefact count for the right-aligned mono meta, or `undefined` while the
     * counts are still loading — in which case the meta is omitted rather than
     * flashing a premature "0 artefacts".
     */
    total?: number;
    description?: string;
}

/**
 * Breadcrumb ("Explore / <ns>") + namespace header: rounded icon tile, title,
 * right-aligned mono "N artefacts" meta, the chat link that offers the namespace, and the description under the title.
 */
export function NamespacePageHeader({ namespace, total, description }: NamespacePageHeaderProps) {
    // A phone has no room for the label beside the title.
    const isMobile = useIsMobile();
    return (
        <div>
            <nav className="text-[13px] mb-4" aria-label="Breadcrumb">
                <Link to="/" className="no-underline hover:underline" style={{ color: colors.redesign.mutedAlt }}>
                    Explore
                </Link>
                <span style={{ color: colors.redesign.mutedAlt }}> / </span>
                <span className="font-semibold" style={{ color: colors.redesign.bodyStrong }}>
                    {namespace}
                </span>
            </nav>

            <div className="flex items-center gap-3">
                <div
                    className="flex items-center justify-center shrink-0 rounded-[11px]"
                    style={{ width: 44, height: 44, backgroundColor: colors.redesign.tintBg }}
                >
                    <IoFolderOpenOutline size={22} style={{ color: colors.redesign.primaryText }} />
                </div>
                <h1 className="flex-1 min-w-0 truncate text-[27px] font-bold" style={{ color: colors.redesign.ink }}>
                    {namespace}
                </h1>
                {total !== undefined && (
                    <span
                        className="font-mono-jb text-[13px] whitespace-nowrap"
                        style={{ color: colors.redesign.mutedAlt }}
                    >
                        {total} {total === 1 ? 'artefact' : 'artefacts'}
                    </span>
                )}
                <ChatEntryLink context={{ namespace }} compact={isMobile} />
            </div>
            {description && <NamespaceDescription key={namespace} description={description} />}
        </div>
    );
}
