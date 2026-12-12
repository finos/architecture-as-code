package org.finos.calm.store.mongo;

import com.mongodb.client.MongoDatabase;
import io.quarkus.arc.lookup.LookupIfProperty;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Typed;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.MongoVersionDocumentStore;
import org.finos.calm.store.util.StampReaders;
import org.finos.calm.store.util.StampedFamily;

import java.util.Map;

@LookupIfProperty(name = "calm.database.mode", stringValue = "mongo", lookupIfMissing = true)
@ApplicationScoped
@Typed(MongoWriteStampStore.class)
public class MongoWriteStampStore implements WriteStampStore {

    private final StampReaders<MongoVersionDocumentStore> readers;

    public MongoWriteStampStore(MongoDatabase database) {
        this.readers = new StampReaders<>((family, subtype) -> helper(database, family, subtype),
                new StampReaders.Reads<>() {
                    @Override
                    public WriteStamps one(MongoVersionDocumentStore helper, String namespace, int id, String version) {
                        return helper.getVersionStamps(namespace, id, version);
                    }

                    @Override
                    public Map<String, WriteStamps> all(MongoVersionDocumentStore helper, String namespace, int id) {
                        return helper.listVersionStamps(namespace, id);
                    }
                });
    }

    private static MongoVersionDocumentStore helper(MongoDatabase database, StampedFamily family, String subtype) {
        if (family.discriminatorField() != null) {
            return new MongoVersionDocumentStore(database.getCollection(family.headerCollection()),
                    database.getCollection(family.versionCollection()), family.idField(), family.name(),
                    family.discriminatorField(), subtype, StampReaders.readOnlyStamper());
        }
        return new MongoVersionDocumentStore(database.getCollection(family.headerCollection()),
                database.getCollection(family.versionCollection()), family.idField(), family.name(),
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
