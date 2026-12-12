package org.finos.calm.store.nitrite;

import io.quarkus.arc.lookup.LookupIfProperty;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Typed;
import jakarta.inject.Inject;
import org.dizitart.no2.Nitrite;
import org.finos.calm.config.StandaloneQualifier;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.util.FamilyHelpers;
import org.finos.calm.store.util.NitriteVersionDocumentStore;
import org.finos.calm.store.util.StampedFamily;
import org.finos.calm.store.util.WriteStamper;

import java.util.HashSet;
import java.util.Set;
import java.util.stream.Collectors;

@LookupIfProperty(name = "calm.database.mode", stringValue = "standalone")
@ApplicationScoped
@Typed(NitriteResourceMetadataStore.class)
public class NitriteResourceMetadataStore implements ResourceMetadataStore {

    private final FamilyHelpers<NitriteVersionDocumentStore> helpers;

    @Inject
    public NitriteResourceMetadataStore(@StandaloneQualifier Nitrite db, WriteStamper stamper) {
        this.helpers = new FamilyHelpers<>((family, subtype) -> helper(db, stamper, family, subtype));
    }

    private static NitriteVersionDocumentStore helper(Nitrite db, WriteStamper stamper, StampedFamily family,
                                                      String subtype) {
        if (family.discriminatorField() != null) {
            return new NitriteVersionDocumentStore(db.getCollection(family.headerCollection()),
                    db.getCollection(family.versionCollection()), family.idField(), family.name(),
                    family.discriminatorField(), subtype, stamper);
        }
        return new NitriteVersionDocumentStore(db.getCollection(family.headerCollection()),
                db.getCollection(family.versionCollection()), family.idField(), family.name(),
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
        NitriteVersionDocumentStore helper = helpers.of(family, subtype);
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
