import { Link } from 'react-router-dom';
import type { NamespaceTarget, ResourceTarget } from '../model/extensions.js';
import { DestinationLink } from '../navigation/DestinationLink.js';
import { useLinkState } from '../navigation/returnPoints.js';

/** A link to a namespace page that records the screen as a return point, as a resource link does. */
function NamespaceLink({ namespace }: { namespace: string }) {
    const pathname = `/namespace/${encodeURIComponent(namespace)}`;
    return (
        <Link to={pathname} state={useLinkState({ pathname })} className="link link-primary no-underline font-mono">
            {namespace}
        </Link>
    );
}

/** The resource or the namespace that a screen shows, from its link, with a link to open it in Hub. */
export function ScreenResourceLine({ target }: { target: ResourceTarget | NamespaceTarget }) {
    if (!('type' in target)) {
        return (
            <p className="text-sm text-base-content/70 wrap-anywhere">
                In namespace <NamespaceLink namespace={target.namespace} />
            </p>
        );
    }
    const { namespace, type, id, version, element } = target;
    return (
        <p className="text-sm text-base-content/70 wrap-anywhere">
            For{' '}
            <DestinationLink destination={{ hub: target }} className="link link-primary no-underline font-mono">
                {namespace}/{type}/{id}@{version}
            </DestinationLink>
            {element !== undefined && (
                <>
                    , element <span className="font-mono">{element}</span>
                </>
            )}
        </p>
    );
}
