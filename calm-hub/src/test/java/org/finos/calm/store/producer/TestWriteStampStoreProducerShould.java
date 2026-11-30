package org.finos.calm.store.producer;

import jakarta.enterprise.inject.Instance;
import org.finos.calm.store.github.GitHubWriteStampStore;
import org.finos.calm.store.mongo.MongoWriteStampStore;
import org.finos.calm.store.nitrite.NitriteWriteStampStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.sameInstance;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class TestWriteStampStoreProducerShould {

    private final MongoWriteStampStore mongoStore = mock(MongoWriteStampStore.class);
    private final NitriteWriteStampStore nitriteStore = mock(NitriteWriteStampStore.class);
    private final GitHubWriteStampStore gitHubStore = mock(GitHubWriteStampStore.class);
    private WriteStampStoreProducer producer;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setup() {
        producer = new WriteStampStoreProducer();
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

        assertThat(producer.produceWriteStampStore(), sameInstance(mongoStore));
    }

    @Test
    void produce_the_nitrite_store_in_standalone_mode() {
        producer.databaseMode = "standalone";

        assertThat(producer.produceWriteStampStore(), sameInstance(nitriteStore));
    }

    @Test
    void produce_the_github_store_in_github_mode() {
        producer.databaseMode = "github";

        assertThat(producer.produceWriteStampStore(), sameInstance(gitHubStore));
    }
}
