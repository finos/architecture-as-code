package org.finos.calm.resources;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.response.Response;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.domain.adr.AdrMeta;
import org.finos.calm.domain.conventions.ConventionType;
import org.finos.calm.domain.adr.NamespaceAdrSummary;
import org.finos.calm.domain.controls.ControlConfigDetail;
import org.finos.calm.domain.controls.ControlDetail;
import org.finos.calm.domain.interfaces.NamespaceInterfaceSummary;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.domain.timeline.NamespaceTimelineSummary;
import org.finos.calm.domain.exception.AdrRevisionNotFoundException;
import org.finos.calm.domain.exception.ArchitectureVersionNotFoundException;
import org.finos.calm.domain.exception.ControlConfigurationVersionNotFoundException;
import org.finos.calm.domain.exception.ControlRequirementVersionNotFoundException;
import org.finos.calm.domain.exception.ConventionVersionNotFoundException;
import org.finos.calm.domain.exception.DocumentVersionNotFoundException;
import org.finos.calm.domain.exception.FlowVersionNotFoundException;
import org.finos.calm.domain.exception.InterfaceVersionNotFoundException;
import org.finos.calm.domain.exception.MetadataConflictException;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.domain.metadata.MetadataState;
import org.finos.calm.domain.exception.PatternVersionNotFoundException;
import org.finos.calm.domain.exception.StandardVersionNotFoundException;
import org.finos.calm.domain.exception.TimelineVersionNotFoundException;
import org.finos.calm.services.ConventionService;
import org.finos.calm.services.DocumentService;
import org.finos.calm.store.AdrStore;
import org.finos.calm.store.ArchitectureStore;
import org.finos.calm.store.ControlStore;
import org.finos.calm.store.FlowStore;
import org.finos.calm.store.InterfaceStore;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.PatternStore;
import org.finos.calm.store.StandardStore;
import org.finos.calm.store.TimelineStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.ControlConfigurationNamespace;
import org.finos.calm.store.util.StampedFamily;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Set;
import java.util.Map;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.anEmptyMap;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** {@code ?detail=true}, {@code Last-Modified} and {@code …/metadata} for each versioned family (#3912). */
@TestSecurity(authorizationEnabled = false)
@QuarkusTest
class TestWriteStampEndpointsShould {

    private static final WriteStamps STAMPS =
            new WriteStamps("2026-11-30T10:15:30.123Z", "alice", "2026-11-30T11:15:30.000Z", "bob");
    private static final String HTTP_DATE = "Mon, 30 Nov 2026 11:15:30 GMT";

    @InjectMock
    WriteStampStore writeStamps;
    @InjectMock
    ResourceMetadataStore resourceMetadata;
    // A list route reads it to add custom ids: without a mock each request waits for MongoDB.
    @InjectMock
    ResourceMappingStore mockResourceMappingStore;
    @InjectMock
    ArchitectureStore architectureStore;
    @InjectMock
    PatternStore patternStore;
    @InjectMock
    FlowStore flowStore;
    @InjectMock
    StandardStore standardStore;
    @InjectMock
    InterfaceStore interfaceStore;
    @InjectMock
    TimelineStore timelineStore;
    @InjectMock
    AdrStore adrStore;
    @InjectMock
    ControlStore controlStore;
    @InjectMock
    DocumentService documentService;
    @InjectMock
    ConventionService conventionService;

    enum Family {
        ARCHITECTURE("/api/calm/namespaces/finos/architectures/7", "versions", "1.0.0", StampedFamily.ARCHITECTURE, null, "finos"),
        PATTERN("/api/calm/namespaces/finos/patterns/7", "versions", "1.0.0", StampedFamily.PATTERN, null, "finos"),
        FLOW("/api/calm/namespaces/finos/flows/7", "versions", "1.0.0", StampedFamily.FLOW, null, "finos"),
        STANDARD("/api/calm/namespaces/finos/standards/7", "versions", "1.0.0", StampedFamily.STANDARD, null, "finos"),
        INTERFACE("/api/calm/namespaces/finos/interfaces/7", "versions", "1.0.0", StampedFamily.INTERFACE, null, "finos"),
        TIMELINE("/api/calm/namespaces/finos/timelines/7", "versions", "1.0.0", StampedFamily.TIMELINE, null, "finos"),
        DOCUMENT("/api/calm/namespaces/finos/documents/knowledge/7", "versions", "1.0.0", StampedFamily.DOCUMENT, "knowledge", "finos"),
        CONVENTION("/api/calm/namespaces/finos/conventions/c4-mapping/7", "versions", "1.0.0", StampedFamily.CONVENTION, "c4-mapping", "finos"),
        ADR("/api/calm/namespaces/finos/adrs/7", "revisions", "2", StampedFamily.ADR, null, "finos"),
        CONTROL_REQUIREMENT("/api/calm/domains/security/controls/3/requirement", "versions", "1.0.0", StampedFamily.CONTROL_REQUIREMENT, null, "security"),
        CONTROL_CONFIGURATION("/api/calm/domains/security/controls/3/configurations/7", "versions", "1.0.0",
                StampedFamily.CONTROL_CONFIGURATION, null, ControlConfigurationNamespace.of("security", 3));

        final String base;
        final String versions;
        final String version;
        final StampedFamily family;
        final String subtype;
        final String namespace;

        Family(String base, String versions, String version, StampedFamily family, String subtype, String namespace) {
            this.base = base;
            this.versions = versions;
            this.version = version;
            this.family = family;
            this.subtype = subtype;
            this.namespace = namespace;
        }

        String listPath() {
            return base + "/" + versions;
        }

        /** The path that lists the documents of the family. */
        String documentListPath() {
            return switch (this) {
                case CONTROL_REQUIREMENT -> "/api/calm/domains/security/controls";
                default -> base.substring(0, base.lastIndexOf('/'));
            };
        }

        String versionPath() {
            return listPath() + "/" + version;
        }
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void list_each_version_with_its_stamps_when_detail_is_set(Family family) throws Exception {
        stubFound(family);
        when(writeStamps.getVersionStamps(eq(family.family), eq(family.subtype), eq(family.namespace), any(ResourceId.class)))
                .thenReturn(Map.of(family.version, STAMPS));

        Response response = given().when().get(family.listPath() + "?detail=true").then().statusCode(200).extract().response();

        assertThat(response.jsonPath().getString("values[0].version"), is(family.version));
        assertThat(response.jsonPath().getString("values[0].createdBy"), is("alice"));
        assertThat(response.jsonPath().getString("values[0].updatedBy"), is("bob"));
        assertThat(response.jsonPath().getString("values[0].creationDateTime"), is(STAMPS.creationDateTime()));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void list_plain_versions_and_read_no_stamps_without_detail(Family family) throws Exception {
        stubFound(family);

        Response response = given().when().get(family.listPath()).then().statusCode(200).extract().response();

        assertThat(response.jsonPath().getString("values[0]"), is(family.version));
        verify(writeStamps, never()).getVersionStamps(any(), any(), any(), any(ResourceId.class));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void send_last_modified_with_a_version_that_has_an_update_time(Family family) throws Exception {
        stubFound(family);
        when(writeStamps.getCachedVersionStamps(eq(family.family), eq(family.subtype), eq(family.namespace),
                any(ResourceId.class), eq(family.version))).thenReturn(STAMPS);

        given().when().get(family.versionPath()).then().statusCode(200).header("Last-Modified", HTTP_DATE);
        verify(writeStamps, never()).getVersionStamps(any(), any(), any(), any(ResourceId.class), any());
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void send_no_last_modified_for_a_version_with_no_stamps(Family family) throws Exception {
        stubFound(family);
        when(writeStamps.getCachedVersionStamps(any(), any(), any(), any(ResourceId.class), any()))
                .thenReturn(WriteStamps.NONE);

        Response response = given().when().get(family.versionPath()).then().statusCode(200).extract().response();

        assertThat(response.getHeader("Last-Modified"), is(nullValue()));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void return_the_stamps_under_the_calm_key(Family family) throws Exception {
        stubFound(family);
        when(writeStamps.getVersionStamps(eq(family.family), eq(family.subtype), eq(family.namespace), any(ResourceId.class),
                eq(family.version))).thenReturn(STAMPS);

        Response response = given().when().get(family.versionPath() + "/metadata").then().statusCode(200).extract().response();

        Map<String, Object> calm = response.jsonPath().getMap("calm");
        assertThat(calm, equalTo(Map.of("creationDateTime", STAMPS.creationDateTime(), "createdBy", "alice",
                "updateDateTime", STAMPS.updateDateTime(), "updatedBy", "bob")));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void return_an_empty_calm_object_for_a_version_with_no_stamps(Family family) throws Exception {
        stubFound(family);
        when(writeStamps.getVersionStamps(any(), any(), any(), any(ResourceId.class), any())).thenReturn(WriteStamps.NONE);

        Response response = given().when().get(family.versionPath() + "/metadata").then().statusCode(200).extract().response();

        assertThat(response.jsonPath().getMap("$"), hasKey("calm"));
        assertThat(response.jsonPath().getMap("calm"), is(anEmptyMap()));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void answer_a_metadata_request_for_a_missing_version_as_the_version_request(Family family) throws Exception {
        stubMissing(family);

        Response version = given().when().get(family.versionPath()).then().extract().response();
        Response metadata = given().when().get(family.versionPath() + "/metadata").then().extract().response();

        assertThat(version.statusCode(), is(not(200)));
        assertThat(metadata.statusCode(), is(version.statusCode()));
        assertThat(metadata.asString(), is(version.asString()));
    }

    /** Two documents, 7 and 8, as the store of the family lists them. */
    private void stubList(Family family) throws Exception {
        stubFound(family);
        switch (family) {
            case ARCHITECTURE -> when(architectureStore.getArchitecturesForNamespace(anyString(), any()))
                    .thenReturn(List.of(new NamespaceResourceSummary("a", "d", 7, 1), new NamespaceResourceSummary("b", "d", 8, 1)));
            case PATTERN -> when(patternStore.getPatternsForNamespace(anyString(), any()))
                    .thenReturn(List.of(new NamespaceResourceSummary("a", "d", 7, 1), new NamespaceResourceSummary("b", "d", 8, 1)));
            case FLOW -> when(flowStore.getFlowsForNamespace(anyString()))
                    .thenReturn(List.of(new NamespaceResourceSummary("a", "d", 7, 1), new NamespaceResourceSummary("b", "d", 8, 1)));
            case STANDARD -> when(standardStore.getStandardsForNamespace(anyString()))
                    .thenReturn(List.of(new NamespaceResourceSummary("a", "d", 7, 1), new NamespaceResourceSummary("b", "d", 8, 1)));
            case INTERFACE -> when(interfaceStore.getInterfacesForNamespace(anyString()))
                    .thenReturn(List.of(new NamespaceInterfaceSummary("a", "d", 7), new NamespaceInterfaceSummary("b", "d", 8)));
            case TIMELINE -> when(timelineStore.getTimelinesForNamespace(anyString()))
                    .thenReturn(List.of(new NamespaceTimelineSummary("a", "d", 7), new NamespaceTimelineSummary("b", "d", 8)));
            case ADR -> when(adrStore.getAdrsForNamespace(anyString()))
                    .thenReturn(List.of(new NamespaceAdrSummary("a", "accepted", 7), new NamespaceAdrSummary("b", "accepted", 8)));
            case DOCUMENT -> when(documentService.getDocumentsForNamespace(anyString(), anyString()))
                    .thenReturn(List.of(7, 8));
            case CONVENTION -> when(conventionService.getConventionsForNamespace(anyString(), any()))
                    .thenReturn(List.of(new NamespaceResourceSummary("a", "d", 7, 1), new NamespaceResourceSummary("b", "d", 8, 1)));
            case CONTROL_REQUIREMENT -> when(controlStore.getControlsForDomain(anyString()))
                    .thenReturn(List.of(new ControlDetail(7, "a", "d"), new ControlDetail(8, "b", "d")));
            case CONTROL_CONFIGURATION -> when(controlStore.getConfigurationDetailsForControl(anyString(), any(ResourceId.class)))
                    .thenReturn(List.of(new ControlConfigDetail(7, "a"), new ControlConfigDetail(8, "b")));
            default -> throw new IllegalStateException(family.name());
        }
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void leave_out_the_archived_documents_of_a_list_unless_asked(Family family) throws Exception {
        stubList(family);
        when(resourceMetadata.archivedDocumentIds(eq(family.family), eq(family.subtype), eq(family.namespace)))
                .thenReturn(Set.of("7"));

        Response hidden = given().when().get(family.documentListPath()).then().statusCode(200).extract().response();
        Response shown = given().when().get(family.documentListPath() + "?includeArchived=true").then().statusCode(200)
                .extract().response();

        assertThat(hidden.jsonPath().getList("values").size(), is(1));
        assertThat(String.valueOf(shown.jsonPath().getList("values").size()), is("2"));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void look_up_the_archived_documents_once_when_they_are_asked_for_so_that_they_can_be_flagged(Family family) throws Exception {
        stubList(family);

        given().when().get(family.documentListPath() + "?includeArchived=true").then().statusCode(200);

        verify(resourceMetadata, times(1)).archivedDocumentIds(any(), any(), any());
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void leave_out_the_archived_versions_of_a_list_unless_asked(Family family) throws Exception {
        stubFound(family);
        when(resourceMetadata.hiddenVersions(eq(family.family), eq(family.subtype), eq(family.namespace),
                any(ResourceId.class))).thenReturn(Set.of(family.version));

        given().when().get(family.listPath()).then().statusCode(200).body("values", empty());
        // An ADR revision is a number, the version of every other type is text.
        given().when().get(family.listPath() + "?includeArchived=true").then().statusCode(200)
                .body("values", hasSize(1))
                .body("values[0].toString()", is(family.version));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void keep_the_metadata_of_a_document_reachable_when_all_its_versions_are_archived(Family family) throws Exception {
        stubFound(family);
        when(resourceMetadata.hiddenVersions(any(), any(), any(), any(ResourceId.class))).thenReturn(Set.of(family.version));
        when(resourceMetadata.patchDocumentMetadata(any(), any(), any(), any(ResourceId.class), any(MetadataPatch.class)))
                .thenReturn(true);

        given().when().get(metadataPath(family)).then().statusCode(200);
        patchWith("{\"status\":null}").when().patch(metadataPath(family)).then().statusCode(200);
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void look_up_the_hidden_versions_once_when_archived_items_are_asked_for_so_that_they_can_be_flagged(Family family) throws Exception {
        stubFound(family);

        given().when().get(family.listPath() + "?includeArchived=true").then().statusCode(200);

        verify(resourceMetadata, times(1)).hiddenVersions(any(), any(), any(), any());
    }

    private static String metadataPath(Family family) {
        return family.base + "/metadata";
    }

    private static String versionMetadataPath(Family family) {
        return family.versionPath() + "/metadata";
    }

    private static io.restassured.specification.RequestSpecification patchWith(String body) {
        return given().contentType(MERGE_PATCH).body(body);
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void return_the_status_user_data_and_archive_fields_with_the_version_metadata(Family family) throws Exception {
        stubFound(family);
        when(resourceMetadata.getVersionMetadata(eq(family.family), eq(family.subtype), eq(family.namespace),
                any(ResourceId.class), eq(family.version))).thenReturn(ARCHIVED);
        when(writeStamps.getVersionStamps(eq(family.family), eq(family.subtype), eq(family.namespace),
                any(ResourceId.class), eq(family.version))).thenReturn(STAMPS);

        Response response = given().when().get(versionMetadataPath(family)).then().statusCode(200).extract().response();

        assertThat(response.jsonPath().getString("status"), is("ARCHIVED"));
        assertThat(response.jsonPath().getString("user.owner"), is("team"));
        assertThat(response.jsonPath().getString("calm.archivedBy"), is("carol"));
        assertThat(response.jsonPath().getString("calm.archivedVia"), is("version"));
        assertThat(response.jsonPath().getString("calm.createdBy"), is("alice"));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void return_the_metadata_of_a_document(Family family) throws Exception {
        stubFound(family);

        Response response = given().when().get(metadataPath(family)).then().statusCode(200).extract().response();

        assertThat(response.jsonPath().getString("status"), is("ACTIVE"));
        assertThat(response.jsonPath().getMap("user"), is(anEmptyMap()));
        assertThat(response.jsonPath().getMap("calm"), is(anEmptyMap()));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void patch_the_metadata_of_a_version_and_return_the_result(Family family) throws Exception {
        stubFound(family);
        when(resourceMetadata.patchVersionMetadata(eq(family.family), eq(family.subtype), eq(family.namespace),
                any(ResourceId.class), eq(family.version), any(MetadataPatch.class))).thenReturn(true);
        when(resourceMetadata.getVersionMetadata(eq(family.family), eq(family.subtype), eq(family.namespace),
                any(ResourceId.class), eq(family.version))).thenReturn(ARCHIVED);

        Response response = patchWith("{\"status\":\"ARCHIVED\",\"user\":{\"owner\":\"team\"}}")
                .when().patch(versionMetadataPath(family)).then().statusCode(200).extract().response();

        assertThat(response.jsonPath().getString("status"), is("ARCHIVED"));
        ArgumentCaptor<MetadataPatch> patch = ArgumentCaptor.forClass(MetadataPatch.class);
        verify(resourceMetadata).patchVersionMetadata(eq(family.family), eq(family.subtype), eq(family.namespace),
                any(ResourceId.class), eq(family.version), patch.capture());
        assertThat(patch.getValue().status(), is(ArchiveStatus.ARCHIVED));
        assertThat(patch.getValue().user(), is(Map.of("owner", "team")));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void patch_the_metadata_of_a_document_and_return_the_result(Family family) throws Exception {
        stubFound(family);
        when(resourceMetadata.patchDocumentMetadata(eq(family.family), eq(family.subtype), eq(family.namespace),
                any(ResourceId.class), any(MetadataPatch.class))).thenReturn(true);

        Response response = patchWith("{\"status\":null}")
                .when().patch(metadataPath(family)).then().statusCode(200).extract().response();

        assertThat(response.jsonPath().getString("status"), is("ACTIVE"));
        ArgumentCaptor<MetadataPatch> patch = ArgumentCaptor.forClass(MetadataPatch.class);
        verify(resourceMetadata).patchDocumentMetadata(eq(family.family), eq(family.subtype), eq(family.namespace),
                any(ResourceId.class), patch.capture());
        assertThat(patch.getValue().statusPresent(), is(true));
        assertThat(patch.getValue().status(), is(nullValue()));
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void refuse_a_patch_that_is_not_a_merge_patch(Family family) throws Exception {
        stubFound(family);

        given().contentType("application/json").body("{\"status\":\"ARCHIVED\"}")
                .when().patch(versionMetadataPath(family)).then().statusCode(415);
        given().contentType("application/json").body("{\"status\":\"ARCHIVED\"}")
                .when().patch(metadataPath(family)).then().statusCode(415);
        verify(resourceMetadata, never()).patchVersionMetadata(any(), any(), any(), any(), any(), any());
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void refuse_a_patch_of_a_key_that_hub_owns_or_a_body_that_is_not_json(Family family) throws Exception {
        stubFound(family);

        patchWith("{\"calm\":{\"archivedBy\":\"me\"}}").when().patch(versionMetadataPath(family))
                .then().statusCode(400);
        patchWith("{\"status\":\"DELETED\"}").when().patch(metadataPath(family)).then().statusCode(400);
        patchWith("{").when().patch(metadataPath(family)).then().statusCode(400);
        patchWith("[]").when().patch(metadataPath(family)).then().statusCode(400);
        verify(resourceMetadata, never()).patchDocumentMetadata(any(), any(), any(), any(), any());
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void answer_404_when_the_item_is_deleted_before_the_patch_is_written(Family family) throws Exception {
        stubFound(family);
        when(resourceMetadata.patchVersionMetadata(any(), any(), any(), any(ResourceId.class), any(), any(MetadataPatch.class)))
                .thenReturn(false);

        patchWith("{\"status\":\"ARCHIVED\"}").when().patch(versionMetadataPath(family)).then().statusCode(404);
    }

    @ParameterizedTest
    @EnumSource(Family.class)
    void answer_409_when_the_patch_loses_every_race(Family family) throws Exception {
        stubFound(family);
        doThrow(new MetadataConflictException(5)).when(resourceMetadata)
                .patchDocumentMetadata(any(), any(), any(), any(ResourceId.class), any(MetadataPatch.class));

        patchWith("{\"status\":\"ARCHIVED\"}").when().patch(metadataPath(family)).then().statusCode(409);
    }

    private static final ItemMetadata ACTIVE = ItemMetadata.ofDocument(MetadataState.EMPTY);
    private static final ItemMetadata ARCHIVED = new ItemMetadata(ArchiveStatus.ARCHIVED, Map.of("owner", "team"),
            "2026-12-01T10:00:00.000Z", "carol", ItemMetadata.VIA_VERSION);
    private static final String MERGE_PATCH = "application/merge-patch+json";

    private void stubFound(Family family) throws Exception {
        when(writeStamps.getCachedVersionStamps(any(), any(), any(), any(ResourceId.class), any()))
                .thenReturn(WriteStamps.NONE);
        when(writeStamps.getVersionStamps(any(), any(), any(), any(ResourceId.class), any())).thenReturn(WriteStamps.NONE);
        when(resourceMetadata.getDocumentMetadata(any(), any(), any(), any(ResourceId.class))).thenReturn(ACTIVE);
        when(resourceMetadata.getVersionMetadata(any(), any(), any(), any(ResourceId.class), any())).thenReturn(ACTIVE);
        List<String> versions = List.of(family.version);
        switch (family) {
            case ARCHITECTURE -> {
                when(architectureStore.getArchitectureVersions(anyString(), any(ResourceId.class))).thenReturn(versions);
                when(architectureStore.getArchitectureForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
            }
            case PATTERN -> {
                when(patternStore.getPatternVersions(anyString(), any(ResourceId.class))).thenReturn(versions);
                when(patternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
            }
            case FLOW -> {
                when(flowStore.getFlowVersions(anyString(), any(ResourceId.class))).thenReturn(versions);
                when(flowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
            }
            case STANDARD -> {
                when(standardStore.getStandardVersions(anyString(), any(ResourceId.class))).thenReturn(versions);
                when(standardStore.getStandardForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
            }
            case INTERFACE -> {
                when(interfaceStore.getInterfaceVersions(anyString(), any(ResourceId.class))).thenReturn(versions);
                when(interfaceStore.getInterfaceForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
            }
            case TIMELINE -> {
                when(timelineStore.getTimelineVersions(anyString(), any(ResourceId.class))).thenReturn(versions);
                when(timelineStore.getTimelineForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
            }
            case DOCUMENT -> {
                when(documentService.getDocumentVersions(anyString(), anyString(), anyInt())).thenReturn(versions);
                when(documentService.getDocumentForVersion(anyString(), anyString(), anyInt(), anyString())).thenReturn("# Doc");
            }
            case CONVENTION -> {
                when(conventionService.getConventionVersions(anyString(), eq(ConventionType.C4_MAPPING), any(ResourceId.class)))
                        .thenReturn(versions);
                when(conventionService.getConventionForVersion(anyString(), eq(ConventionType.C4_MAPPING), any(ResourceId.class),
                        anyString())).thenReturn("{}");
            }
            case ADR -> {
                when(adrStore.getAdrRevisions(any(AdrMeta.class))).thenReturn(List.of(2));
                when(adrStore.getAdrRevision(any(AdrMeta.class))).thenReturn(new AdrMeta.AdrMetaBuilder().build());
            }
            case CONTROL_REQUIREMENT -> {
                when(controlStore.getRequirementVersions(anyString(), any(ResourceId.class))).thenReturn(versions);
                when(controlStore.getRequirementForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
            }
            case CONTROL_CONFIGURATION -> {
                when(controlStore.getConfigurationVersions(anyString(), any(ResourceId.class), any(ResourceId.class)))
                        .thenReturn(versions);
                when(controlStore.getConfigurationForVersion(anyString(), any(ResourceId.class), any(ResourceId.class), anyString()))
                        .thenReturn("{}");
            }
        }
    }

    private void stubMissing(Family family) throws Exception {
        switch (family) {
            case ARCHITECTURE -> when(architectureStore.getArchitectureForVersion(anyString(), any(ResourceId.class), anyString()))
                    .thenThrow(new ArchitectureVersionNotFoundException());
            case PATTERN -> when(patternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString()))
                    .thenThrow(new PatternVersionNotFoundException());
            case FLOW -> when(flowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString()))
                    .thenThrow(new FlowVersionNotFoundException());
            case STANDARD -> when(standardStore.getStandardForVersion(anyString(), any(ResourceId.class), anyString()))
                    .thenThrow(new StandardVersionNotFoundException());
            case INTERFACE -> when(interfaceStore.getInterfaceForVersion(anyString(), any(ResourceId.class), anyString()))
                    .thenThrow(new InterfaceVersionNotFoundException());
            case TIMELINE -> when(timelineStore.getTimelineForVersion(anyString(), any(ResourceId.class), anyString()))
                    .thenThrow(new TimelineVersionNotFoundException());
            case DOCUMENT -> when(documentService.getDocumentForVersion(anyString(), anyString(), anyInt(), anyString()))
                    .thenThrow(new DocumentVersionNotFoundException());
            case CONVENTION -> when(conventionService.getConventionForVersion(anyString(), eq(ConventionType.C4_MAPPING),
                    any(ResourceId.class), anyString())).thenThrow(new ConventionVersionNotFoundException());
            case ADR -> when(adrStore.getAdrRevision(any(AdrMeta.class))).thenThrow(new AdrRevisionNotFoundException());
            case CONTROL_REQUIREMENT -> when(controlStore.getRequirementForVersion(anyString(), any(ResourceId.class), anyString()))
                    .thenThrow(new ControlRequirementVersionNotFoundException());
            case CONTROL_CONFIGURATION -> when(controlStore.getConfigurationForVersion(anyString(), any(ResourceId.class),
                    any(ResourceId.class), anyString())).thenThrow(new ControlConfigurationVersionNotFoundException());
        }
    }
}
