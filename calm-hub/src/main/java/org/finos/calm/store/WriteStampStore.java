package org.finos.calm.store;

import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.util.StampedFamily;

import java.util.Map;

/**
 * Reads the write stamps of stored versions (#3912). Callers check first, through the resource's own store, that the
 * version exists, so this store gives {@link WriteStamps#NONE} for a version it has no stamps for and never throws a
 * not-found exception.
 *
 * <p>{@code subtype} is the document or convention type of a family with a discriminator, else {@code null}.</p>
 */
public interface WriteStampStore {

    WriteStamps getVersionStamps(StampedFamily family, String subtype, String namespace, ResourceId id, String version);

    /**
     * The stamps for {@code Last-Modified} on a version GET. A store that reads stamps from a remote service gives
     * only what it already holds, so the GET never waits on that service.
     */
    default WriteStamps getCachedVersionStamps(StampedFamily family, String subtype, String namespace, ResourceId id,
                                               String version) {
        return getVersionStamps(family, subtype, namespace, id, version);
    }

    /** The stamps of each version, keyed by version. A version with no stamps is not in the map. */
    Map<String, WriteStamps> getVersionStamps(StampedFamily family, String subtype, String namespace, ResourceId id);
}
