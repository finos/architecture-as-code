package org.finos.calm.config;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/**
 * What this Hub can do, from its storage mode (#2856). The operator sets none of it: a read-only Hub and GitHub mode
 * refuse writes. It says nothing about a caller: whether a user may write a namespace is still a permission check.
 */
@ApplicationScoped
public class HubCapabilities {

    private final boolean writable;

    @Inject
    public HubCapabilities(@ConfigProperty(name = "calm.database.mode", defaultValue = "mongo") String databaseMode,
                           @ConfigProperty(name = "calm.readonly", defaultValue = "false") boolean readOnly) {
        this.writable = !readOnly && !DatabaseMode.GITHUB.equals(databaseMode);
    }

    /** @return {@code true} if the Hub accepts writes to its documents */
    public boolean writable() {
        return writable;
    }

    /** @return {@code true} if the Hub can archive a document or a version */
    public boolean archive() {
        return writable;
    }
}
