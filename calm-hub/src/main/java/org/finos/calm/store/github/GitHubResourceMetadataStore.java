package org.finos.calm.store.github;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Typed;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.exception.GitHubWriteNotSupportedException;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.domain.metadata.MetadataState;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.util.StampedFamily;

import java.util.Set;

/**
 * GitHub mode is read-only and has no place to keep metadata, so every item is active with no user data. To remove
 * content, remove it from the repository.
 */
@ApplicationScoped
@Typed(GitHubResourceMetadataStore.class)
public class GitHubResourceMetadataStore implements ResourceMetadataStore {

    private static final ItemMetadata ACTIVE = ItemMetadata.ofDocument(MetadataState.EMPTY);

    @Override
    public ItemMetadata getDocumentMetadata(StampedFamily family, String subtype, String namespace, ResourceId id) {
        return ACTIVE;
    }

    @Override
    public ItemMetadata getVersionMetadata(StampedFamily family, String subtype, String namespace, ResourceId id,
                                           String version) {
        return ACTIVE;
    }

    @Override
    public Set<String> archivedDocumentIds(StampedFamily family, String subtype, String namespace) {
        return Set.of();
    }

    @Override
    public Set<String> hiddenVersions(StampedFamily family, String subtype, String namespace, ResourceId id) {
        return Set.of();
    }

    @Override
    public boolean patchDocumentMetadata(StampedFamily family, String subtype, String namespace, ResourceId id,
                                         MetadataPatch patch) {
        throw readOnly();
    }

    @Override
    public boolean patchVersionMetadata(StampedFamily family, String subtype, String namespace, ResourceId id,
                                        String version, MetadataPatch patch) {
        throw readOnly();
    }

    private static GitHubWriteNotSupportedException readOnly() {
        return new GitHubWriteNotSupportedException("GitHub mode is read-only: metadata cannot be changed");
    }
}
