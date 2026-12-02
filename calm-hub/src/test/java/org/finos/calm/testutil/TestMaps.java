package org.finos.calm.testutil;

import java.util.LinkedHashMap;
import java.util.Map;

/** Builds a map from alternating keys and values, so a test can write a JSON object without a literal. */
public final class TestMaps {

    private TestMaps() {
    }

    /** @throws IllegalArgumentException if a key has no value, which would be a typo in the test */
    public static Map<String, Object> of(Object... keysAndValues) {
        if (keysAndValues.length % 2 != 0) {
            throw new IllegalArgumentException("Keys and values must come in pairs");
        }
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i + 1 < keysAndValues.length; i += 2) {
            map.put((String) keysAndValues[i], keysAndValues[i + 1]);
        }
        return map;
    }
}
