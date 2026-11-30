package org.finos.calm.store.producer;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Instance;
import jakarta.enterprise.inject.Produces;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.finos.calm.config.DatabaseMode;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.github.GitHubWriteStampStore;
import org.finos.calm.store.mongo.MongoWriteStampStore;
import org.finos.calm.store.nitrite.NitriteWriteStampStore;

@ApplicationScoped
public class WriteStampStoreProducer {

    @Inject
    @ConfigProperty(name = "calm.database.mode", defaultValue = "mongo")
    String databaseMode;

    @Inject
    Instance<MongoWriteStampStore> mongoStore;

    @Inject
    Instance<NitriteWriteStampStore> nitriteStore;

    @Inject
    Instance<GitHubWriteStampStore> gitHubStore;

    @Produces
    @ApplicationScoped
    public WriteStampStore produceWriteStampStore() {
        if (DatabaseMode.GITHUB.equals(databaseMode)) {
            return gitHubStore.get();
        } else if (DatabaseMode.STANDALONE.equals(databaseMode)) {
            return nitriteStore.get();
        }
        return mongoStore.get();
    }
}
