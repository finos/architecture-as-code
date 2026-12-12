package org.finos.calm.store.nitrite;

import org.dizitart.no2.Nitrite;
import org.finos.calm.domain.GitHubResourceId;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.util.ControlConfigurationNamespace;
import org.finos.calm.store.util.NitriteVersionDocumentStore;
import org.finos.calm.store.util.StampReaders;
import org.finos.calm.store.util.StampedFamily;
import org.finos.calm.store.util.VersionScheme;
import org.finos.calm.store.util.WriteStamp;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.anEmptyMap;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** Writes through the version helper as the stores do, then reads through the stamp reader. */
class TestNitriteWriteStampStoreShould {

    private static final WriteStamp STAMP = new WriteStamp("2026-11-30T10:15:30.123Z", "alice");
    private static final WriteStamps EXPECTED = new WriteStamps(STAMP.dateTime(), "alice", STAMP.dateTime(), "alice");

    private Nitrite database;
    private NitriteWriteStampStore reader;

    @BeforeEach
    void setup() {
        database = Nitrite.builder().openOrCreate();
        reader = new NitriteWriteStampStore(database);
    }

    @AfterEach
    void close() {
        database.close();
    }

    @Test
    void read_the_stamps_of_a_version_that_a_store_wrote() {
        NitriteVersionDocumentStore architectures = new NitriteVersionDocumentStore(database.getCollection("architectures"),
                database.getCollection("architectureVersions"), "architectureId", "Architecture", () -> STAMP);
        architectures.createHeader("finos", 1, "name", "description");
        architectures.createFirstVersion("finos", 1, "{}");

        assertThat(reader.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", new NumericResourceId(1), "1.0.0"),
                is(EXPECTED));
        assertThat(reader.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", new NumericResourceId(1)),
                is(Map.of("1.0.0", EXPECTED)));
    }

    @Test
    void read_the_revisions_of_an_adr_in_numeric_order() {
        NitriteVersionDocumentStore adrs = new NitriteVersionDocumentStore(database.getCollection("adrs"),
                database.getCollection("adrVersions"), "adrId", "ADR", VersionScheme.NUMERIC, () -> STAMP);
        adrs.createHeader("finos", 1, "name", "description");
        adrs.createFirstVersion("finos", 1, "10", "{}");
        adrs.createVersion("finos", 1, "2", "{}");

        assertThat(reader.getVersionStamps(StampedFamily.ADR, null, "finos", new NumericResourceId(1)).keySet(),
                contains("2", "10"));
    }

    @Test
    void read_only_the_subtype_of_a_family_with_a_discriminator() {
        NitriteVersionDocumentStore knowledge = documents("knowledge");
        knowledge.createHeader("finos", 1, "name", "description");
        knowledge.createFirstVersion("finos", 1, "1.0.0", "{}");

        assertThat(reader.getVersionStamps(StampedFamily.DOCUMENT, "knowledge", "finos", new NumericResourceId(1), "1.0.0"),
                is(EXPECTED));
        assertThat(reader.getVersionStamps(StampedFamily.DOCUMENT, "runbook", "finos", new NumericResourceId(1), "1.0.0"),
                is(WriteStamps.NONE));
    }

    @Test
    void read_a_control_configuration_under_its_derived_namespace() {
        String namespace = ControlConfigurationNamespace.of("security", 7);
        NitriteVersionDocumentStore configurations = new NitriteVersionDocumentStore(
                database.getCollection("controlConfigurations"), database.getCollection("controlConfigurationVersions"),
                "configurationId", "Configuration", () -> STAMP);
        configurations.createHeader(namespace, 1, "name", "description");
        configurations.createFirstVersion(namespace, 1, "{}");

        assertThat(reader.getVersionStamps(StampedFamily.CONTROL_CONFIGURATION, null, namespace,
                new NumericResourceId(1), "1.0.0"), is(EXPECTED));
    }

    @Test
    void return_no_stamps_for_a_missing_version_or_a_github_id() {
        assertThat(reader.getVersionStamps(StampedFamily.PATTERN, null, "finos", new NumericResourceId(9), "1.0.0"),
                is(WriteStamps.NONE));
        assertThat(reader.getVersionStamps(StampedFamily.PATTERN, null, "finos", new GitHubResourceId("p", null, null)),
                is(anEmptyMap()));
    }

    @Test
    void refuse_a_family_with_a_discriminator_and_no_subtype() {
        assertThrows(IllegalArgumentException.class, () -> reader.getVersionStamps(StampedFamily.CONVENTION, null,
                "finos", new NumericResourceId(1), "1.0.0"));
    }

    @Test
    void refuse_a_write_through_a_reader_helper() {
        assertThrows(IllegalStateException.class, () -> StampReaders.readOnlyStamper().stamp());
    }

    private NitriteVersionDocumentStore documents(String type) {
        return new NitriteVersionDocumentStore(database.getCollection("documents"),
                database.getCollection("documentVersions"), "documentId", "Document", "documentType", type,
                () -> STAMP);
    }
}
