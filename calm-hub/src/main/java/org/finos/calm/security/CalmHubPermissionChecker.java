package org.finos.calm.security;

import io.quarkus.runtime.StartupEvent;
import io.quarkus.security.PermissionChecker;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.finos.calm.domain.UserAccess;
import org.finos.calm.domain.UserAction;
import org.finos.calm.store.UserAccessStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;


@ApplicationScoped
public class CalmHubPermissionChecker {
    private static final Logger logger = LoggerFactory.getLogger(CalmHubPermissionChecker.class);
    public static final String GLOBAL_ACCESS = "GLOBAL";

    private final UserAccessStore userAccessStore;
    private final GroupGrants groupGrants;
    private final AtomicBoolean warnedAboutWildcardAdmin = new AtomicBoolean();

    @Inject
    @ConfigProperty(name = "calm.auth.enabled", defaultValue = "false")
    boolean authEnabled;

    @Inject
    @ConfigProperty(name = "calm.auth.allow-public-read", defaultValue = "false")
    boolean allowPublicRead;

    public CalmHubPermissionChecker(UserAccessStore userAccessStore, GroupGrants groupGrants) {
        this.userAccessStore = userAccessStore;
        this.groupGrants = groupGrants;
    }

    // "event" is unused but must stay in the signature: it's what makes this an
    // @Observes CDI startup callback (invoked after field injection completes) rather
    // than constructor logic, which is the actual fix this method exists to make — the
    // old constructor-based check read authEnabled before @ConfigProperty injection ran.
    void onStartup(@Observes StartupEvent event) {
        if (!authEnabled) {
            logger.warn("Caution: CalmHub is starting with authentication disabled. All user access will be granted by default.");
        }
    }

    private boolean isAuthDisabled() {
        if (!authEnabled) {
            logger.debug("Authentication is disabled. Granting user access unconditionally.");
            return true;
        }
        return false;
    }

    private boolean isAllowPublicRead() {
        if (allowPublicRead) {
            logger.debug("calm.auth.allow-public-read is true. Granting unconditional read access to all users.");
            return true;
        }
        return false;
    }

    @PermissionChecker(CalmHubScopes.ADMIN)
    public boolean allowNamespaceAdmin(SecurityIdentity identity, String namespace) {
        return isAuthDisabled()
                || hasNamespaceAccess(identity, namespace, UserAction.ADMIN);
    }

    @PermissionChecker(CalmHubScopes.READ)
    public boolean canRead(SecurityIdentity identity, String namespace) {
        return isAuthDisabled()
                || isAllowPublicRead()
                || hasNamespaceAccess(identity, namespace, UserAction.READ);
    }

    @PermissionChecker(CalmHubScopes.DOMAIN_READ)
    public boolean canReadByDomain(SecurityIdentity identity, String domain) {
        return isAuthDisabled()
                || isAllowPublicRead()
                || hasDomainAccess(identity, domain, UserAction.READ);
    }

    @PermissionChecker(CalmHubScopes.WRITE)
    public boolean canWrite(SecurityIdentity identity, String namespace) {
        return isAuthDisabled()
                || hasNamespaceAccess(identity, namespace, UserAction.WRITE);
    }

    @PermissionChecker(CalmHubScopes.DOMAIN_WRITE)
    public boolean canWriteByDomain(SecurityIdentity identity, String domain) {
        return isAuthDisabled()
                || hasDomainAccess(identity, domain, UserAction.WRITE);
    }

    @PermissionChecker(CalmHubScopes.DOMAIN_ADMIN)
    public boolean allowDomainAdmin(SecurityIdentity identity, String domain) {
        return isAuthDisabled()
                || hasDomainAccess(identity, domain, UserAction.ADMIN);
    }

    @PermissionChecker(CalmHubScopes.GLOBAL_ADMIN)
    public boolean hasGlobalAdmin(SecurityIdentity identity) {
        if (!authEnabled) {
            // specific WARN-level log for admin access
            logger.warn("CalmHub is running with no authentication. Granting user access to ADMIN endpoints unconditionally.");
            return true;
        }
        String username = identity.getPrincipal().getName();
        logger.debug("Checking global admin access for user [{}]", username);
        List<UserAccess> grants = grantsForUser(username);
        boolean granted = isGlobalAdminFromGrants(username, grants)
                || isGlobalAdminFromGrants(username, groupGrants.withMemberGrants(username, grants,
                        userAccessStore.getGroupGrantsForNamespaces(List.of(GLOBAL_ACCESS))));
        if (granted) {
            logger.debug("User [{}] AUTHORIZED for GLOBAL admin privileges", username);
        } else {
            logger.debug("User [{}] DENIED for GLOBAL admin privileges", username);
        }
        return granted;
    }

    /** The user's own and {@code *} grants. Warns once about an admin grant for {@code *}, which has no effect. */
    private List<UserAccess> grantsForUser(String username) {
        List<UserAccess> grants = userAccessStore.getGrantsForUser(username);
        List<String> ignored = grants.stream()
                .filter(UserAccess::wildcardAdmin)
                .map(g -> g.getNamespace() != null ? g.getNamespace() : g.getDomain())
                .toList();
        if (!ignored.isEmpty() && warnedAboutWildcardAdmin.compareAndSet(false, true)) {
            logger.warn("The admin grants for * on {} have no effect. Delete them, and grant admin to named users or groups.", ignored);
        }
        return grants;
    }

    private boolean hasNamespaceAccess(SecurityIdentity identity, String namespace, UserAction action) {
        if (namespace == null) return false;
        String username = identity.getPrincipal().getName();
        logger.debug("Checking namespace access for user [{}] on namespace [{}] action=[{}]", username, namespace, action);

        List<UserAccess> grants = grantsForUser(username);
        List<String> ancestors = ancestorChain(namespace);
        boolean result = namespaceGrantsAllow(username, namespace, ancestors, grants, action);

        if (!result) {
            List<String> groupScopes = new ArrayList<>(ancestors);
            groupScopes.add(GLOBAL_ACCESS);
            List<UserAccess> withGroups = groupGrants.withMemberGrants(username, grants,
                    userAccessStore.getGroupGrantsForNamespaces(groupScopes));
            result = namespaceGrantsAllow(username, namespace, ancestors, withGroups, action);
        }

        if (result) {
            logger.debug("User [{}] AUTHORIZED for [{}] in namespace [{}]", username, action, namespace);
        } else {
            logger.debug("User [{}] DENIED for [{}] in namespace [{}]", username, action, namespace);
        }
        return result;
    }

    private boolean namespaceGrantsAllow(String username, String namespace, List<String> ancestors,
                                         List<UserAccess> grants, UserAction action) {
        if (isGlobalAdminFromGrants(username, grants)) {
            logger.debug("User [{}] AUTHORIZED for [{}] in namespace [{}] via GLOBAL admin grant", username, action, namespace);
            return true;
        }
        if (action != UserAction.READ) {
            return anyAncestorHasGrant(ancestors, grants, action);
        }
        // Whoever can write can also read.
        return allAncestorsHaveGrant(ancestors, grants, action)
                || anyAncestorHasGrant(ancestors, grants, UserAction.WRITE);
    }

    private boolean isGlobalAdminFromGrants(String username, List<UserAccess> grants) {
        return grants.stream()
                .anyMatch(g -> (g.getSubjectType() == UserAccess.SubjectType.group || username.equals(g.getUsername()))
                        && GLOBAL_ACCESS.equals(g.getNamespace())
                        && permissionSufficient(g, UserAction.ADMIN));
    }

    private boolean allAncestorsHaveGrant(List<String> ancestors, List<UserAccess> grants, UserAction action) {
        return ancestors.stream().allMatch(level ->
                grants.stream().anyMatch(g -> level.equals(g.getNamespace()) && permissionSufficient(g, action)));
    }

    private boolean anyAncestorHasGrant(List<String> ancestors, List<UserAccess> grants, UserAction action) {
        return ancestors.stream().anyMatch(level ->
                grants.stream().anyMatch(g -> level.equals(g.getNamespace()) && permissionSufficient(g, action)));
    }

    static List<String> ancestorChain(String namespace) {
        String[] parts = namespace.split("\\.");
        List<String> chain = new ArrayList<>(parts.length);
        StringBuilder sb = new StringBuilder();
        for (String part : parts) {
            if (!sb.isEmpty()) sb.append('.');
            sb.append(part);
            chain.add(sb.toString());
        }
        return chain;
    }

    private boolean hasDomainAccess(SecurityIdentity identity, String domain, UserAction action) {
        if (domain == null) return false;
        String username = identity.getPrincipal().getName();
        logger.debug("Checking domain access for user [{}] on domain [{}] action=[{}]", username, domain, action);

        List<UserAccess> grants = grantsForUser(username);
        boolean result = domainGrantsAllow(username, domain, grants, action);

        if (!result) {
            List<UserAccess> candidates = new ArrayList<>(userAccessStore.getGroupGrantsForDomain(domain));
            candidates.addAll(userAccessStore.getGroupGrantsForNamespaces(List.of(GLOBAL_ACCESS)));
            result = domainGrantsAllow(username, domain, groupGrants.withMemberGrants(username, grants, candidates), action);
        }

        if (result) {
            logger.debug("User [{}] AUTHORIZED for [{}] in domain [{}]", username, action, domain);
        } else {
            logger.debug("User [{}] DENIED for [{}] in domain [{}]", username, action, domain);
        }
        return result;
    }

    private boolean domainGrantsAllow(String username, String domain, List<UserAccess> grants, UserAction action) {
        if (isGlobalAdminFromGrants(username, grants)) {
            logger.debug("User [{}] AUTHORIZED for [{}] in domain [{}] via GLOBAL admin grant", username, action, domain);
            return true;
        }
        return grants.stream().anyMatch(g ->
                domain.equals(g.getDomain())
                        && permissionSufficient(g, action));
    }

    private boolean permissionSufficient(UserAccess grant, UserAction action) {
        // NB this is entitlement -> requested action
        // user's roles on left and the thing they're trying to get access to on the right.
        return switch (grant.getPermission()) {
            case read -> action == UserAction.READ;
            case write -> action == UserAction.READ || action == UserAction.WRITE;
            case admin -> !grant.wildcardAdmin();
        };
    }
}
