package org.finos.calm.config;

import org.finos.calm.domain.Architecture;
import org.finos.calm.domain.namespaces.NamespaceInfo;
import org.finos.calm.store.ArchitectureStore;
import org.finos.calm.store.LayoutStore;
import org.finos.calm.store.NamespaceStore;
import org.finos.calm.store.util.SystemWrites;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TestStandaloneDemoSeederShould {

    private StandaloneDemoSeeder seeder;
    private NamespaceStore namespaceStore;
    private ArchitectureStore architectureStore;

    @BeforeEach
    void setup() {
        namespaceStore = mock(NamespaceStore.class);
        architectureStore = mock(ArchitectureStore.class);
        seeder = new StandaloneDemoSeeder();
        seeder.namespaceStore = namespaceStore;
        seeder.architectureStore = architectureStore;
        seeder.layoutStore = mock(LayoutStore.class);
        seeder.databaseMode = "standalone";
        seeder.seedDemoEnabled = true;
    }

    @Test
    void seed_the_demo_architecture_as_the_system_writer() throws Exception {
        when(namespaceStore.getNamespaces()).thenReturn(List.of());
        AtomicBoolean systemWrites = new AtomicBoolean();
        when(architectureStore.createArchitectureForNamespace(any(Architecture.class))).thenAnswer(invocation -> {
            systemWrites.set(SystemWrites.active());
            return new Architecture.ArchitectureBuilder().setId(1).build();
        });

        seeder.onStart(null);

        assertThat(systemWrites.get(), is(true));
        assertThat(SystemWrites.active(), is(false));
    }

    @Test
    void not_seed_when_the_database_already_has_data() throws Exception {
        when(namespaceStore.getNamespaces()).thenReturn(List.of(mock(NamespaceInfo.class)));

        seeder.onStart(null);

        verify(architectureStore, never()).createArchitectureForNamespace(any(Architecture.class));
    }
}
