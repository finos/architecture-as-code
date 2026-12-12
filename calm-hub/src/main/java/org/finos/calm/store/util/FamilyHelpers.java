package org.finos.calm.store.util;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.BiFunction;

/**
 * One version helper for each family and subtype, built as the family's own store builds it, so the filters and the
 * version spelling are the same.
 */
public final class FamilyHelpers<H> {

    private final Map<String, H> helpers = new ConcurrentHashMap<>();
    private final BiFunction<StampedFamily, String, H> factory;

    public FamilyHelpers(BiFunction<StampedFamily, String, H> factory) {
        this.factory = factory;
    }

    public H of(StampedFamily family, String subtype) {
        if (family.discriminatorField() != null && subtype == null) {
            throw new IllegalArgumentException(family + " needs a subtype");
        }
        return helpers.computeIfAbsent(family + "|" + subtype, key -> factory.apply(family, subtype));
    }
}
