package org.finos.calm.store.github;

import org.finos.calm.domain.search.GroupedSearchResults;
import org.finos.calm.store.SearchStore;
import org.finos.calm.store.github.registry.RegistryEntry;
import org.finos.calm.store.github.registry.RegistryResourceType;
import org.finos.calm.store.github.registry.ResourceRegistry;
import org.finos.calm.store.github.registry.RegistrySnapshot;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.notNullValue;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@MockitoSettings(strictness = Strictness.LENIENT)
@ExtendWith(MockitoExtension.class)
class TestGitHubSearchStoreShould {

    @Mock
    private ResourceRegistry registryService;

    private GitHubSearchStore store;

    @BeforeEach
    void setup() {
        store = new GitHubSearchStore(registryService);
        when(registryService.getSnapshot()).thenReturn(RegistrySnapshot.EMPTY);
    }

    @Test
    void ignore_the_archived_flag_because_github_mode_has_no_archive() {
        for (boolean includeArchived : new boolean[]{true, false}) {
            GroupedSearchResults result = store.search("test query", Optional.empty(), Optional.empty(), includeArchived);

            assertThat(result, is(notNullValue()));
            assertThat(result.getArchitectures(), is(empty()));
            assertThat(result.getAdrs(), is(empty()));
        }
    }

    @Test
    void return_empty_grouped_search_results() {
        GroupedSearchResults result = store.search("test query", Optional.empty(), Optional.empty());

        assertThat(result, is(notNullValue()));
        assertThat(result.getArchitectures(), is(empty()));
        assertThat(result.getPatterns(), is(empty()));
        assertThat(result.getFlows(), is(empty()));
        assertThat(result.getStandards(), is(empty()));
        assertThat(result.getInterfaces(), is(empty()));
        assertThat(result.getControls(), is(empty()));
        assertThat(result.getAdrs(), is(empty()));
    }

    @Test
    void return_empty_results_with_readable_namespaces() {
        GroupedSearchResults result = store.search("test", Optional.of(Set.of("finos")), Optional.empty());

        assertThat(result, is(notNullValue()));
        assertThat(result.getArchitectures(), is(empty()));
    }

    @Test
    void return_empty_for_blank_query() {
        GroupedSearchResults result = store.search("", Optional.empty(), Optional.empty());
        assertThat(result.getArchitectures(), is(empty()));
    }

    @Test
    void return_empty_for_null_query() {
        GroupedSearchResults result = store.search(null, Optional.empty(), Optional.empty());
        assertThat(result.getArchitectures(), is(empty()));
    }

    @Test
    void find_entries_matching_query_by_name() {
        org.finos.calm.store.github.registry.RegistryEntry entry = new org.finos.calm.store.github.registry.RegistryEntry(
                "payment-svc", java.nio.file.Path.of("architectures/payment.json"),
                org.finos.calm.store.github.registry.RegistryResourceType.ARCHITECTURE, "Payment Service", java.time.Instant.now());
        org.finos.calm.store.github.registry.RegistrySnapshot snapshot = new org.finos.calm.store.github.registry.RegistrySnapshot(
                java.util.Map.of("finos", java.util.List.of(entry))
        );
        when(registryService.getSnapshot()).thenReturn(snapshot);

        GroupedSearchResults result = store.search("payment", Optional.empty(), Optional.empty());

        assertThat(result.getArchitectures(), is(org.hamcrest.Matchers.not(empty())));
        assertThat(result.getArchitectures().get(0).getName(), is("Payment Service"));
    }

    @Test
    void not_let_one_types_matches_starve_another_types_matches() {
        // More architecture matches than the old combined cap (MAX_RESULTS_PER_TYPE * 7)
        // could ever let through, all sorting ahead of the one pattern match in the
        // merged, per-namespace-ordered stream. The pattern match must still come back.
        List<RegistryEntry> entries = new ArrayList<>();
        for (int i = 0; i < (SearchStore.MAX_RESULTS_PER_TYPE * 7) + 5; i++) {
            entries.add(new RegistryEntry("payment-arch-" + i, Path.of("architectures/payment-" + i + ".json"),
                    RegistryResourceType.ARCHITECTURE, "Payment Architecture " + i, Instant.now()));
        }
        entries.add(new RegistryEntry("payment-pattern", Path.of("patterns/payment.json"),
                RegistryResourceType.PATTERN, "Payment Pattern", Instant.now()));

        RegistrySnapshot snapshot = new RegistrySnapshot(Map.of("finos", entries));
        when(registryService.getSnapshot()).thenReturn(snapshot);

        GroupedSearchResults result = store.search("payment", Optional.empty(), Optional.empty());

        assertThat(result.getArchitectures(), is(org.hamcrest.Matchers.not(empty())));
        assertThat(result.getPatterns(), is(org.hamcrest.Matchers.not(empty())));
        assertThat(result.getPatterns().get(0).getName(), is("Payment Pattern"));
    }

    @Test
    void return_json_adrs_but_not_markdown_ones_the_adr_store_cannot_serve() {
        RegistryEntry json = new RegistryEntry("payment-decision", Path.of("adrs/payment-decision.json"),
                RegistryResourceType.ADR, "payment-decision", Instant.now());
        RegistryEntry markdown = new RegistryEntry("payment-notes", Path.of("adrs/payment-notes.md"),
                RegistryResourceType.ADR, "payment notes", Instant.now());
        when(registryService.getSnapshot()).thenReturn(
                new RegistrySnapshot(Map.of("finos", List.of(json, markdown))));

        GroupedSearchResults result = store.search("payment", Optional.empty(), Optional.empty());

        assertThat(result.getAdrs(), hasSize(1));
        assertThat(result.getAdrs().get(0).getName(), is("payment-decision"));
        assertThat(result.getAdrs().get(0).getId(), is("payment-decision".hashCode() & 0x7FFFFFFF));
        assertThat(result.getAdrs().get(0).getNamespace(), is("finos"));
    }

    @Test
    void only_return_results_from_readable_namespaces_using_a_single_snapshot() {
        RegistryEntry visible = new RegistryEntry("payment-svc", Path.of("architectures/payment.json"),
                RegistryResourceType.ARCHITECTURE, "Payment Service", Instant.now());
        RegistryEntry hidden = new RegistryEntry("payment-hidden", Path.of("architectures/hidden.json"),
                RegistryResourceType.ARCHITECTURE, "Payment Hidden", Instant.now());
        when(registryService.getSnapshot()).thenReturn(new RegistrySnapshot(
                Map.of("finos", List.of(visible), "other", List.of(hidden))));

        GroupedSearchResults result = store.search("payment", Optional.of(Set.of("finos")), Optional.empty());

        assertThat(result.getArchitectures().size(), is(1));
        assertThat(result.getArchitectures().get(0).getName(), is("Payment Service"));
        assertThat(result.getArchitectures().get(0).getNamespace(), is("finos"));
        verify(registryService, times(1)).getSnapshot();
    }
}
