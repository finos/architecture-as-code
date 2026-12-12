package org.finos.calm.store.producer;

import jakarta.enterprise.inject.Instance;
import org.finos.calm.store.github.GitHubResourceMetadataStore;
import org.finos.calm.store.mongo.MongoResourceMetadataStore;
import org.finos.calm.store.nitrite.NitriteResourceMetadataStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.sameInstance;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class TestResourceMetadataStoreProducerShould {

    private final MongoResourceMetadataStore mongoStore = mock(MongoResourceMetadataStore.class);
    private final NitriteResourceMetadataStore nitriteStore = mock(NitriteResourceMetadataStore.class);
    private final GitHubResourceMetadataStore gitHubStore = mock(GitHubResourceMetadataStore.class);
    private ResourceMetadataStoreProducer producer;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setup() {
        producer = new ResourceMetadataStoreProducer();
        producer.mongoStore = mock(Instance.class);
        producer.nitriteStore = mock(Instance.class);
        producer.gitHubStore = mock(Instance.class);
        when(producer.mongoStore.get()).thenReturn(mongoStore);
        when(producer.nitriteStore.get()).thenReturn(nitriteStore);
        when(producer.gitHubStore.get()).thenReturn(gitHubStore);
    }

    @Test
    void produce_the_mongo_store_in_mongo_mode() {
        producer.databaseMode = "mongo";

        assertThat(producer.produceResourceMetadataStore(), sameInstance(mongoStore));
    }

    @Test
    void produce_the_nitrite_store_in_standalone_mode() {
        producer.databaseMode = "standalone";

        assertThat(producer.produceResourceMetadataStore(), sameInstance(nitriteStore));
    }

    @Test
    void produce_the_github_store_in_github_mode() {
        producer.databaseMode = "github";

        assertThat(producer.produceResourceMetadataStore(), sameInstance(gitHubStore));
    }
}
