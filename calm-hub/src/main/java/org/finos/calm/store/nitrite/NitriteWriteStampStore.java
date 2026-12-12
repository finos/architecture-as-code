package org.finos.calm.store.nitrite;

import io.quarkus.arc.lookup.LookupIfProperty;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Typed;
import jakarta.inject.Inject;
import org.dizitart.no2.Nitrite;
import org.finos.calm.config.StandaloneQualifier;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.NitriteVersionDocumentStore;
import org.finos.calm.store.util.StampReaders;
import org.finos.calm.store.util.StampedFamily;

import java.util.Map;

@LookupIfProperty(name = "calm.database.mode", stringValue = "standalone")
@ApplicationScoped
@Typed(NitriteWriteStampStore.class)
public class NitriteWriteStampStore implements WriteStampStore {

    private final StampReaders<NitriteVersionDocumentStore> readers;

    @Inject
    public NitriteWriteStampStore(@StandaloneQualifier Nitrite db) {
        this.readers = new StampReaders<>((family, subtype) -> helper(db, family, subtype),
                new StampReaders.Reads<>() {
                    @Override
                    public WriteStamps one(NitriteVersionDocumentStore helper, String namespace, int id, String version) {
                        return helper.getVersionStamps(namespace, id, version);
                    }

                    @Override
                    public Map<String, WriteStamps> all(NitriteVersionDocumentStore helper, String namespace, int id) {
                        return helper.listVersionStamps(namespace, id);
                    }
                });
    }

    private static NitriteVersionDocumentStore helper(Nitrite db, StampedFamily family, String subtype) {
        if (family.discriminatorField() != null) {
            return new NitriteVersionDocumentStore(db.getCollection(family.headerCollection()),
                    db.getCollection(family.versionCollection()), family.idField(), family.name(),
                    family.discriminatorField(), subtype, StampReaders.readOnlyStamper());
        }
        return new NitriteVersionDocumentStore(db.getCollection(family.headerCollection()),
                db.getCollection(family.versionCollection()), family.idField(), family.name(),
                family.versionScheme(), StampReaders.readOnlyStamper());
    }

    @Override
    public WriteStamps getVersionStamps(StampedFamily family, String subtype, String namespace, ResourceId id,
                                        String version) {
        return readers.one(family, subtype, namespace, id, version);
    }

    @Override
    public Map<String, WriteStamps> getVersionStamps(StampedFamily family, String subtype, String namespace,
                                                     ResourceId id) {
        return readers.all(family, subtype, namespace, id);
    }
}
