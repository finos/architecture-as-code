package org.finos.calm.store.mongo;

import com.mongodb.client.MongoDatabase;
import io.quarkus.arc.lookup.LookupIfProperty;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Typed;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.util.FamilyHelpers;
import org.finos.calm.store.util.MongoVersionDocumentStore;
import org.finos.calm.store.util.StampedFamily;
import org.finos.calm.store.util.WriteStamper;

import java.util.HashSet;
import java.util.Set;
import java.util.stream.Collectors;

@LookupIfProperty(name = "calm.database.mode", stringValue = "mongo", lookupIfMissing = true)
@ApplicationScoped
@Typed(MongoResourceMetadataStore.class)
public class MongoResourceMetadataStore implements ResourceMetadataStore {

    private final FamilyHelpers<MongoVersionDocumentStore> helpers;

    public MongoResourceMetadataStore(MongoDatabase database, WriteStamper stamper) {
        this.helpers = new FamilyHelpers<>((family, subtype) -> helper(database, stamper, family, subtype));
    }

    private static MongoVersionDocumentStore helper(MongoDatabase database, WriteStamper stamper, StampedFamily family,
                                                    String subtype) {
        if (family.discriminatorField() != null) {
            return new MongoVersionDocumentStore(database.getCollection(family.headerCollection()),
                    database.getCollection(family.versionCollection()), family.idField(), family.name(),
                    family.discriminatorField(), subtype, stamper);
        }
        return new MongoVersionDocumentStore(database.getCollection(family.headerCollection()),
                database.getCollection(family.versionCollection()), family.idField(), family.name(),
                family.versionScheme(), stamper);
    }

    @Override
    public ItemMetadata getDocumentMetadata(StampedFamily family, String subtype, String namespace, ResourceId id) {
        return id instanceof NumericResourceId numeric
                ? helpers.of(family, subtype).getHeaderMetadata(namespace, numeric.value())
                : null;
    }

    @Override
    public ItemMetadata getVersionMetadata(StampedFamily family, String subtype, String namespace, ResourceId id,
                                           String version) {
        return id instanceof NumericResourceId numeric
                ? helpers.of(family, subtype).getVersionMetadata(namespace, numeric.value(), version)
                : null;
    }

    @Override
    public Set<String> archivedDocumentIds(StampedFamily family, String subtype, String namespace) {
        return helpers.of(family, subtype).archivedHeaderIds(namespace).stream()
                .map(String::valueOf).collect(Collectors.toSet());
    }

    @Override
    public Set<String> hiddenVersions(StampedFamily family, String subtype, String namespace, ResourceId id) {
        if (!(id instanceof NumericResourceId numeric)) {
            return Set.of();
        }
        MongoVersionDocumentStore helper = helpers.of(family, subtype);
        Set<String> hidden = new HashSet<>(helper.listVersions(namespace, numeric.value(), true));
        hidden.removeAll(helper.listVersions(namespace, numeric.value(), false));
        return hidden;
    }

    @Override
    public boolean patchDocumentMetadata(StampedFamily family, String subtype, String namespace, ResourceId id,
                                         MetadataPatch patch) {
        return id instanceof NumericResourceId numeric
                && helpers.of(family, subtype).patchHeaderMetadata(namespace, numeric.value(), patch);
    }

    @Override
    public boolean patchVersionMetadata(StampedFamily family, String subtype, String namespace, ResourceId id,
                                        String version, MetadataPatch patch) {
        return id instanceof NumericResourceId numeric
                && helpers.of(family, subtype).patchVersionMetadata(namespace, numeric.value(), version, patch);
    }
}
