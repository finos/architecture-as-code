package org.finos.calm.security;

import io.quarkus.arc.Arc;
import io.quarkus.arc.ArcContainer;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.finos.calm.store.util.DecoratorTimestamps;
import org.finos.calm.store.util.SystemWrites;
import org.finos.calm.store.util.WriteStamp;
import org.finos.calm.store.util.WriteStamper;

import java.util.function.BooleanSupplier;

/**
 * Stamps a store write with the principal of the caller: the same name that {@code UserAccess} grants use. REST
 * and MCP writes run in a request with a caller identity. Writes with no caller must run in {@link SystemWrites}.
 */
@ApplicationScoped
public class PrincipalWriteStamper implements WriteStamper {

    private final SecurityIdentity identity;
    private final BooleanSupplier requestContextActive;

    @Inject
    public PrincipalWriteStamper(SecurityIdentity identity) {
        this(identity, PrincipalWriteStamper::isRequestContextActive);
    }

    PrincipalWriteStamper(SecurityIdentity identity, BooleanSupplier requestContextActive) {
        this.identity = identity;
        this.requestContextActive = requestContextActive;
    }

    @Override
    public WriteStamp stamp() {
        return new WriteStamp(DecoratorTimestamps.now(), writer());
    }

    private String writer() {
        if (SystemWrites.active()) {
            return WriteStamp.SYSTEM;
        }
        if (!requestContextActive.getAsBoolean()) {
            throw new IllegalStateException("A store write ran outside a request and outside SystemWrites");
        }
        if (identity == null || identity.isAnonymous()) {
            throw new IllegalStateException("A store write ran with no authenticated caller");
        }
        return identity.getPrincipal().getName();
    }

    private static boolean isRequestContextActive() {
        ArcContainer container = Arc.container();
        return container != null && container.requestContext().isActive();
    }
}
