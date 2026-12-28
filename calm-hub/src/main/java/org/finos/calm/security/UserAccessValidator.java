package org.finos.calm.security;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.finos.calm.domain.UserAccess;
import org.finos.calm.domain.namespaces.NamespaceInfo;
import org.finos.calm.store.NamespaceStore;
import org.finos.calm.store.UserAccessStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.finos.calm.security.CalmHubPermissionChecker.GLOBAL_ACCESS;
import static org.finos.calm.security.CalmHubPermissionChecker.ancestorChain;

/**
 * Unconditionally registered — deliberately not {@code @IfBuildProfile}-gated to a
 * specific set of auth profiles (it previously was, to "secure"/"proxy-auth" only).
 * {@code @IfBuildProfile} bean selection is fixed at Maven build time and does not
 * respond to a runtime {@code -Dquarkus.profile}/{@code QUARKUS_PROFILE} override — but
 * this module's own documented deployment path (see {@code calm-hub/deploy/docker-compose.yml})
 * builds one artifact (CI runs a plain {@code mvn package}, no {@code -Dquarkus.profile})
 * and selects the auth profile at container runtime. Under that path, a build-time-gated
 * bean here would never exist for ANY profile, silently leaving {@link
 * org.finos.calm.resources.SearchResource}, {@link org.finos.calm.resources.DomainResource}
 * and friends unfiltered — see the tracking issue linked from this class's git history
 * for the fuller writeup. Every caller already checks {@code calm.auth.enabled} (a
 * genuinely runtime-mutable property) before doing anything with this bean, so having it
 * registered under no-auth/standalone too is inert, not unsafe.
 */
@ApplicationScoped
public class UserAccessValidator {

    private static final Logger logger = LoggerFactory.getLogger(UserAccessValidator.class);

    private final UserAccessStore userAccessStore;
    private final GroupGrants groupGrants;
    private final NamespaceStore namespaceStore;
    private final WriteImpliesRead writeImpliesRead;

    @Inject
    @ConfigProperty(name = "calm.auth.allow-public-read", defaultValue = "false")
    boolean allowPublicRead;

    public UserAccessValidator(UserAccessStore userAccessStore, GroupGrants groupGrants,
                               NamespaceStore namespaceStore, WriteImpliesRead writeImpliesRead) {
        this.writeImpliesRead = writeImpliesRead;
        this.namespaceStore = namespaceStore;
        this.userAccessStore = userAccessStore;
        this.groupGrants = groupGrants;
    }

    /**
     * Returns the set of namespaces the given user can read, or {@link Optional#empty()}
     * when the user can read all namespaces without restriction.
     *
     * <p>{@code Optional.empty()} (read everything) is returned when:
     * <ul>
     *   <li>{@code calm.auth.allow-public-read=true} — every namespace is publicly readable</li>
     *   <li>the user holds a {@code GLOBAL admin} grant</li>
     * </ul>
     *
     * <p>Otherwise a namespace is included if every level in its ancestor chain has a
     * READ-sufficient grant (own, {@code *} or group), or {@link WriteImpliesRead} applies
     * — the same rule enforced by {@link CalmHubPermissionChecker#canRead}.  An empty
     * {@code Optional.of(Set.of())} is returned when the user has no grants at all.
     *
     * <p>The candidates are the user's own grants, all {@code *} grants and the group grants
     * of each group the user is a member of, so the set of candidates is complete.
     * Any namespace that passes the AND ancestor-chain check here will also pass
     * {@code canRead}, guaranteeing that search results never trigger a 403 on click-through.
     *
     * @param username the username to check access for
     * @return {@link Optional#empty()} if the user can read all namespaces; otherwise
     *         an {@code Optional} containing the specific (possibly empty) set of readable namespaces
     */
    public Optional<Set<String>> getReadableNamespaces(String username) {
        if (allowPublicRead) {
            logger.debug("calm.auth.allow-public-read is true — all namespaces readable for search");
            return Optional.empty();
        }

        List<UserAccess> grants = effectiveGrants(username);

        if (isGlobalAdmin(grants)) {
            logger.debug("User [{}] has GLOBAL admin grant — all namespaces readable for search", username);
            return Optional.empty();
        }

        if (grants.isEmpty()) {
            logger.debug("No access grants found for user [{}]", username);
            return Optional.of(Set.of());
        }

        // Namespaces covered by at least one READ-sufficient grant (own, * or group)
        Set<String> readableGranted = grants.stream()
                .filter(g -> g.getNamespace() != null && isReadSufficient(g))
                .map(UserAccess::getNamespace)
                .collect(Collectors.toSet());

        // Keep only those whose full ancestor chain is also covered
        Set<String> readable = readableGranted.stream()
                .filter(ns -> ancestorChain(ns).stream().allMatch(readableGranted::contains))
                .collect(Collectors.toSet());
        readable.addAll(writableNamespaces(grants));

        return Optional.of(readable);
    }

    /** The namespaces that the user can read because they can write to them. */
    private Set<String> writableNamespaces(List<UserAccess> grants) {
        Set<String> granted = grants.stream()
                .filter(g -> g.getNamespace() != null && isWriteSufficient(g))
                .map(UserAccess::getNamespace)
                .collect(Collectors.toSet());
        if (granted.isEmpty()) {
            return granted;
        }

        return Stream.concat(granted.stream(), namespaceStore.getNamespaces().stream().map(NamespaceInfo::getName))
                .filter(ns -> writeImpliesRead.levels(ns).stream().anyMatch(granted::contains))
                .collect(Collectors.toSet());
    }

    /**
     * Returns the set of domains the given user can read, or {@link Optional#empty()}
     * when the user can read all domains without restriction.
     *
     * <p>{@code Optional.empty()} (read everything) is returned when:
     * <ul>
     *   <li>{@code calm.auth.allow-public-read=true} — every domain is publicly readable</li>
     *   <li>the user holds a {@code GLOBAL admin} grant</li>
     * </ul>
     *
     * <p>Otherwise a domain is included only if it has a READ-sufficient grant (own, group or
     * {@code *}). Domains are flat — there is no ancestor chain — so this mirrors the
     * READ rule enforced by {@link CalmHubPermissionChecker#canReadByDomain}, including
     * that {@code *}-username grants count for READ. An empty {@code Optional.of(Set.of())}
     * is returned when the user has no grants at all.
     *
     * @param username the username to check access for
     * @return {@link Optional#empty()} if the user can read all domains; otherwise
     *         an {@code Optional} containing the specific (possibly empty) set of readable domains
     */
    public Optional<Set<String>> getReadableDomains(String username) {
        if (allowPublicRead) {
            logger.debug("calm.auth.allow-public-read is true — all domains readable for counts");
            return Optional.empty();
        }

        List<UserAccess> grants = effectiveGrants(username);

        if (isGlobalAdmin(grants)) {
            logger.debug("User [{}] has GLOBAL admin grant — all domains readable for counts", username);
            return Optional.empty();
        }

        if (grants.isEmpty()) {
            logger.debug("No access grants found for user [{}]", username);
            return Optional.of(Set.of());
        }

        return Optional.of(grants.stream()
                .filter(g -> g.getDomain() != null && isReadSufficient(g))
                .map(UserAccess::getDomain)
                .collect(Collectors.toSet()));
    }

    /**
     * The user's own and {@code *} grants, plus the grants of each group the user is a
     * member of. Skips the group lookup when the user's own grants already give GLOBAL admin.
     */
    private List<UserAccess> effectiveGrants(String username) {
        List<UserAccess> grants = userAccessStore.getGrantsForUser(username);
        if (isGlobalAdmin(grants)) {
            return grants;
        }
        return groupGrants.withMemberGrants(username, grants, userAccessStore.getAllGroupGrants());
    }

    private boolean isGlobalAdmin(List<UserAccess> grants) {
        return grants.stream().anyMatch(g ->
                GLOBAL_ACCESS.equals(g.getNamespace())
                        && g.getPermission() == UserAccess.Permission.admin);
    }

    private boolean isReadSufficient(UserAccess grant) {
        return grant.getPermission() == UserAccess.Permission.read || isWriteSufficient(grant);
    }

    private boolean isWriteSufficient(UserAccess grant) {
        return grant.getPermission() == UserAccess.Permission.write
                || grant.getPermission() == UserAccess.Permission.admin;
    }
}
