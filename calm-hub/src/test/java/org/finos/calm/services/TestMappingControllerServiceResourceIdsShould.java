package org.finos.calm.services;

import jakarta.enterprise.inject.Instance;
import org.finos.calm.domain.GitHubResourceId;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.Tags;
import org.finos.calm.domain.controls.ControlDetail;
import org.finos.calm.resources.CalmDocumentParser;
import org.finos.calm.domain.adr.Adr;
import org.finos.calm.domain.adr.AdrMeta;
import org.finos.calm.store.AdrStore;
import org.finos.calm.store.ArchitectureStore;
import org.finos.calm.store.ControlStore;
import org.finos.calm.store.DomainStore;
import org.finos.calm.store.FlowStore;
import org.finos.calm.store.InterfaceStore;
import org.finos.calm.store.PatternStore;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.StandardStore;
import org.finos.calm.store.TimelineStore;
import org.finos.calm.store.github.sync.GitHubCloneManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TestMappingControllerServiceResourceIdsShould {

    @Mock private ResourceMappingStore mappingStore;
    @Mock private PatternStore patternStore;
    @Mock private ArchitectureStore architectureStore;
    @Mock private FlowStore flowStore;
    @Mock private StandardStore standardStore;
    @Mock private InterfaceStore interfaceStore;
    @Mock private TimelineStore timelineStore;
    @Mock private DomainStore domainStore;
    @Mock private ControlStore controlStore;
    @Mock private AdrStore adrStore;
    @Mock private CalmDocumentParser documentParser;
    @Mock private Instance<GitHubCloneManager> cloneManagers;

    private MappingControllerService service;
    private ResourceIdResolver resolver;
    private final NumericResourceId id = new NumericResourceId(7);

    @BeforeEach
    void setup() {
        resolver = new ResourceIdResolver();
        resolver.databaseMode = "mongo";
        service = new MappingControllerService(mappingStore, patternStore, architectureStore,
                flowStore, standardStore, interfaceStore, timelineStore, domainStore,
                controlStore, adrStore, documentParser, cloneManagers, resolver);
    }

    @Test
    void route_version_lists_for_every_resource_type() throws Exception {
        when(patternStore.getPatternVersions(anyString(), any())).thenReturn(List.of("1.0.0"));
        when(architectureStore.getArchitectureVersions(anyString(), any())).thenReturn(List.of("1.0.0"));
        when(flowStore.getFlowVersions(anyString(), any())).thenReturn(List.of("1.0.0"));
        when(standardStore.getStandardVersions(anyString(), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(interfaceStore.getInterfaceVersions(anyString(), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(timelineStore.getTimelineVersions(anyString(), any())).thenReturn(List.of("1.0.0"));
        when(adrStore.getAdrVersions(anyString(), org.mockito.ArgumentMatchers.anyInt())).thenReturn(List.of("1.0.0"));

        for (ResourceType type : ResourceType.values()) {
            assertThat(service.getVersions("finos", type, id), equalTo(List.of("1.0.0")));
        }
    }

    @Test
    void route_version_content_for_every_resource_type() throws Exception {
        when(patternStore.getPatternForVersion(anyString(), any(), anyString())).thenReturn("{}");
        when(architectureStore.getArchitectureForVersion(anyString(), any(), anyString())).thenReturn("{}");
        when(flowStore.getFlowForVersion(anyString(), any(), anyString())).thenReturn("{}");
        when(standardStore.getStandardForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
        when(interfaceStore.getInterfaceForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
        when(timelineStore.getTimelineForVersion(anyString(), any(), anyString())).thenReturn("{}");

        for (ResourceType type : ResourceType.values()) {
            if (type == ResourceType.ADR) {
                continue; // ADRs render a document, asserted in route_adr_content_by_resolved_id below.
            }
            assertThat(service.getResourceJson("finos", type, id, "1.0.0"), equalTo("{}"));
        }
    }

    @Test
    void route_adr_content_by_resolved_id() throws Exception {
        AdrMeta meta = new AdrMeta.AdrMetaBuilder().setNamespace("finos").setId(7).setSlug("some-adr")
                .setAdr(new Adr.AdrBuilder().setTitle("Some ADR").build()).build();
        when(adrStore.getAdrForVersion(anyString(), org.mockito.ArgumentMatchers.anyInt(), anyString()))
                .thenReturn(meta);

        String json = service.getResourceJson("finos", ResourceType.ADR, id, "1");

        assertThat(json, org.hamcrest.Matchers.containsString("\"title\":\"Some ADR\""));
        assertThat(json, org.hamcrest.Matchers.containsString("\"slug\":\"some-adr\""));
    }

    @Test
    void pick_the_highest_numeric_version() throws Exception {
        when(architectureStore.getArchitectureVersions("finos", id)).thenReturn(List.of("1.10.0", "1.2.0", "2.0.0"));
        assertThat(service.resolveLatestVersion("finos", ResourceType.ARCHITECTURE, id), equalTo("2.0.0"));
    }

    @Test
    void return_null_when_no_numeric_version_exists() throws Exception {
        when(architectureStore.getArchitectureVersions("finos", id)).thenReturn(List.of());
        assertThat(service.resolveLatestVersion("finos", ResourceType.ARCHITECTURE, id), nullValue());
    }

    @Test
    void skip_a_snapshot_that_outranks_a_published_release() throws Exception {
        when(architectureStore.getArchitectureVersions("finos", id))
                .thenReturn(List.of("1.0.0", "2.0.0-SNAPSHOT"));

        assertThat(service.resolveLatestVersion("finos", ResourceType.ARCHITECTURE, id), equalTo("1.0.0"));
    }

    @Test
    void resolve_a_control_name_to_its_github_stem_with_tags() throws Exception {
        resolver.databaseMode = "github";
        when(controlStore.getControlsForDomain("security")).thenReturn(List.of(new ControlDetail(
                "access-control", "Access Control", null, null, new Tags("team", "calm"))));

        assertThat(service.resolveControlResourceId("security", "access control"),
                equalTo(new GitHubResourceId("access-control", "team", "calm")));
        assertThat(service.resolveControlId("security", "access control"), equalTo(0));
    }

    @Test
    void resolve_a_control_from_a_listing_with_no_tags_with_identity_parts_unset() throws Exception {
        resolver.databaseMode = "github";
        when(controlStore.getControlsForDomain("security"))
                .thenReturn(List.of(new ControlDetail("access-control", "access-control", null)));

        assertThat(service.resolveControlResourceId("security", "access-control"),
                equalTo(new GitHubResourceId("access-control", null, null)));
    }

    @Test
    void resolve_a_control_name_to_its_numeric_id_in_numeric_modes() throws Exception {
        when(controlStore.getControlsForDomain("security")).thenReturn(List.of(new ControlDetail("12", "access-control", null)));

        assertThat(service.resolveControlResourceId("security", "access-control"), equalTo(new NumericResourceId(12)));
    }

    @Test
    void use_the_clone_head_for_a_github_id() throws Exception {
        GitHubResourceId github = new GitHubResourceId("api", null, null);
        assertThat(service.resolveLatestVersion("finos", ResourceType.ARCHITECTURE, github), nullValue());

        GitHubCloneManager manager = mock(GitHubCloneManager.class);
        when(cloneManagers.isResolvable()).thenReturn(true);
        when(cloneManagers.get()).thenReturn(manager);
        when(manager.headSha("finos")).thenReturn("abc1234");
        assertThat(service.resolveLatestVersion("finos", ResourceType.ARCHITECTURE, github), equalTo("abc1234"));
    }
}
