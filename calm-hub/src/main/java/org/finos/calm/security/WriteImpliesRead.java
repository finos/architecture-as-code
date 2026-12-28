package org.finos.calm.security;

import jakarta.enterprise.context.ApplicationScoped;
import org.finos.calm.config.PersonalNamespacesConfig;

import java.util.List;

/**
 * A caller who can write to a namespace can also read it. Personal namespaces are the
 * exception: a grant on the personal root, or above it, does not give read below the root.
 */
@ApplicationScoped
public class WriteImpliesRead {

    private final PersonalNamespacesConfig personalNamespaces;

    public WriteImpliesRead(PersonalNamespacesConfig personalNamespaces) {
        this.personalNamespaces = personalNamespaces;
    }

    /** The levels of the namespace's ancestor chain where a WRITE grant also gives READ. */
    List<String> levels(String namespace) {
        List<String> chain = CalmHubPermissionChecker.ancestorChain(namespace);
        String prefix = personalNamespaces.root() + ".";
        if (!personalNamespaces.enabled() || !namespace.startsWith(prefix)) {
            return chain;
        }
        return chain.stream().filter(level -> level.startsWith(prefix)).toList();
    }
}
