package org.finos.calm.store.util;

/** A stamper for store tests that need a writer but do not check the stamp. */
public final class FixedWriteStamper {

    public static final WriteStamp STAMP = new WriteStamp("2026-11-30T10:15:30.123Z", "test-user");
    public static final WriteStamper STAMPER = () -> STAMP;

    private FixedWriteStamper() {
    }
}
