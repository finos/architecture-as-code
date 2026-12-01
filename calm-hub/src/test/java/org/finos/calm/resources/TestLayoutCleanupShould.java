package org.finos.calm.resources;

import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.store.LayoutStore;
import org.finos.calm.store.PatternLayoutStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.Logger;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;

@ExtendWith(MockitoExtension.class)
class TestLayoutCleanupShould {

    @Mock
    private LayoutStore layoutStore;

    @Mock
    private PatternLayoutStore patternLayoutStore;

    @Mock
    private Logger logger;

    @Test
    void delete_the_architecture_layout() throws NamespaceNotFoundException {
        LayoutCleanup.deleteLayout(layoutStore, logger, "finos", 42);

        verify(layoutStore).deleteLayout("finos", 42);
    }

    @Test
    void log_rather_than_throw_when_namespace_vanishes_during_architecture_layout_cleanup() throws NamespaceNotFoundException {
        doThrow(new NamespaceNotFoundException())
                .when(layoutStore).deleteLayout("finos", 42);

        assertDoesNotThrow(() -> LayoutCleanup.deleteLayout(layoutStore, logger, "finos", 42));

        verify(layoutStore).deleteLayout("finos", 42);
    }

    @Test
    void log_rather_than_throw_when_architecture_layout_store_fails_at_runtime() throws NamespaceNotFoundException {
        doThrow(new RuntimeException("connection reset"))
                .when(layoutStore).deleteLayout("finos", 42);

        assertDoesNotThrow(() -> LayoutCleanup.deleteLayout(layoutStore, logger, "finos", 42));

        verify(layoutStore).deleteLayout("finos", 42);
    }

    @Test
    void delete_the_pattern_layout() throws NamespaceNotFoundException {
        LayoutCleanup.deleteLayout(patternLayoutStore, logger, "finos", 7);

        verify(patternLayoutStore).deleteLayout("finos", 7);
    }

    @Test
    void log_rather_than_throw_when_namespace_vanishes_during_pattern_layout_cleanup() throws NamespaceNotFoundException {
        doThrow(new NamespaceNotFoundException())
                .when(patternLayoutStore).deleteLayout("finos", 7);

        assertDoesNotThrow(() -> LayoutCleanup.deleteLayout(patternLayoutStore, logger, "finos", 7));

        verify(patternLayoutStore).deleteLayout("finos", 7);
    }

    @Test
    void log_rather_than_throw_when_pattern_layout_store_fails_at_runtime() throws NamespaceNotFoundException {
        doThrow(new RuntimeException("connection reset"))
                .when(patternLayoutStore).deleteLayout("finos", 7);

        assertDoesNotThrow(() -> LayoutCleanup.deleteLayout(patternLayoutStore, logger, "finos", 7));

        verify(patternLayoutStore).deleteLayout("finos", 7);
    }
}
