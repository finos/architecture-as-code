package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.TextContent;
import io.quarkiverse.mcp.server.ToolResponse;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.ResourceIds;
import org.finos.calm.services.ResourceIdResolver;
import jakarta.json.Json;
import org.finos.calm.domain.conventions.ConventionType;
import org.finos.calm.domain.conventions.ResolvedConventionDefault;
import org.finos.calm.domain.exception.ConventionNotFoundException;
import org.finos.calm.domain.exception.ConventionVersionNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.services.ConventionService;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Optional;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TestConventionToolsShould {

    private static final ConventionType C4 = ConventionType.C4_MAPPING;

    @Mock
    WriteStampStore writeStamps;

    @Mock
    ResourceMetadataStore resourceMetadata;

    @Mock
    ConventionService conventionService;

    @Mock
    ResourceIdResolver resourceIdResolver;

    @InjectMocks
    ConventionTools conventionTools;

    @BeforeEach
    void setup() {
        conventionTools.mcpEnabled = true;
        lenient().when(resourceIdResolver.forStorage(anyString(), any(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
        lenient().when(resourceIdResolver.numericForWrite(any()))
                .thenAnswer(call -> call.getArgument(0) instanceof NumericResourceId numeric ? numeric.value() : 0);
    }

    @Test
    void pass_omitted_identity_parts_through_to_the_resolver() {
        conventionTools.listConventionVersions("finos", "c4-mapping", "1", null, null, null);

        verify(resourceIdResolver).forStorage("1", null, null);
    }

    private static String text(ToolResponse response) {
        return ((TextContent) response.firstContent()).text();
    }

    @Test
    void list_conventions() throws Exception {
        when(conventionService.getConventionsForNamespace("finos", C4))
                .thenReturn(List.of(new NamespaceResourceSummary("Acme", "Acme mapping", 3, 1)));

        ToolResponse result = conventionTools.listConventions("finos", "c4-mapping", null);

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("Acme"));
        assertThat(text(result), containsString("ID: 3"));
    }

    @Test
    void reject_an_unknown_type_an_invalid_namespace_or_a_disabled_server_without_reading() {
        assertThat(text(conventionTools.listConventions("finos", "theme", null)), containsString("Convention types: c4-mapping"));
        assertThat(conventionTools.getNamespaceDefaultConvention("bad ns", "c4-mapping").isError(), is(true));
        conventionTools.mcpEnabled = false;
        assertThat(text(conventionTools.getConvention("finos", "c4-mapping", 1, "1.0.0")), containsString("disabled"));
        verifyNoInteractions(conventionService);
    }

    @Test
    void list_versions_and_get_a_version() throws Exception {
        when(conventionService.getConventionVersions("finos", C4, new NumericResourceId(3))).thenReturn(List.of("1.0.0", "1.1.0"));
        when(conventionService.getConventionForVersion("finos", C4, new NumericResourceId(3), "1.1.0")).thenReturn("{\"unique-id\":\"acme\"}");

        assertThat(text(conventionTools.listConventionVersions("finos", "c4-mapping", 3)), containsString("1.1.0"));
        assertThat(text(conventionTools.getConvention("finos", "c4-mapping", 3, "1.1.0")), is("{\"unique-id\":\"acme\"}"));
    }

    @Test
    void get_a_version_by_commit_sha() throws Exception {
        when(conventionService.getConventionForVersion("finos", C4, new NumericResourceId(3), "1e38a517")).thenReturn("{\"unique-id\":\"acme\"}");

        assertThat(text(conventionTools.getConvention("finos", "c4-mapping", 3, "1e38a517")), is("{\"unique-id\":\"acme\"}"));
    }

    @Test
    void report_missing_namespaces_conventions_and_versions() throws Exception {
        when(conventionService.getConventionsForNamespace("missing", C4)).thenThrow(new NamespaceNotFoundException());
        when(conventionService.getConventionVersions("missing", C4, new NumericResourceId(3))).thenThrow(new NamespaceNotFoundException());
        when(conventionService.getConventionVersions("finos", C4, new NumericResourceId(9))).thenThrow(new ConventionNotFoundException());
        when(conventionService.getConventionForVersion("missing", C4, new NumericResourceId(3), "1.0.0")).thenThrow(new NamespaceNotFoundException());
        when(conventionService.getConventionForVersion("finos", C4, new NumericResourceId(9), "1.0.0")).thenThrow(new ConventionNotFoundException());
        when(conventionService.getConventionForVersion("finos", C4, new NumericResourceId(3), "2.0.0")).thenThrow(new ConventionVersionNotFoundException());
        when(conventionService.resolveDefault("missing", C4)).thenThrow(new NamespaceNotFoundException());

        assertThat(conventionTools.listConventions("missing", "c4-mapping", null).isError(), is(true));
        assertThat(conventionTools.listConventionVersions("missing", "c4-mapping", 3).isError(), is(true));
        assertThat(conventionTools.listConventionVersions("finos", "c4-mapping", 9).isError(), is(true));
        assertThat(conventionTools.getConvention("missing", "c4-mapping", 3, "1.0.0").isError(), is(true));
        assertThat(conventionTools.getConvention("finos", "c4-mapping", 9, "1.0.0").isError(), is(true));
        assertThat(conventionTools.getConvention("finos", "c4-mapping", 3, "2.0.0").isError(), is(true));
        assertThat(conventionTools.getNamespaceDefaultConvention("missing", "c4-mapping").isError(), is(true));
    }

    @Test
    void say_where_an_inherited_default_comes_from_and_include_its_json() throws Exception {
        when(conventionService.resolveDefault("org.ab", C4)).thenReturn(Optional.of(new ResolvedConventionDefault(
                "c4-mapping", "org", 3, "1.1.0", true, Json.createObjectBuilder().add("unique-id", "acme").build())));

        String result = text(conventionTools.getNamespaceDefaultConvention("org.ab", "c4-mapping"));

        assertThat(result, containsString("convention 3 version 1.1.0, inherited from namespace 'org'"));
        assertThat(result, containsString("\"unique-id\":\"acme\""));
    }

    @Test
    void say_when_the_default_is_set_on_the_namespace_or_when_none_applies() throws Exception {
        when(conventionService.resolveDefault("org", C4)).thenReturn(Optional.of(new ResolvedConventionDefault(
                "c4-mapping", "org", 3, "1.1.0", false, Json.createObjectBuilder().build())));
        when(conventionService.resolveDefault("other", C4)).thenReturn(Optional.empty());

        assertThat(text(conventionTools.getNamespaceDefaultConvention("org", "c4-mapping")), containsString("set on this namespace"));
        assertThat(text(conventionTools.getNamespaceDefaultConvention("other", "c4-mapping")), containsString("No c4-mapping default"));
    }

    @Test
    void return_an_error_for_an_unresolvable_id_on_every_read() {
        assertThat(conventionTools.listConventionVersions("workshop", "c4-mapping", "abc", null, null, null).isError(), is(true));
        assertThat(conventionTools.getConvention("workshop", "c4-mapping", "abc", null, null, "1.0.0").isError(), is(true));
    }

    @Test
    void leave_out_archived_conventions_unless_asked() throws Exception {
        when(conventionService.getConventionsForNamespace("workshop", C4)).thenReturn(java.util.List.of(new org.finos.calm.domain.namespaces.NamespaceResourceSummary("Kept", "d", 1, 0), new org.finos.calm.domain.namespaces.NamespaceResourceSummary("Gone", "d", 2, 0)));
        when(resourceMetadata.archivedDocumentIds(org.finos.calm.store.util.StampedFamily.CONVENTION, "c4-mapping", "workshop"))
                .thenReturn(java.util.Set.of("2"));

        String hidden = text(conventionTools.listConventions("workshop", "c4-mapping", null));
        String shown = text(conventionTools.listConventions("workshop", "c4-mapping", true));

        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.containsString("Kept"));
        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("Gone")));
        org.hamcrest.MatcherAssert.assertThat(shown, org.hamcrest.Matchers.containsString("Gone"));
    }

    @Test
    void leave_out_hidden_conventions_versions_unless_asked() throws Exception {
        when(conventionService.getConventionVersions(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.eq(C4), org.mockito.ArgumentMatchers.any(org.finos.calm.domain.ResourceId.class))).thenReturn(java.util.List.of("1.0.0", "2.0.0"));
        when(resourceMetadata.hiddenVersions(org.mockito.ArgumentMatchers.eq(org.finos.calm.store.util.StampedFamily.CONVENTION), org.mockito.ArgumentMatchers.eq("c4-mapping"),
                org.mockito.ArgumentMatchers.eq("workshop"), org.mockito.ArgumentMatchers.any(org.finos.calm.domain.ResourceId.class)))
                .thenReturn(java.util.Set.of("2.0.0"));

        String hidden = text(conventionTools.listConventionVersions("workshop", "c4-mapping", "1", null, null, null));
        String shown = text(conventionTools.listConventionVersions("workshop", "c4-mapping", "1", null, null, true));

        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.containsString("1.0.0"));
        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("2.0.0")));
        org.hamcrest.MatcherAssert.assertThat(shown, org.hamcrest.Matchers.containsString("2.0.0"));
    }
}
