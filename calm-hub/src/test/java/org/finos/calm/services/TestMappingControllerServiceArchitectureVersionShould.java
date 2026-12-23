package org.finos.calm.services;

import jakarta.enterprise.inject.Instance;
import jakarta.ws.rs.core.Response;
import org.finos.calm.domain.Architecture;
import org.finos.calm.domain.exception.ArchitectureNotFoundException;
import org.finos.calm.domain.exception.ArchitectureVersionExistsException;
import org.finos.calm.domain.exception.GitHubWriteNotSupportedException;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.resources.CalmDocumentParser;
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
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.AdditionalAnswers.returnsFirstArg;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** A version added to an architecture that has only a numeric id (#4107). */
@ExtendWith(MockitoExtension.class)
class TestMappingControllerServiceArchitectureVersionShould {

    private static final String JSON = "{\"nodes\":[]}";
    private static final MappingControllerService.Details DETAILS =
            new MappingControllerService.Details("Demo", "The demo architecture");

    @Mock private ResourceMappingStore mappingStore;
    @Mock private PatternStore patternStore;
    @Mock private ArchitectureStore architectureStore;
    @Mock private FlowStore flowStore;
    @Mock private StandardStore standardStore;
    @Mock private InterfaceStore interfaceStore;
    @Mock private TimelineStore timelineStore;
    @Mock private DomainStore domainStore;
    @Mock private ControlStore controlStore;
    @Mock private CalmDocumentParser documentParser;
    @Mock private Instance<GitHubCloneManager> cloneManagers;

    private MappingControllerService service;

    @BeforeEach
    void setup() {
        ResourceIdResolver resolver = new ResourceIdResolver();
        resolver.databaseMode = "standalone";
        service = new MappingControllerService(mappingStore, patternStore, architectureStore,
                flowStore, standardStore, interfaceStore, timelineStore, domainStore,
                controlStore, documentParser, cloneManagers, resolver);
    }

    private static CalmDocumentParser.VersionSpec version(String version) {
        return new CalmDocumentParser.VersionSpec(version, true);
    }

    @Test
    void add_a_version_on_the_number() throws Exception {
        when(architectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));
        when(documentParser.stripId(anyString())).then(returnsFirstArg());

        Response response = service.addArchitectureVersion("demo", 1, JSON, version("1.1.0-SNAPSHOT"), DETAILS);

        assertThat(response.getStatus(), equalTo(201));
        assertThat(response.getLocation().getPath(), equalTo("/api/calm/namespaces/demo/architectures/1/versions/1.1.0-SNAPSHOT"));
        ArgumentCaptor<Architecture> saved = ArgumentCaptor.forClass(Architecture.class);
        verify(architectureStore).createArchitectureForVersion(saved.capture());
        assertThat(saved.getValue().getId(), equalTo(1));
        assertThat(saved.getValue().getDotVersion(), equalTo("1.1.0-SNAPSHOT"));
        assertThat(saved.getValue().getName(), equalTo("Demo"));
        verify(mappingStore, never()).createMapping(anyString(), anyString(), any(), anyInt());
    }

    @Test
    void save_over_a_snapshot_of_the_number() throws Exception {
        when(architectureStore.getArchitectureVersions(any(Architecture.class)))
                .thenReturn(List.of("1.0.0", "1.1.0-SNAPSHOT"));
        when(documentParser.stripId(anyString())).then(returnsFirstArg());

        Response response = service.addArchitectureVersion("demo", 1, JSON, version("1.1.0-SNAPSHOT"), DETAILS);

        assertThat(response.getStatus(), equalTo(200));
        verify(architectureStore).updateArchitectureForVersion(any());
        verify(architectureStore, never()).createArchitectureForVersion(any());
    }

    @Test
    void refuse_to_save_over_a_snapshot_that_must_be_new() throws Exception {
        when(architectureStore.getArchitectureVersions(any(Architecture.class)))
                .thenReturn(List.of("1.0.0", "1.1.0-SNAPSHOT"));

        Response response = service.addArchitectureVersion("demo", 1, JSON, version("1.1.0-SNAPSHOT"), DETAILS, true);

        assertThat(response.getStatus(), equalTo(409));
        verify(architectureStore, never()).updateArchitectureForVersion(any());
    }

    @Test
    void answer_409_when_another_write_creates_the_version_first() throws Exception {
        when(architectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));
        when(documentParser.stripId(anyString())).then(returnsFirstArg());
        when(architectureStore.createArchitectureForVersion(any())).thenThrow(new ArchitectureVersionExistsException());

        Response response = service.addArchitectureVersion("demo", 1, JSON, version("1.1.0-SNAPSHOT"), DETAILS, true);

        assertThat(response.getStatus(), equalTo(409));
    }

    @Test
    void give_the_title_and_description_of_the_architecture_with_the_number() throws Exception {
        when(architectureStore.getArchitecturesForNamespace("demo")).thenReturn(List.of(
                new NamespaceResourceSummary("Other", "Not this one", 11, 1),
                new NamespaceResourceSummary(null, null, 1, 1)));

        assertThat(service.architectureDetails("demo", 1), equalTo(new MappingControllerService.Details("", "")));
        assertThat(service.architectureDetails("demo", 7), equalTo(null));
    }

    @Test
    void refuse_a_release_of_the_number_that_exists() throws Exception {
        when(architectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));

        Response response = service.addArchitectureVersion("demo", 1, JSON, version("1.0.0"), DETAILS);

        assertThat(response.getStatus(), equalTo(409));
        verify(architectureStore, never()).createArchitectureForVersion(any());
    }

    @Test
    void refuse_a_version_in_github_mode() {
        ResourceIdResolver github = new ResourceIdResolver();
        github.databaseMode = "github";
        MappingControllerService githubService = new MappingControllerService(mappingStore, patternStore,
                architectureStore, flowStore, standardStore, interfaceStore, timelineStore, domainStore,
                controlStore, documentParser, cloneManagers, github);

        assertThrows(GitHubWriteNotSupportedException.class,
                () -> githubService.addArchitectureVersion("demo", 1, JSON, version("1.1.0-SNAPSHOT"), DETAILS));
    }

    @Test
    void answer_404_for_a_number_with_no_architecture() throws Exception {
        when(architectureStore.getArchitectureVersions(any(Architecture.class)))
                .thenThrow(new ArchitectureNotFoundException());

        Response response = service.addArchitectureVersion("demo", 99, JSON, version("1.1.0-SNAPSHOT"), DETAILS);

        assertThat(response.getStatus(), equalTo(404));
    }
}
