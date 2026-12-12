package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.TextContent;
import io.quarkiverse.mcp.server.ToolResponse;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.ResourceIds;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.domain.Standard;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.exception.StandardNotFoundException;
import org.finos.calm.domain.exception.StandardVersionExistsException;
import org.finos.calm.domain.exception.StandardVersionNotFoundException;
import org.finos.calm.domain.standards.CreateStandardRequest;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.store.StandardStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import org.mockito.ArgumentCaptor;

@ExtendWith(MockitoExtension.class)
class TestStandardToolsShould {

    @Mock
    WriteStampStore writeStamps;

    @Mock
    ResourceMetadataStore resourceMetadata;

    @Mock
    StandardStore standardStore;

    @Mock
    ResourceIdResolver resourceIdResolver;

    @InjectMocks
    StandardTools standardTools;

    @BeforeEach
    void setup() {
        standardTools.mcpEnabled = true;
        lenient().when(resourceIdResolver.forStorage(anyString(), any(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
        lenient().when(resourceIdResolver.numericForWrite(any()))
                .thenAnswer(call -> call.getArgument(0) instanceof NumericResourceId numeric ? numeric.value() : 0);
    }

    @Test
    void pass_omitted_identity_parts_through_to_the_resolver() {
        standardTools.listStandardVersions("finos", "1", null, null, null);

        verify(resourceIdResolver).forStorage("1", null, null);
    }

    private static String text(ToolResponse r) {
        return ((TextContent) r.firstContent()).text();
    }

    // --- listStandards ---

    @Test
    void return_standards_when_namespace_has_entries() throws NamespaceNotFoundException {
        when(standardStore.getStandardsForNamespace("finos"))
                .thenReturn(List.of(
                        new NamespaceResourceSummary("Security Controls", "Defines security requirements", 1, 0)
                ));

        ToolResponse result = standardTools.listStandards("finos", null);

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("finos"));
        assertThat(text(result), containsString("Security Controls"));
        assertThat(text(result), containsString("ID: 1"));
    }

    @Test
    void return_no_standards_message_for_empty_namespace() throws NamespaceNotFoundException {
        when(standardStore.getStandardsForNamespace("empty"))
                .thenReturn(List.of());

        ToolResponse result = standardTools.listStandards("empty", null);

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("No standards found"));
    }

    @Test
    void return_error_for_nonexistent_namespace_list_standards() throws NamespaceNotFoundException {
        when(standardStore.getStandardsForNamespace("missing"))
                .thenThrow(new NamespaceNotFoundException());

        ToolResponse result = standardTools.listStandards("missing", null);

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("not found"));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "bad namespace", "bad/ns"})
    void reject_invalid_namespace_for_list_standards(String namespace) {
        ToolResponse result = standardTools.listStandards(namespace, null);

        assertThat(result.isError(), is(true));
        verifyNoInteractions(standardStore);
    }

    @Test
    void return_error_when_mcp_disabled_for_list_standards() {
        standardTools.mcpEnabled = false;

        ToolResponse result = standardTools.listStandards("finos", null);

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("disabled"));
        verifyNoInteractions(standardStore);
    }

    // --- listStandardVersions ---

    @Test
    void return_versions_for_valid_standard() throws Exception {
        when(standardStore.getStandardVersions("finos", new NumericResourceId(1)))
                .thenReturn(List.of("1.0.0", "1.1.0"));

        ToolResponse result = standardTools.listStandardVersions("finos", 1);

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("1.0.0"));
        assertThat(text(result), containsString("1.1.0"));
    }

    @Test
    void return_empty_versions_message_for_standard() throws Exception {
        when(standardStore.getStandardVersions("finos", new NumericResourceId(1)))
                .thenReturn(List.of());

        ToolResponse result = standardTools.listStandardVersions("finos", 1);

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("No versions found"));
    }

    @Test
    void return_error_when_standard_not_found_for_versions() throws Exception {
        when(standardStore.getStandardVersions("finos", new NumericResourceId(99)))
                .thenThrow(new StandardNotFoundException());

        ToolResponse result = standardTools.listStandardVersions("finos", 99);

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("not found"));
    }

    @Test
    void return_error_when_namespace_not_found_for_standard_versions() throws Exception {
        when(standardStore.getStandardVersions("missing", new NumericResourceId(1)))
                .thenThrow(new NamespaceNotFoundException());

        ToolResponse result = standardTools.listStandardVersions("missing", 1);

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("Namespace"));
    }

    @Test
    void reject_invalid_namespace_for_list_standard_versions() {
        ToolResponse result = standardTools.listStandardVersions("bad ns", 1);

        assertThat(result.isError(), is(true));
        verifyNoInteractions(standardStore);
    }

    @Test
    void reject_non_positive_standard_id_for_list_versions() {
        ToolResponse result = standardTools.listStandardVersions("finos", 0);

        assertThat(result.isError(), is(true));
        verifyNoInteractions(standardStore);
    }

    @Test
    void return_error_when_mcp_disabled_for_list_standard_versions() {
        standardTools.mcpEnabled = false;

        ToolResponse result = standardTools.listStandardVersions("finos", 1);

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("disabled"));
        verifyNoInteractions(standardStore);
    }

    // --- getStandard ---

    @Test
    void return_standard_json_for_valid_version() throws Exception {
        when(standardStore.getStandardForVersion("finos", new NumericResourceId(1), "1.0.0"))
                .thenReturn("{\"$schema\":\"https://calm.finos.org/schema\"}");

        ToolResponse result = standardTools.getStandard("finos", 1, "1.0.0");

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("$schema"));
    }

    @Test
    void return_standard_json_for_commit_sha_version() throws Exception {
        when(standardStore.getStandardForVersion("finos", new NumericResourceId(1), "1e38a517")).thenReturn("{\"$schema\":\"x\"}");

        ToolResponse result = standardTools.getStandard("finos", 1, "1e38a517");

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("$schema"));
    }

    @Test
    void return_error_when_standard_version_not_found() throws Exception {
        when(standardStore.getStandardForVersion("finos", new NumericResourceId(1), "9.9.9"))
                .thenThrow(new StandardVersionNotFoundException());

        ToolResponse result = standardTools.getStandard("finos", 1, "9.9.9");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("Version"));
    }

    @Test
    void return_error_when_standard_not_found_for_get() throws Exception {
        when(standardStore.getStandardForVersion("finos", new NumericResourceId(99), "1.0.0"))
                .thenThrow(new StandardNotFoundException());

        ToolResponse result = standardTools.getStandard("finos", 99, "1.0.0");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("not found"));
    }

    @Test
    void return_error_when_namespace_not_found_for_get_standard() throws Exception {
        when(standardStore.getStandardForVersion("missing", new NumericResourceId(1), "1.0.0"))
                .thenThrow(new NamespaceNotFoundException());

        ToolResponse result = standardTools.getStandard("missing", 1, "1.0.0");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("Namespace"));
    }

    @Test
    void reject_invalid_version_for_get_standard() {
        ToolResponse result = standardTools.getStandard("finos", 1, "not-a-version");

        assertThat(result.isError(), is(true));
        verifyNoInteractions(standardStore);
    }

    @Test
    void return_error_when_mcp_disabled_for_get_standard() {
        standardTools.mcpEnabled = false;

        ToolResponse result = standardTools.getStandard("finos", 1, "1.0.0");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("disabled"));
        verifyNoInteractions(standardStore);
    }

    // --- createStandard ---

    @Test
    void create_standard_successfully() throws Exception {
        Standard created = new Standard(new CreateStandardRequest("My Standard", "A description", "{}"));
        created.setId(42);
        created.setVersion("1.0.0");
        when(standardStore.createStandardForNamespace(any(CreateStandardRequest.class), eq("finos"), anyString()))
                .thenReturn(created);

        ToolResponse result = standardTools.createStandard("finos", "My Standard", "A description", "{}");

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("42"));
        assertThat(text(result), containsString("1.0.0"));
    }

    @Test
    void return_error_when_namespace_not_found_for_create_standard() throws Exception {
        when(standardStore.createStandardForNamespace(any(), anyString(), anyString()))
                .thenThrow(new NamespaceNotFoundException());

        ToolResponse result = standardTools.createStandard("missing", "My Standard", "A description", "{}");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("not found"));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    void reject_blank_standard_json_for_create(String json) {
        ToolResponse result = standardTools.createStandard("finos", "My Standard", "A description", json);

        assertThat(result.isError(), is(true));
        verifyNoInteractions(standardStore);
    }

    @Test
    void reject_invalid_json_for_create_standard() {
        ToolResponse result = standardTools.createStandard("finos", "My Standard", "A description", "not-json");

        assertThat(result.isError(), is(true));
        verifyNoInteractions(standardStore);
    }

    @Test
    void return_error_when_mcp_disabled_for_create_standard() {
        standardTools.mcpEnabled = false;

        ToolResponse result = standardTools.createStandard("finos", "My Standard", "A description", "{}");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("disabled"));
        verifyNoInteractions(standardStore);
    }

    // --- createStandardVersion ---

    @Test
    void create_standard_version_successfully() throws Exception {
        Standard created = new Standard(new CreateStandardRequest(null, null, "{}"));
        created.setId(1);
        created.setVersion("1.1.0");
        when(standardStore.getStandardsForNamespace("finos"))
                .thenReturn(List.of(new NamespaceResourceSummary("My Standard", "A description", 1, 0)));
        when(standardStore.createStandardForVersion(any(CreateStandardRequest.class), eq("finos"), eq(1), eq("1.1.0")))
                .thenReturn(created);

        ToolResponse result = standardTools.createStandardVersion("finos", 1, "1.1.0", "{}");

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("1.1.0"));
    }

    @Test
    void return_error_when_version_already_exists() throws Exception {
        when(standardStore.getStandardsForNamespace("finos"))
                .thenReturn(List.of(new NamespaceResourceSummary("My Standard", "A description", 1, 0)));
        when(standardStore.createStandardForVersion(any(), anyString(), anyInt(), anyString()))
                .thenThrow(new StandardVersionExistsException());

        ToolResponse result = standardTools.createStandardVersion("finos", 1, "1.0.0", "{}");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("already exists"));
    }

    @Test
    void return_error_when_standard_not_found_for_create_version() throws Exception {
        when(standardStore.getStandardsForNamespace("finos"))
                .thenReturn(List.of()); // ID 99 not in namespace

        ToolResponse result = standardTools.createStandardVersion("finos", 99, "1.1.0", "{}");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("not found"));
    }

    @Test
    void return_error_when_standard_not_in_summary_does_not_overwrite_metadata() throws Exception {
        // The summary lookup should fail fast; the store's createStandardForVersion must NOT be called
        when(standardStore.getStandardsForNamespace("finos"))
                .thenReturn(List.of(new NamespaceResourceSummary("Other Standard", "other desc", 2, 0)));

        ToolResponse result = standardTools.createStandardVersion("finos", 99, "1.1.0", "{}");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("not found"));
        verify(standardStore, never()).createStandardForVersion(any(), anyString(), anyInt(), anyString());
    }

    @Test
    void return_error_when_namespace_not_found_for_create_standard_version() throws Exception {
        when(standardStore.getStandardsForNamespace("missing"))
                .thenThrow(new NamespaceNotFoundException());

        ToolResponse result = standardTools.createStandardVersion("missing", 1, "1.1.0", "{}");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("not found"));
    }

    @Test
    void reject_invalid_version_format_for_create_standard_version() {
        ToolResponse result = standardTools.createStandardVersion("finos", 1, "not-semver", "{}");

        assertThat(result.isError(), is(true));
        verifyNoInteractions(standardStore);
    }

    @Test
    void reject_non_positive_id_for_create_standard_version() {
        ToolResponse result = standardTools.createStandardVersion("finos", 0, "1.1.0", "{}");

        assertThat(result.isError(), is(true));
        verifyNoInteractions(standardStore);
    }

    @Test
    void reject_blank_json_for_create_standard_version() {
        ToolResponse result = standardTools.createStandardVersion("finos", 1, "1.1.0", "");

        assertThat(result.isError(), is(true));
        verifyNoInteractions(standardStore);
    }

    @Test
    void return_error_when_mcp_disabled_for_create_standard_version() {
        standardTools.mcpEnabled = false;

        ToolResponse result = standardTools.createStandardVersion("finos", 1, "1.1.0", "{}");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("disabled"));
        verifyNoInteractions(standardStore);
    }

    @Test
    void reject_oversized_json_for_create_standard() {
        String hugeJson = "{\"x\":\"" + "a".repeat(100_001) + "\"}";
        ToolResponse result = standardTools.createStandard("finos", "name", "desc", hugeJson);

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("Standard JSON"));
        verifyNoInteractions(standardStore);
    }

    @Test
    void reject_oversized_json_for_create_standard_version() {
        String hugeJson = "{\"x\":\"" + "a".repeat(100_001) + "\"}";
        ToolResponse result = standardTools.createStandardVersion("finos", 1, "1.1.0", hugeJson);

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("Standard JSON"));
        verifyNoInteractions(standardStore);
    }

    @Test
    void create_standard_version_preserves_existing_name_and_description() throws Exception {
        when(standardStore.getStandardsForNamespace("finos"))
                .thenReturn(List.of(new NamespaceResourceSummary("Original Name", "Original Desc", 1, 0)));
        Standard created = new Standard(new CreateStandardRequest("Original Name", "Original Desc", "{}"));
        created.setId(1);
        created.setVersion("1.1.0");
        when(standardStore.createStandardForVersion(any(CreateStandardRequest.class), eq("finos"), eq(1), eq("1.1.0")))
                .thenReturn(created);

        standardTools.createStandardVersion("finos", 1, "1.1.0", "{}");

        ArgumentCaptor<CreateStandardRequest> captor = ArgumentCaptor.forClass(CreateStandardRequest.class);
        verify(standardStore).createStandardForVersion(captor.capture(), eq("finos"), eq(1), eq("1.1.0"));
        assertThat(captor.getValue().getName(), is("Original Name"));
        assertThat(captor.getValue().getDescription(), is("Original Desc"));
    }

    @Test
    void return_an_error_for_an_unresolvable_id_on_every_read() {
        assertThat(standardTools.listStandardVersions("workshop", "abc", null, null, null).isError(), is(true));
        assertThat(standardTools.getStandard("workshop", "abc", null, null, "1.0.0").isError(), is(true));
        assertThat(standardTools.createStandardVersion("workshop", "abc", null, null, "1.1.0", "{}").isError(), is(true));
    }

    @Test
    void leave_out_archived_standards_unless_asked() throws Exception {
        when(standardStore.getStandardsForNamespace("workshop")).thenReturn(java.util.List.of(new org.finos.calm.domain.namespaces.NamespaceResourceSummary("Kept", "d", 1, 0), new org.finos.calm.domain.namespaces.NamespaceResourceSummary("Gone", "d", 2, 0)));
        when(resourceMetadata.archivedDocumentIds(org.finos.calm.store.util.StampedFamily.STANDARD, null, "workshop"))
                .thenReturn(java.util.Set.of("2"));

        String hidden = text(standardTools.listStandards("workshop", null));
        String shown = text(standardTools.listStandards("workshop", true));

        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.containsString("Kept"));
        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("Gone")));
        org.hamcrest.MatcherAssert.assertThat(shown, org.hamcrest.Matchers.containsString("Gone"));
    }

    @Test
    void leave_out_hidden_standards_versions_unless_asked() throws Exception {
        when(standardStore.getStandardVersions(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any(org.finos.calm.domain.ResourceId.class))).thenReturn(java.util.List.of("1.0.0", "2.0.0"));
        when(resourceMetadata.hiddenVersions(org.mockito.ArgumentMatchers.eq(org.finos.calm.store.util.StampedFamily.STANDARD), org.mockito.ArgumentMatchers.isNull(),
                org.mockito.ArgumentMatchers.eq("workshop"), org.mockito.ArgumentMatchers.any(org.finos.calm.domain.ResourceId.class)))
                .thenReturn(java.util.Set.of("2.0.0"));

        String hidden = text(standardTools.listStandardVersions("workshop", "1", null, null, null));
        String shown = text(standardTools.listStandardVersions("workshop", "1", null, null, true));

        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.containsString("1.0.0"));
        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("2.0.0")));
        org.hamcrest.MatcherAssert.assertThat(shown, org.hamcrest.Matchers.containsString("2.0.0"));
    }
}
