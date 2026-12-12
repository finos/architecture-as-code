package org.finos.calm.store.github;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Typed;
import jakarta.inject.Inject;
import org.finos.calm.domain.GitHubResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.domain.conventions.ConventionType;
import org.finos.calm.domain.exception.ControlNotFoundException;
import org.finos.calm.domain.exception.ConventionNotFoundException;
import org.finos.calm.domain.exception.DomainNotFoundException;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.github.api.FileCommit;
import org.finos.calm.store.github.api.GitHubFileHistoryClient;
import org.finos.calm.store.github.registry.RegistryEntry;
import org.finos.calm.store.github.registry.RegistryLookup;
import org.finos.calm.store.github.registry.RegistryResourceType;
import org.finos.calm.store.github.registry.ResourceRegistry;
import org.finos.calm.store.github.sync.GitHubCloneManager;
import org.finos.calm.store.util.StampedFamily;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * GitHub mode has no Hub writes, so a version's stamps come from git (#3912): the commit that is the version, its
 * author and its author time. The file is found as the family's store finds it. ADRs, documents and control
 * configurations are not served in GitHub mode, so they have no stamps.
 */
@ApplicationScoped
@Typed(GitHubWriteStampStore.class)
public class GitHubWriteStampStore implements WriteStampStore {

    private final ResourceRegistry registry;
    private final GitHubCloneManager cloneManager;
    private final GitHubFileHistoryClient historyClient;
    private final GitHubConventionStore conventionStore;
    private final GitHubControlStore controlStore;

    @Inject
    public GitHubWriteStampStore(ResourceRegistry registry, GitHubCloneManager cloneManager,
                                 GitHubFileHistoryClient historyClient, GitHubConventionStore conventionStore,
                                 GitHubControlStore controlStore) {
        this.registry = registry;
        this.cloneManager = cloneManager;
        this.historyClient = historyClient;
        this.conventionStore = conventionStore;
        this.controlStore = controlStore;
    }

    @Override
    public WriteStamps getVersionStamps(StampedFamily family, String subtype, String namespace, ResourceId id,
                                        String version) {
        return ofVersion(getVersionStamps(family, subtype, namespace, id), version);
    }

    /** Reads only the cached history: a version GET must not wait on the GitHub API. */
    @Override
    public WriteStamps getCachedVersionStamps(StampedFamily family, String subtype, String namespace, ResourceId id,
                                              String version) {
        return ofVersion(stamps(family, subtype, namespace, id, historyClient::getCachedFileHistory), version);
    }

    @Override
    public Map<String, WriteStamps> getVersionStamps(StampedFamily family, String subtype, String namespace,
                                                     ResourceId id) {
        return stamps(family, subtype, namespace, id,
                (repo, branch, path) -> Optional.of(historyClient.getFileHistory(repo, branch, path)));
    }

    @FunctionalInterface
    private interface HistoryReader {
        Optional<List<FileCommit>> read(String repo, String branch, String filePath);
    }

    private static WriteStamps ofVersion(Map<String, WriteStamps> stamps, String version) {
        if (version == null) {
            return WriteStamps.NONE;
        }
        return stamps.entrySet().stream()
                .filter(entry -> version.startsWith(entry.getKey()))
                .map(Map.Entry::getValue)
                .findFirst()
                .orElse(WriteStamps.NONE);
    }

    private Map<String, WriteStamps> stamps(StampedFamily family, String subtype, String namespace, ResourceId id,
                                            HistoryReader history) {
        if (!(id instanceof GitHubResourceId gitHubId)) {
            return Map.of();
        }
        Optional<Located> located = locate(family, subtype, namespace, gitHubId);
        if (located.isEmpty()) {
            return Map.of();
        }
        String repo = cloneManager.getRepoForNamespace(located.get().namespace());
        String branch = cloneManager.getBranchForNamespace(located.get().namespace());
        if (repo == null || branch == null) {
            return Map.of();
        }
        Map<String, WriteStamps> stamps = new LinkedHashMap<>();
        for (FileCommit commit : history.read(repo, branch, located.get().entry().filePath().toString()).orElse(List.of())) {
            stamps.put(commit.sha(), new WriteStamps(commit.dateTime(), commit.author(), commit.dateTime(), commit.author()));
        }
        return stamps;
    }

    private record Located(String namespace, RegistryEntry entry) {
    }

    private Optional<Located> locate(StampedFamily family, String subtype, String namespace, GitHubResourceId id) {
        try {
            return switch (family) {
                case ARCHITECTURE -> inNamespace(namespace, RegistryResourceType.ARCHITECTURE, id);
                case PATTERN -> inNamespace(namespace, RegistryResourceType.PATTERN, id);
                case FLOW -> inNamespace(namespace, RegistryResourceType.FLOW, id);
                case STANDARD -> inNamespace(namespace, RegistryResourceType.STANDARD, id);
                case INTERFACE -> inNamespace(namespace, RegistryResourceType.INTERFACE, id);
                case TIMELINE -> inNamespace(namespace, RegistryResourceType.TIMELINE, id);
                case CONVENTION -> convention(namespace, subtype, id);
                case CONTROL_REQUIREMENT -> control(namespace, id);
                case ADR, DOCUMENT, CONTROL_CONFIGURATION -> Optional.empty();
            };
        } catch (ConventionNotFoundException | ControlNotFoundException | DomainNotFoundException e) {
            return Optional.empty();
        }
    }

    // The same lookup as AbstractReadOnlyGitHubStore.findEntry.
    private Optional<Located> inNamespace(String namespace, RegistryResourceType type, GitHubResourceId id) {
        if (id.name() == null || id.name().isBlank()) {
            return Optional.empty();
        }
        List<RegistryEntry> matches = registry.find(namespace, type, id.name(), id.path(), id.variant());
        return Optional.ofNullable(RegistryLookup.singleOrNull(matches, id.path(), id.variant()))
                .map(entry -> new Located(namespace, entry));
    }

    private Optional<Located> convention(String namespace, String subtype, GitHubResourceId id)
            throws ConventionNotFoundException {
        Optional<ConventionType> type = ConventionType.fromName(subtype);
        if (type.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(new Located(namespace, conventionStore.entry(namespace, type.get(), id)));
    }

    // A control is addressed by its domain. Its file lives in a namespace that the store finds.
    private Optional<Located> control(String domain, GitHubResourceId id) throws ControlNotFoundException, DomainNotFoundException {
        RegistryEntry entry = controlStore.findControlEntry(domain, id);
        String namespace = controlStore.findNamespaceForControl(entry);
        return namespace == null ? Optional.empty() : Optional.of(new Located(namespace, entry));
    }
}
