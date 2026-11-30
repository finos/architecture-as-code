package org.finos.calm.store.github.registry;

import org.finos.calm.domain.exception.AmbiguousResourceIdException;
import org.junit.jupiter.api.Test;

import java.nio.file.Path;
import java.time.Instant;
import java.util.List;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TestRegistryLookupShould {

    private final RegistryEntry entry = new RegistryEntry(
            "foo", Path.of("patterns/foo.json"), RegistryResourceType.PATTERN, "Foo", Instant.now());

    private final RegistryEntry rootEntry = new RegistryEntry(
            "foo", Path.of("patterns/foo.json"), RegistryResourceType.PATTERN, "Foo", Instant.now());
    private final RegistryEntry folderEntry = new RegistryEntry(
            "foo", Path.of("patterns/team/foo.json"), RegistryResourceType.PATTERN, "Foo", Instant.now());
    private final RegistryEntry variantEntry = new RegistryEntry(
            "foo", Path.of("patterns/foo.dev.json"), RegistryResourceType.PATTERN, "Foo", Instant.now());

    @Test
    void return_null_when_nothing_matches() {
        assertThat(RegistryLookup.singleOrNull(List.of(), null, null), nullValue());
        assertThat(RegistryLookup.singleOrNull(null, null, null), nullValue());
    }

    @Test
    void return_the_only_match() {
        assertThat(RegistryLookup.singleOrNull(List.of(entry), null, null), equalTo(entry));
    }

    @Test
    void fail_closed_when_the_id_is_ambiguous() {
        assertThrows(AmbiguousResourceIdException.class,
                () -> RegistryLookup.singleOrNull(List.of(entry, entry), null, null));
    }

    @Test
    void prefer_the_root_file_when_path_is_not_supplied() {
        assertThat(RegistryLookup.singleOrNull(List.of(folderEntry, rootEntry), null, null), equalTo(rootEntry));
    }

    @Test
    void prefer_the_single_extension_file_when_variant_is_not_supplied() {
        assertThat(RegistryLookup.singleOrNull(List.of(variantEntry, rootEntry), null, null), equalTo(rootEntry));
    }

    @Test
    void prefer_the_file_with_no_variant_when_only_a_path_is_supplied() {
        RegistryEntry folderVariant = new RegistryEntry(
                "foo", Path.of("patterns/team/foo.dev.json"), RegistryResourceType.PATTERN, "Foo", Instant.now());
        assertThat(RegistryLookup.singleOrNull(List.of(folderVariant, folderEntry), "team", null), equalTo(folderEntry));
    }

    @Test
    void fail_closed_when_no_match_has_the_missing_part_absent() {
        RegistryEntry otherFolder = new RegistryEntry(
                "foo", Path.of("patterns/other/foo.json"), RegistryResourceType.PATTERN, "Foo", Instant.now());
        assertThrows(AmbiguousResourceIdException.class,
                () -> RegistryLookup.singleOrNull(List.of(folderEntry, otherFolder), null, null));
    }

    @Test
    void keep_an_explicit_empty_value_as_none() {
        // find() has already filtered by the supplied parts, including "none".
        assertThat(RegistryLookup.singleOrNull(List.of(rootEntry), "", null), equalTo(rootEntry));
        assertThat(RegistryLookup.singleOrNull(List.of(folderEntry), "team", ""), equalTo(folderEntry));
    }
}
