package org.finos.calm.store.util;

import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.WriteStamps;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.BiFunction;

/**
 * Shared logic of the Mongo and Nitrite stamp readers: one read-only version helper for each family and subtype, built
 * as the family's store builds its own, so the filters and the version spelling are the same.
 */
public final class StampReaders<H> {

    /** The two reads that both helpers offer. */
    public interface Reads<H> {
        WriteStamps one(H helper, String namespace, int id, String version);

        Map<String, WriteStamps> all(H helper, String namespace, int id);
    }

    private final Map<String, H> helpers = new ConcurrentHashMap<>();
    private final BiFunction<StampedFamily, String, H> helperFactory;
    private final Reads<H> reads;

    public StampReaders(BiFunction<StampedFamily, String, H> helperFactory, Reads<H> reads) {
        this.helperFactory = helperFactory;
        this.reads = reads;
    }

    public WriteStamps one(StampedFamily family, String subtype, String namespace, ResourceId id, String version) {
        if (!(id instanceof NumericResourceId numeric)) {
            return WriteStamps.NONE;
        }
        WriteStamps stamps = reads.one(helper(family, subtype), namespace, numeric.value(), version);
        return stamps == null ? WriteStamps.NONE : stamps;
    }

    public Map<String, WriteStamps> all(StampedFamily family, String subtype, String namespace, ResourceId id) {
        if (!(id instanceof NumericResourceId numeric)) {
            return Map.of();
        }
        return reads.all(helper(family, subtype), namespace, numeric.value());
    }

    private H helper(StampedFamily family, String subtype) {
        if (family.discriminatorField() != null && subtype == null) {
            throw new IllegalArgumentException(family + " needs a subtype");
        }
        return helpers.computeIfAbsent(family + "|" + subtype, key -> helperFactory.apply(family, subtype));
    }

    /** The read-only stamper for the helpers that the readers build. */
    public static WriteStamper readOnlyStamper() {
        return StampedFamily.READ_ONLY;
    }
}
