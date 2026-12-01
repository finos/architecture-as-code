package org.finos.calm.resources;

import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.store.LayoutStore;
import org.finos.calm.store.PatternLayoutStore;
import org.slf4j.Logger;

/**
 * Best-effort cleanup of a resource's saved default layout after its underlying architecture
 * or pattern has already been deleted.
 *
 * <p>Without this, deleting an architecture or pattern that has a saved default layout leaves
 * an orphaned document in {@code layouts} or {@code pattern_layouts}, which then causes
 * {@code NamespaceContentService.hasContent} to permanently block deleting the namespace even
 * after every architecture and pattern has been deleted.</p>
 *
 * <p>Most architectures and patterns have no saved layout, so {@link LayoutStore#deleteLayout}
 * and {@link PatternLayoutStore#deleteLayout} are no-ops in the common case. The underlying
 * resource is already gone by the time this runs, so a failure here is logged and swallowed
 * rather than failing the delete response over cleanup that can't be rolled back into an
 * undelete anyway.</p>
 */
final class LayoutCleanup {

    private LayoutCleanup() {
    }

    static void deleteLayout(LayoutStore layoutStore, Logger logger,
                             String namespace, int architectureId) {
        try {
            layoutStore.deleteLayout(namespace, architectureId);
        } catch (NamespaceNotFoundException e) {
            logger.warn("Could not clean up the layout for architecture [{}] in namespace [{}] after delete "
                    + "— the namespace no longer exists", architectureId, namespace, e);
        } catch (RuntimeException e) {
            // A driver/DB failure (MongoException, a Nitrite lock/store error, ...) must not
            // surface as an unhandled 500 for a delete that has already succeeded.
            logger.warn("Could not clean up the layout for architecture [{}] in namespace [{}] after delete",
                    architectureId, namespace, e);
        }
    }

    static void deleteLayout(PatternLayoutStore patternLayoutStore, Logger logger,
                             String namespace, int patternId) {
        try {
            patternLayoutStore.deleteLayout(namespace, patternId);
        } catch (NamespaceNotFoundException e) {
            logger.warn("Could not clean up the layout for pattern [{}] in namespace [{}] after delete "
                    + "— the namespace no longer exists", patternId, namespace, e);
        } catch (RuntimeException e) {
            // A driver/DB failure (MongoException, a Nitrite lock/store error, ...) must not
            // surface as an unhandled 500 for a delete that has already succeeded.
            logger.warn("Could not clean up the layout for pattern [{}] in namespace [{}] after delete",
                    patternId, namespace, e);
        }
    }
}
