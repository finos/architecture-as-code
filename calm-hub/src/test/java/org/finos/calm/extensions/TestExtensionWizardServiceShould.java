package org.finos.calm.extensions;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.security.identity.SecurityIdentity;
import io.smallrye.config.PropertiesConfigSource;
import io.smallrye.config.SmallRyeConfig;
import io.smallrye.config.SmallRyeConfigBuilder;
import org.finos.calm.config.ExtensionsConfig;
import org.finos.calm.domain.audit.AuditLogEntry;
import org.finos.calm.domain.audit.AuditOutcome;
import org.finos.calm.domain.extensions.ExtensionManifest;
import org.finos.calm.security.AuditService;
import org.finos.calm.security.CalmHubPermissionChecker;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;

import static org.finos.calm.extensions.TestExtensionWizardsShould.onboarding;
import static org.finos.calm.extensions.TestExtensionWizardsShould.withWizard;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TestExtensionWizardServiceShould {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String SUBMISSION = "3f1beb2b-bded-4fda-96cc-1af7192f24b6";
    private static final String CONTEXT = "{\"namespace\":\"finos\",\"resourceType\":\"architectures\",\"resourceId\":\"7\","
            + "\"version\":\"1.0.0\"}";
    private static final Map<String, String> TARGET = Map.of("namespace", "finos", "resourceType", "architectures",
            "resourceId", "7", "version", "1.0.0");

    @TempDir
    Path tempDir;

    private final FixtureBackend backend = new FixtureBackend();
    private final ExtensionRegistry registry = mock(ExtensionRegistry.class);
    private final CalmHubPermissionChecker permissions = mock(CalmHubPermissionChecker.class);
    private final AuditService auditService = mock(AuditService.class);
    private final SecurityIdentity alice = TestExtensionProxyServiceShould.identity("alice");
    private ExtensionProxyService proxy;
    private ExtensionFormService service;

    @BeforeEach
    void setup() {
        ExtensionTestKeys.KeyFiles keys = ExtensionTestKeys.rsa(tempDir, "hub");
        SmallRyeConfig config = new SmallRyeConfigBuilder()
                .withMapping(ExtensionsConfig.class)
                .withSources(new PropertiesConfigSource(Map.of(
                        "calm.extensions.identity.private-key-location", keys.privateKey().toString(),
                        "calm.extensions.identity.public-key-locations", keys.publicKey().toString(),
                        "calm.hub.base-url", "https://hub.example.com"), "test", 100))
                .build();
        ExtensionIdentitySigner signer = new ExtensionIdentitySigner(config.getConfigMapping(ExtensionsConfig.class), config, registry);
        signer.load();
        proxy = new ExtensionProxyService(registry, signer, permissions, auditService, "oidc");
        service = new ExtensionFormService(registry, proxy, permissions);
        when(permissions.canWrite(any(), any())).thenReturn(true);
        when(permissions.canRead(any(), any())).thenReturn(true);
        ExtensionManifest manifest = new ExtensionManifestLoader().parse(withWizard(onboarding()).encode(), "team-services", "test");
        ExtensionLimits limits = new ExtensionLimits(Duration.ofSeconds(2), Duration.ofSeconds(5), 4096, 4096, 32);
        when(registry.find("team-services")).thenReturn(Optional.of(
                new RegisteredExtension(manifest, 0, Optional.of(backend.url("/base")), limits)));
    }

    @AfterEach
    void teardown() {
        backend.close();
    }

    private ExtensionProxyResponse save(String step, String input) {
        String json = "{\"submission\":\"" + SUBMISSION + "\",\"context\":" + CONTEXT + ",\"input\":" + input + "}";
        return service.saveStep(alice, "team-services", "onboard-service", step, "application/json", "en-GB", null,
                new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)));
    }

    private AuditLogEntry audited() {
        ArgumentCaptor<AuditLogEntry> captor = ArgumentCaptor.forClass(AuditLogEntry.class);
        verify(auditService).record(captor.capture());
        return captor.getValue();
    }

    @Test
    void save_a_step_with_its_id_the_target_and_only_the_checked_input() throws IOException {
        backend.reply(FixtureBackend.Reply.json(200, "{\"message\":\"Owner saved\"}"));

        ExtensionProxyResponse reply = save("owner", "{\"team\":\"Payments\",\"tier\":2}");

        assertThat(reply.status(), is(200));
        FixtureBackend.Received received = backend.received();
        assertThat(received.method(), is("PUT"));
        assertThat(received.pathAndQuery(), is("/base/onboarding/finos/architectures/7"));
        assertThat(JSON.readTree(received.body()), equalTo(JSON.readTree("{\"submission\":\"" + SUBMISSION + "\","
                + "\"step\":\"owner\",\"context\":{\"namespace\":\"finos\",\"resource\":\"architectures/7\","
                + "\"resourceType\":\"architectures\",\"resourceId\":\"7\",\"version\":\"1.0.0\"},"
                + "\"input\":{\"team\":\"Payments\",\"tier\":2}}")));
        AuditLogEntry entry = audited();
        assertThat(entry.getRoute(), is("onboarding-save"));
        assertThat(entry.getOutcome(), is(AuditOutcome.SUCCESS));
    }

    @Test
    void save_a_step_with_no_fields_with_empty_input() throws IOException {
        backend.reply(FixtureBackend.Reply.json(200, "{}"));

        save("confirm", "{}");

        assertThat(JSON.readTree(backend.received().body()).get("input"), equalTo(JSON.readTree("{}")));
    }

    @Test
    void refuse_input_that_the_step_fields_do_not_accept_without_sending_it() {
        ExtensionFormInputException e = assertThrows(ExtensionFormInputException.class,
                () -> save("owner", "{\"team\":\"\",\"tier\":9}"));

        assertThat(e.fields(), equalTo(Map.of("team", "Enter a value.", "tier", "Enter a number from 1 to 3.")));
        assertThat(backend.received(), nullValue());
    }

    @Test
    void refuse_a_value_for_a_field_of_another_step() {
        ExtensionFormInputException e = assertThrows(ExtensionFormInputException.class,
                () -> save("confirm", "{\"team\":\"Payments\"}"));

        assertThat(e.fields().get(""), is("The input has a value that is not a field of this form"));
        assertThat(backend.received(), nullValue());
    }

    @Test
    void return_404_for_a_wizard_or_step_that_is_not_declared_or_a_step_with_forms() {
        for (String step : new String[]{"missing", "risk"}) {
            assertThat(step, assertThrows(ExtensionProxyException.class, () -> save(step, "{}")).status(), is(404));
        }
        ExtensionProxyException wizard = assertThrows(ExtensionProxyException.class, () -> service.readState(alice,
                "team-services", "missing", TARGET, null, null));
        ExtensionProxyException extension = assertThrows(ExtensionProxyException.class, () -> service.readState(alice,
                "missing", "onboard-service", TARGET, null, null));

        assertThat(wizard.status(), is(404));
        assertThat(extension.status(), is(404));
        assertThat(backend.received(), nullValue());
    }

    @Test
    void read_the_state_with_the_target_in_the_path_and_query_and_pass_on_only_what_the_ui_reads() throws IOException {
        backend.reply(FixtureBackend.Reply.json(200, "{\"steps\":{\"owner\":{\"status\":\"done\",\"values\":"
                + "{\"team\":\"Payments\",\"secret\":\"x\"}}},\"current\":\"risk\",\"extra\":1}"));

        ExtensionProxyResponse reply = service.readState(alice, "team-services", "onboard-service", TARGET, "en-GB", null);

        assertThat(reply.status(), is(200));
        assertThat(JSON.readTree(reply.body()), equalTo(JSON.readTree(
                "{\"steps\":{\"owner\":{\"status\":\"done\",\"values\":{\"team\":\"Payments\"}}},\"current\":\"risk\"}")));
        FixtureBackend.Received received = backend.received();
        assertThat(received.method(), is("GET"));
        assertThat(received.pathAndQuery(), is("/base/onboarding/finos/architectures/7?namespace=finos"
                + "&resource=architectures%2F7&resourceId=7&resourceType=architectures&version=1.0.0"));
        // A readOnly route: the read is not audited.
        verify(auditService, never()).record(any());
    }

    @Test
    void refuse_a_state_read_with_a_target_that_is_not_valid_or_a_caller_with_no_read_scope() {
        ExtensionProxyException target = assertThrows(ExtensionProxyException.class, () -> service.readState(alice,
                "team-services", "onboard-service", Map.of("namespace", "finos"), null, null));
        when(permissions.canRead(any(), any())).thenReturn(false);
        ExtensionProxyException scope = assertThrows(ExtensionProxyException.class, () -> service.readState(alice,
                "team-services", "onboard-service", TARGET, null, null));

        assertThat(target.status(), is(400));
        assertThat(scope.status(), is(403));
        assertThat(backend.received(), nullValue());
    }

    @Test
    void refuse_both_wizard_routes_through_the_generic_proxy() {
        for (String method : new String[]{"GET", "PUT"}) {
            ExtensionProxyRequest direct = new ExtensionProxyRequest("team-services", method,
                    "/onboarding/finos/architectures/7", null, "application/json", null, null,
                    new ByteArrayInputStream("{}".getBytes(StandardCharsets.UTF_8)));

            ExtensionProxyException e = assertThrows(ExtensionProxyException.class, () -> proxy.call(alice, direct));

            assertThat(method, e.status(), is(404));
        }
        assertThat(backend.received(), nullValue());
    }

    @Test
    void refuse_a_save_on_a_read_only_hub() {
        when(registry.isReadOnly()).thenReturn(true);

        ExtensionProxyException e = assertThrows(ExtensionProxyException.class, () -> save("owner", "{\"team\":\"Payments\"}"));

        assertThat(e.status(), is(405));
        assertThat(backend.received(), nullValue());
    }
}
