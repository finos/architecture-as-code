package org.finos.calm.store.util;

/**
 * Marks in-process work, such as migrations and the demo seeder, whose writes have no caller. Inside
 * {@link #run} the writer is {@link WriteStamp#SYSTEM}. A write outside it with no caller fails, so that a new
 * write path cannot store a record with no writer.
 */
public final class SystemWrites {

    private static final ThreadLocal<Boolean> ACTIVE = ThreadLocal.withInitial(() -> false);

    private SystemWrites() {
    }

    public static void run(Runnable work) {
        boolean outer = ACTIVE.get();
        ACTIVE.set(true);
        try {
            work.run();
        } finally {
            if (outer) {
                ACTIVE.set(true);
            } else {
                ACTIVE.remove();
            }
        }
    }

    public static boolean active() {
        return ACTIVE.get();
    }
}
