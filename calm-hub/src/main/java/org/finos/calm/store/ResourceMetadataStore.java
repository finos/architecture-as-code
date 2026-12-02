package org.finos.calm.store;

import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.store.util.StampedFamily;

import java.util.Set;

/**
 * Reads and patches the metadata of a document or of one version (#2856): its status, its user data and, for an
 * archived item, who archived it and when. Callers check first, through the resource's own store, that the item
 * exists, so a read here gives {@code null} for an item it does not find and never throws a not-found exception.
 *
 * <p>{@code subtype} is the document or convention type of a family with a discriminator, else {@code null}.</p>
 */
public interface ResourceMetadataStore {

    /** @return the metadata of a document, or {@code null} if it does not exist */
    ItemMetadata getDocumentMetadata(StampedFamily family, String subtype, String namespace, ResourceId id);

    /** @return the metadata of a version, or {@code null} if it does not exist */
    ItemMetadata getVersionMetadata(StampedFamily family, String subtype, String namespace, ResourceId id,
                                    String version);

    /** @return the ids of the archived documents of a namespace, as text. A control configuration's namespace is as in the stamp readers */
    Set<String> archivedDocumentIds(StampedFamily family, String subtype, String namespace);

    /**
     * @return the versions of a document that a list leaves out: each version that is archived itself, and all of them
     * if the document is archived
     */
    Set<String> hiddenVersions(StampedFamily family, String subtype, String namespace, ResourceId id);

    /** @return {@code false} if the document does not exist */
    boolean patchDocumentMetadata(StampedFamily family, String subtype, String namespace, ResourceId id,
                                  MetadataPatch patch);

    /** @return {@code false} if the version does not exist */
    boolean patchVersionMetadata(StampedFamily family, String subtype, String namespace, ResourceId id,
                                 String version, MetadataPatch patch);
}
