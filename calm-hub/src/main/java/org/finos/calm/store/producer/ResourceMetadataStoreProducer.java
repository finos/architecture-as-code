package org.finos.calm.store.producer;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Instance;
import jakarta.enterprise.inject.Produces;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.finos.calm.config.DatabaseMode;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.github.GitHubResourceMetadataStore;
import org.finos.calm.store.mongo.MongoResourceMetadataStore;
import org.finos.calm.store.nitrite.NitriteResourceMetadataStore;

@ApplicationScoped
public class ResourceMetadataStoreProducer {

    @Inject
    @ConfigProperty(name = "calm.database.mode", defaultValue = "mongo")
    String databaseMode;

    @Inject
    Instance<MongoResourceMetadataStore> mongoStore;

    @Inject
    Instance<NitriteResourceMetadataStore> nitriteStore;

    @Inject
    Instance<GitHubResourceMetadataStore> gitHubStore;

    @Produces
    @ApplicationScoped
    public ResourceMetadataStore produceResourceMetadataStore() {
        if (DatabaseMode.GITHUB.equals(databaseMode)) {
            return gitHubStore.get();
        } else if (DatabaseMode.STANDALONE.equals(databaseMode)) {
            return nitriteStore.get();
        }
        return mongoStore.get();
    }
}
