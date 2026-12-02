package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.TextContent;
import io.quarkiverse.mcp.server.ToolResponse;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.ResourceIds;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.domain.controls.ControlDetail;
import org.finos.calm.domain.controls.CreateControlConfiguration;
import org.finos.calm.domain.controls.CreateControlRequirement;
import org.finos.calm.domain.exception.ControlNotFoundException;
import org.finos.calm.domain.exception.ControlRequirementVersionNotFoundException;
import org.finos.calm.domain.exception.DomainNotFoundException;
import org.finos.calm.store.ControlStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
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
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TestControlToolsShould {

    @Mock
    WriteStampStore writeStamps;

    @Mock
    ResourceMetadataStore resourceMetadata;

    @Mock
    ControlStore controlStore;

    @Mock
    ResourceIdResolver resourceIdResolver;

    @InjectMocks
    ControlTools controlTools;

    @BeforeEach
    void setup() {
        controlTools.mcpEnabled = true;
        lenient().when(resourceIdResolver.forStorage(anyString(), any(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
        lenient().when(resourceIdResolver.numericForWrite(any()))
                .thenAnswer(call -> call.getArgument(0) instanceof NumericResourceId numeric ? numeric.value() : 0);
    }

    @Test
    void pass_omitted_identity_parts_through_to_the_resolver() {
        controlTools.listControlVersions("security", "1", null, null, null);

        verify(resourceIdResolver).forStorage("1", null, null);
    }

    private static String text(ToolResponse r) {
        return ((TextContent) r.firstContent()).text();
    }

    // --- listControls ---

    @Test
    void return_controls_for_domain() throws DomainNotFoundException {
        when(controlStore.getControlsForDomain("security"))
                .thenReturn(List.of(
                        new ControlDetail(1, "BOLA", "Broken Object Level Authorization"),
                        new ControlDetail(2, "Broken Auth", "Broken Authentication")
                ));

        ToolResponse result = controlTools.listControls("security", null);

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("BOLA"));
        assertThat(text(result), containsString("Broken Auth"));
        assertThat(text(result), containsString("security"));
    }

    @Test
    void return_empty_message_when_no_controls() throws DomainNotFoundException {
        when(controlStore.getControlsForDomain("empty-domain"))
                .thenReturn(List.of());

        ToolResponse result = controlTools.listControls("empty-domain", null);

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("No controls found"));
    }

    @Test
    void return_error_for_missing_domain() throws DomainNotFoundException {
        when(controlStore.getControlsForDomain("missing"))
                .thenThrow(new DomainNotFoundException("missing"));

        ToolResponse result = controlTools.listControls("missing", null);

        assertThat(result.isError(), is(true));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "bad domain", "bad.domain"})
    void reject_invalid_domain_for_list_controls(String domain) {
        ToolResponse result = controlTools.listControls(domain, null);

        assertThat(result.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    // --- getControl ---

    @Test
    void return_control_json() throws Exception {
        when(controlStore.getRequirementForVersion("security", new NumericResourceId(1), "1.0.0"))
                .thenReturn("{\"name\":\"BOLA\",\"description\":\"...\"}");

        ToolResponse result = controlTools.getControl("security", 1, "1.0.0");

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("BOLA"));
    }

    @Test
    void return_control_json_for_commit_sha_version() throws Exception {
        when(controlStore.getRequirementForVersion("security", new NumericResourceId(1), "1e38a517"))
                .thenReturn("{\"name\":\"BOLA\"}");

        ToolResponse result = controlTools.getControl("security", 1, "1e38a517");

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("BOLA"));
    }

    @Test
    void return_error_for_missing_control_version() throws Exception {
        when(controlStore.getRequirementForVersion("security", new NumericResourceId(1), "9.9.9"))
                .thenThrow(new ControlRequirementVersionNotFoundException());

        ToolResponse result = controlTools.getControl("security", 1, "9.9.9");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("Version"));
    }

    @Test
    void return_error_for_missing_domain_on_get() throws Exception {
        when(controlStore.getRequirementForVersion("missing", new NumericResourceId(1), "1.0.0"))
                .thenThrow(new DomainNotFoundException("missing"));

        ToolResponse result = controlTools.getControl("missing", 1, "1.0.0");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("Domain"));
    }

    @Test
    void return_error_for_missing_control_on_get() throws Exception {
        when(controlStore.getRequirementForVersion("security", new NumericResourceId(99), "1.0.0"))
                .thenThrow(new ControlNotFoundException());

        ToolResponse result = controlTools.getControl("security", 99, "1.0.0");

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("Control"));
    }

    @Test
    void reject_invalid_domain_for_get_control() {
        ToolResponse result = controlTools.getControl("bad domain", 1, "1.0.0");

        assertThat(result.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @Test
    void reject_invalid_version_for_get_control() {
        ToolResponse result = controlTools.getControl("security", 1, "not-a-version");

        assertThat(result.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @Test
    void reject_non_positive_control_id_for_get_control() {
        ToolResponse result = controlTools.getControl("security", 0, "1.0.0");

        assertThat(result.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    // --- listControlVersions ---

    @Test
    void return_control_versions() throws Exception {
        when(controlStore.getRequirementVersions("security", new NumericResourceId(1)))
                .thenReturn(List.of("1.0.0", "2.0.0"));

        ToolResponse result = controlTools.listControlVersions("security", 1);

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("1.0.0"));
        assertThat(text(result), containsString("2.0.0"));
    }

    @Test
    void return_empty_versions_message() throws Exception {
        when(controlStore.getRequirementVersions("security", new NumericResourceId(1)))
                .thenReturn(List.of());

        ToolResponse result = controlTools.listControlVersions("security", 1);

        assertThat(result.isError(), is(false));
        assertThat(text(result), containsString("No versions found"));
    }

    @Test
    void return_error_when_control_not_found_for_versions() throws Exception {
        when(controlStore.getRequirementVersions("security", new NumericResourceId(99)))
                .thenThrow(new ControlNotFoundException());

        ToolResponse result = controlTools.listControlVersions("security", 99);

        assertThat(result.isError(), is(true));
    }

    @Test
    void return_error_when_domain_not_found_for_versions() throws Exception {
        when(controlStore.getRequirementVersions("missing", new NumericResourceId(1)))
                .thenThrow(new DomainNotFoundException("missing"));

        ToolResponse result = controlTools.listControlVersions("missing", 1);

        assertThat(result.isError(), is(true));
        assertThat(text(result), containsString("Domain"));
    }

    @Test
    void reject_invalid_domain_for_list_versions() {
        ToolResponse result = controlTools.listControlVersions("bad domain", 1);

        assertThat(result.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @Test
    void reject_non_positive_control_id_for_list_versions() {
        ToolResponse result = controlTools.listControlVersions("security", -1);

        assertThat(result.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    // --- MCP disabled ---

    @Test
    void return_disabled_message_when_mcp_is_disabled() {
        controlTools.mcpEnabled = false;

        assertThat(text(controlTools.listControls("security", null)), containsString("disabled"));
        assertThat(text(controlTools.getControl("security", 1, "1.0.0")), containsString("disabled"));
        assertThat(text(controlTools.listControlVersions("security", 1)), containsString("disabled"));
        assertThat(text(controlTools.createControlRequirement("security", "n", "d", "{}")), containsString("disabled"));
        assertThat(text(controlTools.createControlConfiguration("security", 1, "{}")), containsString("disabled"));
        verifyNoInteractions(controlStore);
    }

    // --- createControlRequirement ---

    @Test
    void create_control_requirement_successfully() throws Exception {
        ControlDetail created = new ControlDetail(42, "BOLA", "desc");
        when(controlStore.createControlRequirement(any(CreateControlRequirement.class), eq("security")))
                .thenReturn(created);

        ToolResponse response = controlTools.createControlRequirement("security", "BOLA", "desc", "{\"x\":1}");

        assertThat(response.isError(), is(false));
        assertThat(text(response), containsString("42"));
        assertThat(text(response), containsString("created successfully"));
    }

    @Test
    void return_error_when_domain_missing_on_create_requirement() throws Exception {
        when(controlStore.createControlRequirement(any(CreateControlRequirement.class), eq("missing")))
                .thenThrow(new DomainNotFoundException("missing"));

        ToolResponse response = controlTools.createControlRequirement("missing", "n", "d", "{\"x\":1}");

        assertThat(response.isError(), is(true));
        assertThat(text(response), containsString("Domain"));
    }

    @Test
    void reject_invalid_domain_for_create_requirement() {
        ToolResponse response = controlTools.createControlRequirement("bad domain", "n", "d", "{\"x\":1}");

        assertThat(response.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    void reject_blank_name_for_create_requirement(String name) {
        ToolResponse response = controlTools.createControlRequirement("security", name, "d", "{\"x\":1}");

        assertThat(response.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    void reject_blank_description_for_create_requirement(String description) {
        ToolResponse response = controlTools.createControlRequirement("security", "n", description, "{\"x\":1}");

        assertThat(response.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    void reject_blank_requirement_json(String json) {
        ToolResponse response = controlTools.createControlRequirement("security", "n", "d", json);

        assertThat(response.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @Test
    void reject_invalid_json_for_create_requirement() {
        ToolResponse response = controlTools.createControlRequirement("security", "n", "d", "not-json");

        assertThat(response.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    // --- createControlConfiguration ---

    @Test
    void create_control_configuration_successfully() throws Exception {
        when(controlStore.createControlConfiguration(any(CreateControlConfiguration.class), eq("security"), eq(1)))
                .thenReturn(7);

        ToolResponse response = controlTools.createControlConfiguration("security", 1, "{\"x\":1}");

        assertThat(response.isError(), is(false));
        assertThat(text(response), containsString("7"));
        assertThat(text(response), containsString("created successfully"));
    }

    @Test
    void return_error_when_domain_missing_on_create_configuration() throws Exception {
        when(controlStore.createControlConfiguration(any(CreateControlConfiguration.class), eq("missing"), eq(1)))
                .thenThrow(new DomainNotFoundException("missing"));

        ToolResponse response = controlTools.createControlConfiguration("missing", 1, "{\"x\":1}");

        assertThat(response.isError(), is(true));
        assertThat(text(response), containsString("Domain"));
    }

    @Test
    void return_error_when_control_missing_on_create_configuration() throws Exception {
        when(controlStore.createControlConfiguration(any(CreateControlConfiguration.class), eq("security"), eq(99)))
                .thenThrow(new ControlNotFoundException());

        ToolResponse response = controlTools.createControlConfiguration("security", 99, "{\"x\":1}");

        assertThat(response.isError(), is(true));
        assertThat(text(response), containsString("Control"));
    }

    @Test
    void reject_invalid_domain_for_create_configuration() {
        ToolResponse response = controlTools.createControlConfiguration("bad domain", 1, "{\"x\":1}");

        assertThat(response.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @Test
    void reject_non_positive_control_id_for_create_configuration() {
        ToolResponse response = controlTools.createControlConfiguration("security", 0, "{\"x\":1}");

        assertThat(response.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    void reject_blank_configuration_json(String json) {
        ToolResponse response = controlTools.createControlConfiguration("security", 1, json);

        assertThat(response.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    @Test
    void reject_invalid_json_for_create_configuration() {
        ToolResponse response = controlTools.createControlConfiguration("security", 1, "not-json");

        assertThat(response.isError(), is(true));
        verifyNoInteractions(controlStore);
    }

    // --- max-length validation ---

    @Test
    void reject_oversized_name_for_create_requirement() {
        String name = "x".repeat(McpValidationHelper.MAX_NAME_LENGTH + 1);

        ToolResponse response = controlTools.createControlRequirement("security", name, "d", "{\"x\":1}");

        assertThat(response.isError(), is(true));
        assertThat(text(response), containsString("Name"));
        assertThat(text(response), containsString(String.valueOf(McpValidationHelper.MAX_NAME_LENGTH)));
        verifyNoInteractions(controlStore);
    }

    @Test
    void reject_oversized_description_for_create_requirement() {
        String description = "x".repeat(1025);

        ToolResponse response = controlTools.createControlRequirement("security", "n", description, "{\"x\":1}");

        assertThat(response.isError(), is(true));
        assertThat(text(response), containsString("Description"));
        verifyNoInteractions(controlStore);
    }

    @Test
    void reject_oversized_requirement_json() {
        String json = "{\"x\":\"" + "y".repeat(McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH) + "\"}";

        ToolResponse response = controlTools.createControlRequirement("security", "n", "d", json);

        assertThat(response.isError(), is(true));
        assertThat(text(response), containsString("Requirement JSON"));
        verifyNoInteractions(controlStore);
    }

    @Test
    void reject_oversized_configuration_json() {
        String json = "{\"x\":\"" + "y".repeat(McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH) + "\"}";

        ToolResponse response = controlTools.createControlConfiguration("security", 1, json);

        assertThat(response.isError(), is(true));
        assertThat(text(response), containsString("Configuration JSON"));
        verifyNoInteractions(controlStore);
    }

    @Test
    void return_an_error_for_an_unresolvable_id_on_every_read() {
        assertThat(controlTools.listControlVersions("security", "abc", null, null, null).isError(), is(true));
        assertThat(controlTools.getControl("security", "abc", null, null, "1.0.0").isError(), is(true));
        assertThat(controlTools.createControlConfiguration("security", "abc", null, null, "{}").isError(), is(true));
    }

    @Test
    void leave_out_archived_controls_unless_asked() throws Exception {
        when(controlStore.getControlsForDomain("security")).thenReturn(java.util.List.of(new org.finos.calm.domain.controls.ControlDetail(1, "Kept", "d"), new org.finos.calm.domain.controls.ControlDetail(2, "Gone", "d")));
        when(resourceMetadata.archivedDocumentIds(org.finos.calm.store.util.StampedFamily.CONTROL_REQUIREMENT, null, "security"))
                .thenReturn(java.util.Set.of("2"));

        String hidden = text(controlTools.listControls("security", null));
        String shown = text(controlTools.listControls("security", true));

        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.containsString("Kept"));
        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("Gone")));
        org.hamcrest.MatcherAssert.assertThat(shown, org.hamcrest.Matchers.containsString("Gone"));
    }

    @Test
    void leave_out_hidden_controls_versions_unless_asked() throws Exception {
        when(controlStore.getRequirementVersions(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any(org.finos.calm.domain.ResourceId.class))).thenReturn(java.util.List.of("1.0.0", "2.0.0"));
        when(resourceMetadata.hiddenVersions(org.mockito.ArgumentMatchers.eq(org.finos.calm.store.util.StampedFamily.CONTROL_REQUIREMENT), org.mockito.ArgumentMatchers.isNull(),
                org.mockito.ArgumentMatchers.eq("security"), org.mockito.ArgumentMatchers.any(org.finos.calm.domain.ResourceId.class)))
                .thenReturn(java.util.Set.of("2.0.0"));

        String hidden = text(controlTools.listControlVersions("security", "1", null, null, null));
        String shown = text(controlTools.listControlVersions("security", "1", null, null, true));

        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.containsString("1.0.0"));
        org.hamcrest.MatcherAssert.assertThat(hidden, org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("2.0.0")));
        org.hamcrest.MatcherAssert.assertThat(shown, org.hamcrest.Matchers.containsString("2.0.0"));
    }
}
