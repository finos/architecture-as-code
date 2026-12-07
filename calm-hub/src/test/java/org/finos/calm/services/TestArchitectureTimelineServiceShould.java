package org.finos.calm.services;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.finos.calm.domain.GitHubResourceId;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceIds;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.ResourceMapping;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.exception.AmbiguousResourceIdException;
import org.finos.calm.domain.exception.ArchitectureNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.exception.TimelineNotFoundException;
import org.finos.calm.domain.timeline.NamespaceTimelineSummary;
import org.finos.calm.store.ArchitectureStore;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.util.StampedFamily;
import org.finos.calm.store.TimelineStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class TestArchitectureTimelineServiceShould {

    @Mock
    private ArchitectureStore mockArchitectureStore;

    @Mock
    private TimelineStore mockTimelineStore;

    @Mock
    private ResourceMappingStore mockMappingStore;

    @Mock
    private ResourceIdResolver mockResourceIdResolver;

    @Mock
    private ResourceMetadataStore mockResourceMetadata;

    private ArchitectureTimelineService service;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private static final String NAMESPACE = "finos";
    private static final int ARCHITECTURE_ID = 42;
    private static final Path BUNDLED_RELEASES_INDEX =
            Path.of("src", "main", "resources", "META-INF", "calm-schemas", "versions.txt");

    @BeforeEach
    void setup() {
        service = new ArchitectureTimelineService(mockArchitectureStore, mockTimelineStore, mockMappingStore,
                mockResourceIdResolver, mockResourceMetadata);
        lenient().when(mockResourceIdResolver.forSummary(anyString(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
    }

    // No stored timeline references the architecture -> the implied projection is produced.
    private JsonNode impliedTimelineFor(List<String> versions) throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE)).thenReturn(List.of());
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(versions);
        return objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));
    }

    private String explicitTimelineReferencing(String architecturePath) {
        return "{\"$schema\":\"" + ArchitectureTimelineService.TIMELINE_SCHEMA + "\","
                + "\"current-moment\":\"go-live\",\"moments\":[{"
                + "\"unique-id\":\"go-live\",\"node-type\":\"moment\",\"name\":\"Risk go-live\","
                + "\"description\":\"curated\",\"details\":{\"detailed-architecture\":\"" + architecturePath + "\"}}]}";
    }

    @Test
    void produce_a_timeline_with_no_moments_when_no_versions_exist() throws Exception {
        JsonNode timeline = impliedTimelineFor(List.of());

        assertThat(timeline.get("$schema").asText(), is(ArchitectureTimelineService.TIMELINE_SCHEMA));
        assertThat(timeline.get("moments").size(), is(0));
        // current-moment must be omitted when there are no moments
        assertThat(timeline.has("current-moment"), is(false));
    }

    @Test
    void use_the_latest_bundled_calm_release_for_the_timeline_schema() throws Exception {
        // Read the source file: a test fixture shadows this resource on the test classpath.
        List<String> releases = Files.readAllLines(BUNDLED_RELEASES_INDEX).stream()
                .filter(line -> !line.isBlank())
                .toList();

        assertThat(ArchitectureTimelineService.TIMELINE_SCHEMA,
                is("https://calm.finos.org/release/" + releases.getLast() + "/meta/calm-timeline.json"));
    }

    @Test
    void produce_a_single_moment_for_a_single_version() throws Exception {
        JsonNode timeline = impliedTimelineFor(List.of("1.0.0"));

        assertThat(timeline.get("$schema").asText(), is(ArchitectureTimelineService.TIMELINE_SCHEMA));
        assertThat(timeline.get("current-moment").asText(), is("1.0.0"));

        JsonNode moments = timeline.get("moments");
        assertThat(moments.size(), is(1));

        JsonNode moment = moments.get(0);
        assertThat(moment.get("unique-id").asText(), is("1.0.0"));
        assertThat(moment.get("node-type").asText(), is("moment"));
        assertThat(moment.get("name").asText(), is("1.0.0"));
        assertThat(moment.get("description").asText(), containsString("1.0.0"));
        assertThat(moment.get("details").get("detailed-architecture").asText(),
                is("/api/calm/namespaces/finos/architectures/42/versions/1.0.0"));
    }

    @Test
    void order_multiple_semver_versions_ascending_and_set_current_moment_to_highest() throws Exception {
        // Deliberately unsorted input
        JsonNode timeline = impliedTimelineFor(List.of("2.0.0", "1.0.0", "1.1.0", "1.0.1"));

        JsonNode moments = timeline.get("moments");
        assertThat(moments.size(), is(4));
        assertThat(moments.get(0).get("unique-id").asText(), is("1.0.0"));
        assertThat(moments.get(1).get("unique-id").asText(), is("1.0.1"));
        assertThat(moments.get(2).get("unique-id").asText(), is("1.1.0"));
        assertThat(moments.get(3).get("unique-id").asText(), is("2.0.0"));
        assertThat(timeline.get("current-moment").asText(), is("2.0.0"));
    }

    @Test
    void include_a_moment_per_version_for_duplicate_versions() throws Exception {
        JsonNode timeline = impliedTimelineFor(List.of("1.0.0", "1.0.0"));

        JsonNode moments = timeline.get("moments");
        assertThat(moments.size(), is(2));
        assertThat(moments.get(0).get("unique-id").asText(), is("1.0.0"));
        assertThat(moments.get(1).get("unique-id").asText(), is("1.0.0"));
        assertThat(timeline.get("current-moment").asText(), is("1.0.0"));
    }

    @Test
    void append_non_semver_versions_after_semver_versions_in_storage_order() throws Exception {
        // semver and non-semver mixed; non-semver in a specific storage order
        JsonNode timeline = impliedTimelineFor(List.of("draft-b", "2.0.0", "draft-a", "1.0.0"));

        JsonNode moments = timeline.get("moments");
        assertThat(moments.size(), is(4));
        // semver ascending first
        assertThat(moments.get(0).get("unique-id").asText(), is("1.0.0"));
        assertThat(moments.get(1).get("unique-id").asText(), is("2.0.0"));
        // non-semver appended in original storage order (draft-b before draft-a)
        assertThat(moments.get(2).get("unique-id").asText(), is("draft-b"));
        assertThat(moments.get(3).get("unique-id").asText(), is("draft-a"));
        // current-moment is the last in order (a non-semver version here)
        assertThat(timeline.get("current-moment").asText(), is("draft-a"));
    }

    @Test
    void treat_only_non_semver_versions_in_storage_order() throws Exception {
        JsonNode timeline = impliedTimelineFor(List.of("alpha", "beta"));

        JsonNode moments = timeline.get("moments");
        assertThat(moments.size(), is(2));
        assertThat(moments.get(0).get("unique-id").asText(), is("alpha"));
        assertThat(moments.get(1).get("unique-id").asText(), is("beta"));
        assertThat(timeline.get("current-moment").asText(), is("beta"));
    }

    @Test
    void order_a_snapshot_immediately_before_its_release_and_set_current_moment_to_the_release() throws Exception {
        JsonNode timeline = impliedTimelineFor(List.of("1.0.0", "1.0.0-SNAPSHOT"));

        JsonNode moments = timeline.get("moments");
        assertThat(moments.size(), is(2));
        assertThat(moments.get(0).get("unique-id").asText(), is("1.0.0-SNAPSHOT"));
        assertThat(moments.get(1).get("unique-id").asText(), is("1.0.0"));
        assertThat(timeline.get("current-moment").asText(), is("1.0.0"));
    }

    @Test
    void set_current_moment_to_the_highest_release_even_when_a_snapshot_ranks_higher() throws Exception {
        // A 1.1.0-SNAPSHOT past the published 1.0.0 must not become "current" — it isn't published yet.
        JsonNode timeline = impliedTimelineFor(List.of("1.0.0", "1.1.0-SNAPSHOT"));

        JsonNode moments = timeline.get("moments");
        assertThat(moments.size(), is(2));
        assertThat(moments.get(0).get("unique-id").asText(), is("1.0.0"));
        assertThat(moments.get(1).get("unique-id").asText(), is("1.1.0-SNAPSHOT"));
        assertThat(timeline.get("current-moment").asText(), is("1.0.0"));
    }

    @Test
    void set_current_moment_to_the_snapshot_when_nothing_is_published_yet() throws Exception {
        JsonNode timeline = impliedTimelineFor(List.of("1.0.0-SNAPSHOT"));

        assertThat(timeline.get("current-moment").asText(), is("1.0.0-SNAPSHOT"));
    }

    @Test
    void treat_hyphenated_semver_as_semver() throws Exception {
        // Semver.parse accepts hyphen-separated versions (e.g. mongo-style "1-0-0")
        JsonNode timeline = impliedTimelineFor(List.of("2-0-0", "1-0-0"));

        JsonNode moments = timeline.get("moments");
        assertThat(moments.size(), is(2));
        assertThat(moments.get(0).get("unique-id").asText(), is("1-0-0"));
        assertThat(moments.get(1).get("unique-id").asText(), is("2-0-0"));
        assertThat(timeline.get("current-moment").asText(), is("2-0-0"));
    }

    @Test
    void match_the_calm_timeline_document_shape() throws Exception {
        JsonNode timeline = impliedTimelineFor(List.of("1.0.0", "1.1.0"));

        // Top-level required fields per calm-timeline.json shape
        assertThat(timeline.has("$schema"), is(true));
        assertThat(timeline.has("current-moment"), is(true));
        assertThat(timeline.has("moments"), is(true));
        assertThat(timeline.get("current-moment").asText(), is("1.1.0"));

        for (JsonNode moment : timeline.get("moments")) {
            assertThat(moment.has("unique-id"), is(true));
            assertThat(moment.get("node-type").asText(), is("moment"));
            assertThat(moment.has("name"), is(true));
            assertThat(moment.has("description"), is(true));
            assertThat(moment.get("details").has("detailed-architecture"), is(true));
        }
    }

    @Test
    void return_explicit_timeline_when_a_stored_timeline_references_the_architecture() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Trading Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(mockTimelineStore.getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), anyString()))
                .thenReturn(explicitTimelineReferencing("/api/calm/namespaces/finos/architectures/42/versions/1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        // The curated (explicit) document is returned, not the implied projection.
        assertThat(timeline.get("current-moment").asText(), is("go-live"));
        assertThat(timeline.get("moments").get(0).get("name").asText(), is("Risk go-live"));
    }

    @Test
    void resolve_an_explicit_timeline_by_github_stem_without_parsing_it_as_a_number() throws Exception {
        GitHubResourceId architecture = new GitHubResourceId("foo", null, null);
        GitHubResourceId timeline = new GitHubResourceId("roadmap", null, null);
        doReturn(timeline).when(mockResourceIdResolver).forSummary("roadmap", null);
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Roadmap", "curated", "roadmap")));
        when(mockTimelineStore.getTimelineVersions(NAMESPACE, timeline)).thenReturn(List.of("abc1234"));
        when(mockTimelineStore.getTimelineForVersion(NAMESPACE, timeline, "abc1234"))
                .thenReturn(explicitTimelineReferencing("/calm/namespaces/finos/architectures/foo/versions/abc1234"));

        JsonNode result = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, architecture));

        assertThat(result.get("current-moment").asText(), is("go-live"));
        verify(mockMappingStore, never()).listMappingsByNumericIds(anyString(), any(), anyList());
    }

    @Test
    void skip_an_ambiguous_timeline_and_fall_back_to_the_implied_projection() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Roadmap", "curated", "roadmap")));
        doThrow(new AmbiguousResourceIdException("ambiguous")).when(mockResourceIdResolver)
                .forSummary("roadmap", null);
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class)))
                .thenReturn(List.of("1.0.0"));

        JsonNode result = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(result.get("moments").get(0).get("name").asText(), is("1.0.0"));
    }

    @Test
    void select_the_latest_version_of_a_matching_explicit_timeline() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Trading Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0", "2.0.0", "1.1.0"));
        when(mockTimelineStore.getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), anyString()))
                .thenReturn(explicitTimelineReferencing("/api/calm/namespaces/finos/architectures/42/versions/1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(timeline.get("current-moment").asText(), is("go-live"));
    }

    @Test
    void ignore_a_stored_timeline_that_references_a_different_architecture() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Other Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(mockTimelineStore.getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), anyString()))
                .thenReturn(explicitTimelineReferencing("/calm/namespaces/finos/architectures/99/versions/1.0.0"));
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        // Implied projection: moment named by version, not the curated name.
        assertThat(timeline.get("moments").get(0).get("name").asText(), is("1.0.0"));
    }

    @Test
    void not_match_on_an_architecture_id_prefix() throws Exception {
        // Architecture 42 must not be matched by a reference to architecture 420.
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Other Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(mockTimelineStore.getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), anyString()))
                .thenReturn(explicitTimelineReferencing("/calm/namespaces/finos/architectures/420/versions/1.0.0"));
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(timeline.get("moments").get(0).get("name").asText(), is("1.0.0"));
    }

    @Test
    void fall_back_to_implied_when_a_stored_timeline_has_no_versions() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Empty Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of());
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(timeline.get("moments").get(0).get("name").asText(), is("1.0.0"));
    }

    @Test
    void skip_a_stored_timeline_whose_version_lookup_fails() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Broken Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenThrow(new TimelineNotFoundException());
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(timeline.get("moments").get(0).get("name").asText(), is("1.0.0"));
    }

    @Test
    void fall_back_to_implied_when_a_stored_timeline_is_not_valid_json() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Corrupt Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(mockTimelineStore.getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), anyString())).thenReturn("this is not json");
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(timeline.get("moments").get(0).get("name").asText(), is("1.0.0"));
    }

    @Test
    void propagate_namespace_not_found_exception() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE)).thenReturn(List.of());
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class)))
                .thenThrow(new NamespaceNotFoundException());

        assertThrows(NamespaceNotFoundException.class,
                () -> service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));
    }

    @Test
    void order_a_snapshot_into_position_rather_than_after_every_release() throws Exception {
        // Before Semver.parse accepted the suffix, a snapshot was classified non-semver and
        // appended after the sorted versions, so every implied timeline ended with it.
        JsonNode timeline = impliedTimelineFor(List.of("2.0.0", "1.5.0-SNAPSHOT", "1.0.0"));

        JsonNode moments = timeline.get("moments");
        assertThat(moments.size(), is(3));
        assertThat(moments.get(0).get("unique-id").asText(), is("1.0.0"));
        assertThat(moments.get(1).get("unique-id").asText(), is("1.5.0-SNAPSHOT"));
        assertThat(moments.get(2).get("unique-id").asText(), is("2.0.0"));
        assertThat(timeline.get("current-moment").asText(), is("2.0.0"));
    }

    @Test
    void propagate_architecture_not_found_exception() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE)).thenReturn(List.of());
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class)))
                .thenThrow(new ArchitectureNotFoundException());

        assertThrows(ArchitectureNotFoundException.class,
                () -> service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));
    }

    @Test
    void return_explicit_timeline_when_a_stored_timeline_references_the_architecture_by_mapping_url() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace(NAMESPACE).setCustomId("risk-arch")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(ARCHITECTURE_ID).build();
        when(mockMappingStore.listMappingsByNumericIds(NAMESPACE, ResourceType.ARCHITECTURE, List.of(ARCHITECTURE_ID)))
                .thenReturn(List.of(mapping));
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Trading Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(mockTimelineStore.getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), anyString()))
                .thenReturn(explicitTimelineReferencing(
                        "http://localhost:8080/calm/namespaces/finos/architectures/risk-arch/versions/1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(timeline.get("current-moment").asText(), is("go-live"));
        assertThat(timeline.get("moments").get(0).get("name").asText(), is("Risk go-live"));
    }

    @Test
    void not_match_on_a_mapped_architecture_name_prefix_or_different_namespace() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace(NAMESPACE).setCustomId("risk-arch")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(ARCHITECTURE_ID).build();
        when(mockMappingStore.listMappingsByNumericIds(NAMESPACE, ResourceType.ARCHITECTURE, List.of(ARCHITECTURE_ID)))
                .thenReturn(List.of(mapping));
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(
                        new NamespaceTimelineSummary("Prefix Timeline", "curated", 7),
                        new NamespaceTimelineSummary("Other Namespace Timeline", "curated", 8)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(mockTimelineStore.getTimelineForVersion(NAMESPACE, new NumericResourceId(7), "1.0.0"))
                .thenReturn(explicitTimelineReferencing(
                        "http://localhost:8080/calm/namespaces/finos/architectures/risk-arch-v2/versions/1.0.0"));
        when(mockTimelineStore.getTimelineForVersion(NAMESPACE, new NumericResourceId(8), "1.0.0"))
                .thenReturn(explicitTimelineReferencing(
                        "http://localhost:8080/calm/namespaces/other-ns/architectures/risk-arch/versions/1.0.0"));
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(timeline.get("moments").get(0).get("name").asText(), is("1.0.0"));
    }

    @Test
    void read_the_latest_release_of_an_explicit_timeline_when_a_newer_snapshot_exists() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Trading Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class)))
                .thenReturn(List.of("1.0.0", "1.1.0-SNAPSHOT"));
        when(mockTimelineStore.getTimelineForVersion(NAMESPACE, new NumericResourceId(7), "1.0.0"))
                .thenReturn(explicitTimelineReferencing("/api/calm/namespaces/finos/architectures/42/versions/1.0.0"));
        lenient().when(mockTimelineStore.getTimelineForVersion(NAMESPACE, new NumericResourceId(7), "1.1.0-SNAPSHOT"))
                .thenReturn("{\"$schema\":\"" + ArchitectureTimelineService.TIMELINE_SCHEMA + "\",\"moments\":[]}");
        lenient().when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class)))
                .thenReturn(List.of("1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(timeline.get("current-moment").asText(), is("go-live"));
        assertThat(timeline.get("moments").get(0).get("name").asText(), is("Risk go-live"));
    }

    @Test
    void read_the_snapshot_of_an_explicit_timeline_when_no_release_is_published_yet() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Trading Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class)))
                .thenReturn(List.of("1.0.0-SNAPSHOT"));
        when(mockTimelineStore.getTimelineForVersion(NAMESPACE, new NumericResourceId(7), "1.0.0-SNAPSHOT"))
                .thenReturn(explicitTimelineReferencing("/api/calm/namespaces/finos/architectures/42/versions/1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE, ARCHITECTURE_ID));

        assertThat(timeline.get("current-moment").asText(), is("go-live"));
        assertThat(timeline.get("moments").get(0).get("name").asText(), is("Risk go-live"));
    }

    @Test
    void leave_the_hidden_versions_out_of_an_implied_timeline_and_its_current_moment() throws Exception {
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class)))
                .thenReturn(List.of("1.0.0", "2.0.0", "3.0.0"));

        when(mockResourceMetadata.hiddenVersions(eq(StampedFamily.ARCHITECTURE), isNull(), eq(NAMESPACE), any(ResourceId.class)))
                .thenReturn(java.util.Set.of("1.0.0", "3.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE,
                new NumericResourceId(ARCHITECTURE_ID), false));

        assertThat(timeline.get("moments").size(), is(1));
        assertThat(timeline.get("moments").get(0).get("name").asText(), is("2.0.0"));
        assertThat(timeline.get("current-moment").asText(), is("2.0.0"));
    }

    @Test
    void keep_every_version_in_the_timeline_when_none_would_be_left() throws Exception {
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class)))
                .thenReturn(List.of("1.0.0", "2.0.0"));

        when(mockResourceMetadata.hiddenVersions(eq(StampedFamily.ARCHITECTURE), isNull(), eq(NAMESPACE), any(ResourceId.class)))
                .thenReturn(java.util.Set.of("1.0.0", "2.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE,
                new NumericResourceId(ARCHITECTURE_ID), false));

        assertThat(timeline.get("moments").size(), is(2));
        assertThat(timeline.get("current-moment").asText(), is("2.0.0"));
    }

    @Test
    void not_use_an_archived_stored_timeline_and_fall_back_to_the_implied_one() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Trading Timeline", "curated", 7)));
        when(mockResourceMetadata.archivedDocumentIds(StampedFamily.TIMELINE, null, NAMESPACE)).thenReturn(java.util.Set.of("7"));
        when(mockArchitectureStore.getArchitectureVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0"));

        JsonNode timeline = objectMapper.readTree(service.getTimelineForArchitecture(NAMESPACE,
                new NumericResourceId(ARCHITECTURE_ID), false));

        assertThat(timeline.get("moments").get(0).get("name").asText(), is("1.0.0"));
        verify(mockTimelineStore, never()).getTimelineVersions(eq(NAMESPACE), any(ResourceId.class));
    }

    @Test
    void pass_over_an_archived_version_of_a_stored_timeline() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Trading Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0", "2.0.0"));
        when(mockResourceMetadata.hiddenVersions(eq(StampedFamily.TIMELINE), isNull(), eq(NAMESPACE), any(ResourceId.class)))
                .thenReturn(java.util.Set.of("2.0.0"));
        when(mockTimelineStore.getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), eq("1.0.0")))
                .thenReturn(explicitTimelineReferencing("/api/calm/namespaces/finos/architectures/42/versions/1.0.0"));

        service.getTimelineForArchitecture(NAMESPACE, new NumericResourceId(ARCHITECTURE_ID), false);

        verify(mockTimelineStore).getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), eq("1.0.0"));
    }

    @Test
    void use_archived_stored_timelines_and_versions_when_they_are_asked_for() throws Exception {
        when(mockTimelineStore.getTimelinesForNamespace(NAMESPACE))
                .thenReturn(List.of(new NamespaceTimelineSummary("Trading Timeline", "curated", 7)));
        when(mockTimelineStore.getTimelineVersions(eq(NAMESPACE), any(ResourceId.class))).thenReturn(List.of("1.0.0", "2.0.0"));
        when(mockTimelineStore.getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), eq("2.0.0")))
                .thenReturn(explicitTimelineReferencing("/api/calm/namespaces/finos/architectures/42/versions/1.0.0"));

        service.getTimelineForArchitecture(NAMESPACE, new NumericResourceId(ARCHITECTURE_ID), true);

        verify(mockTimelineStore).getTimelineForVersion(eq(NAMESPACE), any(ResourceId.class), eq("2.0.0"));
        verify(mockResourceMetadata, never()).archivedDocumentIds(any(), any(), any());
    }
}
