package org.finos.calm.store.util;

/** Gives the stamp for a write that is about to happen. */
@FunctionalInterface
public interface WriteStamper {

    WriteStamp stamp();
}
