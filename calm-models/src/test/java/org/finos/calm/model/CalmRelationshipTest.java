package org.finos.calm.model;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CalmRelationshipTest {

    static CalmArchitecture arch;

    @BeforeAll
    static void loadFixture() throws Exception {
        ObjectMapper mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        try (InputStream is = CalmRelationshipTest.class.getResourceAsStream("/test-architecture.json")) {
            arch = CalmArchitecture.parse(new String(is.readAllBytes(), StandardCharsets.UTF_8), mapper);
        }
    }

    @Test
    void relationship_hasUniqueIdAndDescription() {
        CalmRelationship rel = arch.getRelationships().stream()
            .filter(r -> r.uniqueId().equals("rel-connects"))
            .findFirst().orElseThrow();
        assertThat(rel.uniqueId()).isEqualTo("rel-connects");
        assertThat(rel.description()).contains("Service writes to DB");
    }

    @Test
    void relationship_hasProtocolAsEnumAndExtension() {
        CalmRelationship rel = arch.getRelationships().stream()
            .filter(r -> r.uniqueId().equals("rel-connects"))
            .findFirst().orElseThrow();
        assertThat(rel.protocol()).contains(CalmProtocol.JDBC);
        assertThat(rel.parseExtension("protocol", String.class)).contains("JDBC");
    }

    @Test
    void relationship_exposesProtocolOutsideTheEnumOnlyAsExtension() {
        CalmRelationship rel = parseRelationshipWithProtocol("\"gRPC\"");
        assertThat(rel.protocol()).isEmpty();
        assertThat(rel.parseExtension("protocol", String.class)).contains("gRPC");
    }

    @Test
    void relationship_exposesNonStringProtocolOnlyAsExtension() {
        CalmRelationship rel = parseRelationshipWithProtocol("{\"name\": \"gRPC\"}");
        assertThat(rel.protocol()).isEmpty();
        assertThat(rel.parseExtension("protocol", JsonNode.class))
            .hasValueSatisfying(node -> assertThat(node.get("name").asText()).isEqualTo("gRPC"));
    }

    @Test
    void relationship_keepsExplicitNullProtocolAsExtension() {
        CalmRelationship rel = parseRelationshipWithProtocol("null");
        assertThat(rel.protocol()).isEmpty();
        assertThat(rel.parseExtension("protocol", JsonNode.class))
            .hasValueSatisfying(node -> assertThat(node.isNull()).isTrue());
        assertThat(rel.parseExtension("protocol", String.class)).isEmpty();
    }

    @Test
    void relationship_withoutProtocol_hasNoProtocolExtension() {
        CalmRelationship rel = arch.getRelationships().stream()
            .filter(r -> r.uniqueId().equals("rel-deployed-in"))
            .findFirst().orElseThrow();
        assertThat(rel.parseExtension("protocol", JsonNode.class)).isEmpty();
    }

    @Test
    void protocolEnum_resolvesEveryName() {
        ObjectMapper mapper = new ObjectMapper();
        for (CalmProtocol value : CalmProtocol.values()) {
            String name = mapper.convertValue(value, String.class);
            assertThat(parseRelationshipWithProtocol("\"" + name + "\"").protocol()).contains(value);
        }
    }

    private static CalmRelationship parseRelationshipWithProtocol(String protocolJson) {
        String json = """
            {"relationships": [{
                "unique-id": "rel",
                "relationship-type": {"connects": {"source": {"node": "a"}, "destination": {"node": "b"}}},
                "protocol": %s
            }]}
            """.formatted(protocolJson);
        return CalmArchitecture.parse(json, new ObjectMapper()).getRelationships().get(0);
    }

    @Test
    void relationship_withoutProtocol_returnsEmpty() {
        CalmRelationship rel = arch.getRelationships().stream()
            .filter(r -> r.uniqueId().equals("rel-deployed-in"))
            .findFirst().orElseThrow();
        assertThat(rel.protocol()).isEmpty();
    }

    @Test
    void parseExtension_returnsTypedObject_whenPresent() {
        record Sla(@JsonProperty("max-latency-ms") int maxLatencyMs,
                   @JsonProperty("availability") String availability) {}

        CalmRelationship rel = arch.getRelationships().stream()
            .filter(r -> r.uniqueId().equals("rel-connects"))
            .findFirst().orElseThrow();

        Sla sla = rel.parseExtension("sla", Sla.class).orElseThrow();
        assertThat(sla.maxLatencyMs()).isEqualTo(50);
        assertThat(sla.availability()).isEqualTo("99.9%");
    }

    @Test
    void parseExtension_returnsEmpty_whenAbsent() {
        CalmRelationship rel = arch.getRelationships().stream()
            .filter(r -> r.uniqueId().equals("rel-connects"))
            .findFirst().orElseThrow();
        assertThat(rel.parseExtension("no-such-extension", String.class)).isEmpty();
    }

    @Test
    void parseExtension_throwsCalmExtensionParseException_whenMalformed() {
        record Bad(@JsonProperty("max-latency-ms") java.time.LocalDate maxLatencyMs) {}

        CalmRelationship rel = arch.getRelationships().stream()
            .filter(r -> r.uniqueId().equals("rel-connects"))
            .findFirst().orElseThrow();

        assertThatThrownBy(() -> rel.parseExtension("sla", Bad.class))
            .isInstanceOf(CalmExtensionParseException.class);
    }

    @Test
    void relationship_withNoExtensions_returnsEmptyForAnyKey() {
        CalmRelationship rel = arch.getRelationships().stream()
            .filter(r -> r.uniqueId().equals("rel-deployed-in"))
            .findFirst().orElseThrow();
        assertThat(rel.parseExtension("sla", Object.class)).isEmpty();
    }
}
