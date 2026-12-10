package org.finos.calm.extensions;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.security.identity.SecurityIdentity;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.finos.calm.domain.extensions.ExtensionManifest.ChatAttachments;
import org.finos.calm.security.CalmHubPermissionChecker;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicReference;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.Predicate;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TestExtensionChatShould {

    private final CalmHubPermissionChecker permissions = mock(CalmHubPermissionChecker.class);
    private final ExtensionHubData hubData = mock(ExtensionHubData.class);
    private final SecurityIdentity alice = TestExtensionProxyServiceShould.identity("alice");
    private final ExtensionChat chat = new ExtensionChat(permissions, hubData);
    private static final String FINOS = "{\"namespace\":\"finos\",\"type\":\"architectures\",\"id\":\"7\",\"version\":\"1.0.0\"}";

    @BeforeEach
    void setup() {
        when(permissions.canRead(any(), eq("finos"))).thenReturn(true);
        when(permissions.canRead(any(), eq("secret"))).thenReturn(false);
        when(hubData.read(anyString(), anyString(), anyString(), anyString())).thenReturn(Optional.empty());
        when(hubData.read("finos", "architectures", "7", "1.0.0"))
                .thenReturn(Optional.of(new JsonObject().put("nodes", new JsonArray())));
    }

    private static JsonObject message() {
        return new JsonObject()
                .put("conversationId", "c-1")
                .put("messageId", "m-1")
                .put("messages", new JsonArray()
                        .add(new JsonObject().put("role", "user").put("content", "Explain payments"))
                        .add(new JsonObject().put("role", "assistant").put("content", "It is a platform"))
                        .add(new JsonObject().put("role", "user").put("content", "And the ledger?")));
    }

    private static JsonObject context(String namespace) {
        return new JsonObject().put("namespace", namespace).put("resourceType", "architectures").put("resourceId", "7")
                .put("version", "1.0.0");
    }

    private JsonObject body(JsonObject request) {
        return new JsonObject(new String(chat.body(alice, request.encode().getBytes(StandardCharsets.UTF_8), false, null, 4096, shared -> { }), StandardCharsets.UTF_8));
    }

    private int refusal(JsonObject request) {
        return assertThrows(ExtensionProxyException.class,
                () -> chat.body(alice, request.encode().getBytes(StandardCharsets.UTF_8), false, null, 4096, shared -> { })).status();
    }

    @Test
    void send_the_checked_messages_with_no_context_and_drop_unknown_fields() {
        JsonObject request = message().put("debug", true);
        request.getJsonArray("messages").getJsonObject(0).put("name", "x");

        JsonObject body = body(request);

        assertThat(body, equalTo(new JsonObject()
                .put("hubApi", 0).put("conversationId", "c-1").put("messageId", "m-1")
                .put("messages", message().getJsonArray("messages"))));
        verify(hubData, never()).read(anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void add_the_document_of_a_shared_context_that_the_caller_can_read() {
        JsonObject body = body(message().put("context", context("finos").put("selectedElement", "payments-api")));

        assertThat(body.getJsonObject("context"), equalTo(context("finos").put("selectedElement", "payments-api")
                .put("document", new JsonObject().put("nodes", new JsonArray()))));
    }

    @Test
    void refuse_a_context_in_a_namespace_that_the_caller_cannot_read_before_reading_it() {
        assertThat(refusal(message().put("context", context("secret"))), is(403));
        verify(hubData, never()).read(eq("secret"), anyString(), anyString(), anyString());
    }

    @Test
    void refuse_a_context_whose_version_is_not_there() {
        assertThat(refusal(message().put("context", context("finos").put("version", "9.9.9"))), is(404));
    }

    @Test
    void refuse_a_context_that_does_not_name_a_resource_version() {
        assertThat(refusal(message().put("context", context("finos").put("resourceType", "flows"))), is(400));
        assertThat(refusal(message().put("context", context("finos").put("resourceId", "../7"))), is(400));
        assertThat(refusal(message().put("context", context("fin_os"))), is(400));
        assertThat(refusal(message().put("context", context("finos").put("selectedElement", "a\nb"))), is(400));
        assertThat(refusal(message().put("context", "finos")), is(400));
    }

    @Test
    void refuse_a_message_that_breaks_the_contract() {
        assertThat(refusal(message().put("conversationId", "has space")), is(400));
        assertThat(refusal(message().put("messageId", "x".repeat(65))), is(400));
        assertThat(refusal(message().put("messages", new JsonArray())), is(400));
        assertThat(refusal(message().put("messages", new JsonArray().add(new JsonObject().put("role", "system").put("content", "x")))), is(400));
        assertThat(refusal(message().put("messages", new JsonArray().add(new JsonObject().put("role", "user").put("content", " ")))), is(400));
        assertThat(refusal(message().put("messages", new JsonArray().add(new JsonObject().put("role", "user")
                .put("content", "x".repeat(ExtensionChat.MAX_MESSAGE_CHARS + 1))))), is(400));
        JsonArray many = new JsonArray();
        for (int i = 0; i <= ExtensionChat.MAX_MESSAGES; i++) {
            many.add(new JsonObject().put("role", "user").put("content", "x"));
        }
        assertThat(refusal(message().put("messages", many)), is(400));
        JsonArray lastFromAssistant = message().getJsonArray("messages").copy();
        lastFromAssistant.remove(2);
        assertThat(refusal(message().put("messages", lastFromAssistant)), is(400));
        assertThrows(ExtensionProxyException.class, () -> chat.body(alice, "[1]".getBytes(StandardCharsets.UTF_8), false, null, 4096, shared -> { }));
    }

    @Test
    void share_a_namespace_alone_with_its_hub_data_and_name_it_in_the_audit_context() {
        java.util.concurrent.atomic.AtomicReference<ExtensionChat.Context> shared = new java.util.concurrent.atomic.AtomicReference<>();
        org.mockito.Mockito.doAnswer(call -> {
            call.<JsonObject>getArgument(4).put("patterns", new JsonArray().add("p"));
            return null;
        }).when(hubData).add(eq(alice), eq(List.of("patterns")), eq("finos"), org.mockito.ArgumentMatchers.isNull(), any(), org.mockito.ArgumentMatchers.anyInt());

        JsonObject body = new JsonObject(new String(chat.body(alice, message().put("context", new JsonObject().put("namespace", "finos"))
                .encode().getBytes(StandardCharsets.UTF_8), false, List.of("patterns"), 4096, shared::set), StandardCharsets.UTF_8));

        assertThat(body.getJsonObject("context").encode(), is("{\"namespace\":\"finos\"}"));
        assertThat(body.getJsonObject("hubData").encode(), is("{\"patterns\":[\"p\"]}"));
        assertThat(shared.get(), is(new ExtensionChat.Context("finos", null, null, null)));
    }

    @Test
    void give_the_shared_document_to_hub_data_and_send_no_hub_data_without_a_context() {
        byte[] withContext = message().put("context", context("finos")).encode().getBytes(StandardCharsets.UTF_8);
        JsonObject body = new JsonObject(new String(chat.body(alice, withContext, false, List.of("detailed-architectures"), 4096, s -> { }),
                StandardCharsets.UTF_8));
        verify(hubData).add(eq(alice), eq(List.of("detailed-architectures")), eq("finos"),
                eq(new JsonObject().put("nodes", new JsonArray())), any(), org.mockito.ArgumentMatchers.anyInt());
        assertThat(body.getJsonObject("hubData").isEmpty(), is(true));

        JsonObject none = new JsonObject(new String(chat.body(alice, message().encode().getBytes(StandardCharsets.UTF_8), false,
                List.of("patterns"), 4096, s -> { }), StandardCharsets.UTF_8));
        assertThat(none.containsKey("hubData"), is(false));
    }

    @Test
    void refuse_a_namespace_that_the_caller_cannot_read_and_a_partial_resource_before_any_hub_data() {
        assertThat(refusal(message().put("context", new JsonObject().put("namespace", "secret"))), is(403));
        assertThat(refusal(message().put("context", new JsonObject().put("namespace", "finos").put("version", "1.0.0"))), is(400));
        assertThat(refusal(message().put("context", new JsonObject().put("namespace", "finos").put("selectedElement", "a"))), is(400));
        assertThat(refusal(message().put("context", new JsonObject().put("namespace", "fin_os"))), is(400));
        verify(hubData, never()).add(any(), any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyInt());
    }

    private byte[] opening(JsonObject request, boolean opens) {
        return chat.body(alice, request.encode().getBytes(StandardCharsets.UTF_8), opens, null, 4096, shared -> { });
    }

    @Test
    void send_an_opening_request_with_no_messages_and_the_shared_document_when_the_entry_opens_conversations() {
        JsonObject body = new JsonObject(new String(opening(message().put("messages", new JsonArray())
                .put("context", context("finos")), true), StandardCharsets.UTF_8));

        assertThat(body.getJsonArray("messages"), equalTo(new JsonArray()));
        assertThat(body.getJsonObject("context").getJsonObject("document"), equalTo(new JsonObject().put("nodes", new JsonArray())));
    }

    @Test
    void refuse_an_opening_request_without_the_entry_flag_or_without_a_context_and_check_its_context() {
        JsonObject empty = message().put("messages", new JsonArray());
        assertThat(assertThrows(ExtensionProxyException.class, () -> opening(empty.copy().put("context", context("finos")), false)).status(), is(400));
        assertThat(assertThrows(ExtensionProxyException.class, () -> opening(empty.copy(), true)).status(), is(400));
        assertThat(assertThrows(ExtensionProxyException.class, () -> opening(empty.copy().put("context", context("secret")), true)).status(), is(403));
        verify(hubData, never()).read(eq("secret"), anyString(), anyString(), anyString());
    }

    @Test
    void accept_a_conversation_that_starts_with_the_service_opening() {
        JsonArray history = new JsonArray()
                .add(new JsonObject().put("role", "assistant").put("content", "This architecture has 3 services."))
                .add(new JsonObject().put("role", "user").put("content", "Which one is public?"));

        assertThat(body(message().put("messages", history)).getJsonArray("messages"), equalTo(history));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"label\":\"Payments\",\"hub\":{\"namespace\":\"finos\",\"type\":\"architectures\",\"id\":\"7\",\"version\":\"1.0.0\"}}",
            "{\"label\":\"Runbook\",\"href\":\"https://runbooks.example.com/payments\"}",
            "{\"label\":\"Reviews\",\"screen\":{\"extension\":\"assurance\",\"screen\":\"reviews\"}}",
            "{\"label\":\"Review\",\"screen\":{\"extension\":\"assurance\",\"screen\":\"reviews\",\"context\":" + FINOS
                    + ",\"params\":{\"status\":\"open\"}}}",
            "{\"label\":\"Review r-42\",\"screen\":{\"extension\":\"assurance\",\"screen\":\"review\",\"context\":{\"namespace\":\"finos\"},"
                    + "\"params\":{\"id\":\"r-42\"}}}"
    })
    void pass_on_a_citation_that_the_caller_can_open(String data) {
        assertThat(chat.events(alice).test(new ExtensionEventStream.Event("citation", data)), is(true));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"label\":\"Secret\",\"hub\":{\"namespace\":\"secret\",\"type\":\"architectures\",\"id\":\"1\",\"version\":\"1.0.0\"}}",
            "{\"label\":\"Secret review\",\"screen\":{\"extension\":\"assurance\",\"screen\":\"r\",\"context\":"
                    + "{\"namespace\":\"secret\",\"type\":\"architectures\",\"id\":\"1\",\"version\":\"1.0.0\"}}}",
            "{\"label\":\"Partial context\",\"screen\":{\"extension\":\"assurance\",\"screen\":\"r\",\"context\":{\"namespace\":\"finos\",\"type\":\"architectures\"}}}",
            "{\"label\":\"Secret record\",\"screen\":{\"extension\":\"assurance\",\"screen\":\"r\",\"context\":{\"namespace\":\"secret\"}}}",
            "{\"label\":\"Context param\",\"screen\":{\"extension\":\"assurance\",\"screen\":\"r\",\"params\":{\"namespace\":\"secret\"}}}",
            "{\"label\":\"Dot segment\",\"hub\":{\"namespace\":\"finos\",\"type\":\"..\",\"id\":\"7\",\"version\":\"1.0.0\"}}",
            "{\"label\":\"Duplicate\",\"hub\":{\"namespace\":\"finos\",\"namespace\":\"secret\",\"type\":\"architectures\",\"id\":\"1\",\"version\":\"1.0.0\"}}",
            "{\"label\":\"Trailing\",\"href\":\"https://a.example.com\"} {\"label\":\"x\"}",
            "{\"label\":\"Extra\",\"href\":\"https://a.example.com\",\"note\":\"x\"}",
            "{\"label\":\"Script\",\"href\":\"javascript:alert(1)\"}",
            "{\"label\":\"Both\",\"href\":\"https://a.example.com\",\"hub\":{\"namespace\":\"finos\"}}",
            "{\"label\":\"None\"}",
            "{\"label\":\" \",\"href\":\"https://a.example.com\"}",
            "{\"href\":\"https://a.example.com\"}",
            "{\"label\":\"Bad namespace\",\"hub\":{\"namespace\":\"fin_os\"}}",
            "{\"label\":\"No extension\",\"screen\":{\"screen\":\"r\"}}",
            "{\"label\":\"No screen\",\"screen\":{\"extension\":\"assurance\"}}",
            "not json"
    })
    void leave_out_a_citation_that_the_caller_cannot_open_or_that_is_not_valid(String data) {
        assertThat(chat.events(alice).test(new ExtensionEventStream.Event("citation", data)), is(false));
    }

    @Test
    void leave_out_a_citation_with_a_label_longer_than_the_chat_shows() {
        String citation = "{\"label\":\"%s\",\"href\":\"https://a.example.com\"}";
        Predicate<ExtensionEventStream.Event> filter = chat.events(alice);

        assertThat(filter.test(new ExtensionEventStream.Event("citation", citation.formatted("x".repeat(ExtensionChat.MAX_LABEL_CHARS)))), is(true));
        assertThat(filter.test(new ExtensionEventStream.Event("citation", citation.formatted("x".repeat(ExtensionChat.MAX_LABEL_CHARS + 1)))), is(false));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"suggestions\":[\"What does this architecture do?\"]}",
            "{\"suggestions\":[\"a\",\"b\",\"c\",\"d\"]}"
    })
    void pass_on_suggestions_within_the_limits(String data) {
        assertThat(chat.events(alice).test(new ExtensionEventStream.Event("suggestions", data)), is(true));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"suggestions\":[]}",
            "{\"suggestions\":[\"a\",\"b\",\"c\",\"d\",\"e\"]}",
            "{\"suggestions\":[\" \"]}",
            "{\"suggestions\":[1]}",
            "{\"suggestions\":[\"a\\u0007\"]}",
            "{\"suggestions\":\"a\"}",
            "{\"suggestions\":[\"a\"],\"suggestions\":[\"b\"]}",
            "{\"suggestions\":[\"a\"]} {}",
            "{}",
            "not json"
    })
    void leave_out_suggestions_that_are_not_valid(String data) {
        assertThat(chat.events(alice).test(new ExtensionEventStream.Event("suggestions", data)), is(false));
    }

    @Test
    void count_the_characters_of_a_suggestion_in_code_points() {
        String suggestions = "{\"suggestions\":[\"%s\"]}";
        Predicate<ExtensionEventStream.Event> filter = chat.events(alice);

        assertThat(filter.test(new ExtensionEventStream.Event("suggestions",
                suggestions.formatted("\uD834\uDD1E".repeat(ExtensionChat.MAX_SUGGESTION_CHARS)))), is(true));
        assertThat(filter.test(new ExtensionEventStream.Event("suggestions",
                suggestions.formatted("x".repeat(ExtensionChat.MAX_SUGGESTION_CHARS + 1)))), is(false));
    }

    @Test
    void pass_on_a_status_within_the_limits() {
        Predicate<ExtensionEventStream.Event> filter = chat.events(alice);

        assertThat(filter.test(new ExtensionEventStream.Event("status", "{\"text\":\"Reading the payments pattern\"}")), is(true));
        assertThat(filter.test(new ExtensionEventStream.Event("status",
                "{\"text\":\"%s\"}".formatted("\uD834\uDD1E".repeat(ExtensionChat.MAX_STATUS_CHARS)))), is(true));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"text\":\"\"}",
            "{\"text\":\" \"}",
            "{\"text\":\"Reading\\nthe pattern\"}",
            "{\"text\":1}",
            "{\"text\":[\"a\"]}",
            "{\"text\":\"a\"} {}",
            "{}",
            "\"a\"",
            "not json"
    })
    void leave_out_a_status_that_is_not_valid(String data) {
        assertThat(chat.events(alice).test(new ExtensionEventStream.Event("status", data)), is(false));
    }

    @Test
    void leave_out_a_status_longer_than_its_limit() {
        String status = "{\"text\":\"%s\"}".formatted("x".repeat(ExtensionChat.MAX_STATUS_CHARS + 1));
        assertThat(chat.events(alice).test(new ExtensionEventStream.Event("status", status)), is(false));
    }

    @Test
    void pass_on_a_proposal_event_only_when_it_is_a_proposal() {
        var filter = chat.events(alice);
        assertThat(filter.test(new ExtensionEventStream.Event("proposal",
                "{\"label\":\"Draft\",\"resourceType\":\"architectures\",\"target\":{\"namespace\":\"finos\"},\"document\":{\"nodes\":[]}}")), is(true));
        assertThat(filter.test(new ExtensionEventStream.Event("proposal",
                "{\"label\":\"\",\"resourceType\":\"architectures\",\"document\":{}}")), is(false));
        assertThat(filter.test(new ExtensionEventStream.Event("proposal",
                "{\"label\":\"Draft\",\"resourceType\":\"architectures\",\"document\":{}} {}")), is(false));
    }

    @Test
    void pass_on_every_other_event() {
        Predicate<ExtensionEventStream.Event> filter = chat.events(alice);

        assertThat(filter.test(new ExtensionEventStream.Event("delta", "not checked")), is(true));
        assertThat(filter.test(new ExtensionEventStream.Event("done", "{}")), is(true));
    }

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final ChatAttachments PNG_OR_PDF = new ChatAttachments(List.of("image/png", "application/pdf"), 20, 2);
    private static final JsonObject PNG = new JsonObject().put("name", "diagram.png").put("type", "image/png").put("size", 8)
            .put("content", "iVBORw0KGgo=");

    private static JsonObject question(String content, JsonArray attachments) {
        return new JsonObject().put("role", "user").put("content", content).put("attachments", attachments);
    }

    private static JsonObject withAttachments(JsonArray history, JsonArray last) {
        JsonArray messages = new JsonArray();
        if (history != null) {
            messages.add(question("Explain this diagram", history)).add(new JsonObject().put("role", "assistant").put("content", "It is a platform"));
        }
        return message().put("messages", messages.add(question("Compare it with the ledger", last)));
    }

    private ExtensionProxyException attachmentRefusal(ChatAttachments attachments, JsonObject request) {
        return assertThrows(ExtensionProxyException.class, () -> chat.body(alice, request.encode().getBytes(StandardCharsets.UTF_8),
                false, null, 4096, attachments, shared -> { }, files -> { }));
    }

    @Test
    void apply_the_shared_attachment_cases() throws IOException {
        JsonNode cases = JSON.readTree(Files.readString(Path.of("src/test/resources/extensions-test/chat-attachments.json")));
        ChatAttachments attachments = JSON.treeToValue(cases.get("attachments"), ChatAttachments.class);
        for (JsonNode test : cases.get("cases")) {
            JsonNode expected = test.get("error");
            assertThat(test.get("name").asText(), ExtensionFormFiles.attachmentError(attachments, test.get("file")),
                    equalTo(expected.isNull() ? null : expected.asText()));
        }
        JsonArray three = new JsonArray().add(PNG).add(PNG).add(PNG);
        assertThat(attachmentRefusal(attachments, withAttachments(null, three)).getMessage(), equalTo(cases.get("tooMany").asText()));
    }

    @Test
    void send_the_files_of_the_last_message_and_the_names_of_earlier_files_and_audit_only_their_types_and_sizes() {
        JsonObject earlier = new JsonObject().put("name", "slide.pdf").put("type", "application/pdf").put("size", 8);
        JsonObject request = withAttachments(new JsonArray().add(earlier), new JsonArray().add(PNG));
        AtomicReference<String> audit = new AtomicReference<>("not set");

        JsonObject body = new JsonObject(new String(chat.body(alice, request.encode().getBytes(StandardCharsets.UTF_8), false,
                null, 4096, PNG_OR_PDF, shared -> { }, audit::set), StandardCharsets.UTF_8));

        assertThat(body.getJsonArray("messages"), equalTo(request.getJsonArray("messages")));
        assertThat(audit.get(), equalTo("attachment:image/png:8"));
    }

    @Test
    void give_hub_data_only_the_bytes_that_the_attachments_leave() {
        List<Integer> left = new ArrayList<>();
        org.mockito.Mockito.doAnswer(call -> left.add(call.getArgument(5)))
                .when(hubData).add(any(), any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyInt());
        JsonObject namespace = new JsonObject().put("namespace", "finos");
        JsonObject withFile = withAttachments(null, new JsonArray().add(PNG)).put("context", namespace);
        JsonObject withoutFile = withAttachments(null, new JsonArray()).put("context", namespace);

        for (JsonObject request : List.of(withoutFile, withFile)) {
            chat.body(alice, request.encode().getBytes(StandardCharsets.UTF_8), false, List.of("patterns"), 4096,
                    PNG_OR_PDF, shared -> { }, files -> { });
        }

        int fileBytes = (",\"attachments\":[" + PNG.encode() + "]").getBytes(StandardCharsets.UTF_8).length;
        assertThat(left.get(0) - left.get(1), is(fileBytes));
    }

    @Test
    void audit_no_files_for_a_message_with_no_attachments() {
        AtomicReference<String> audit = new AtomicReference<>("not set");

        chat.body(alice, message().encode().getBytes(StandardCharsets.UTF_8), false, null, 4096, PNG_OR_PDF, shared -> { }, audit::set);

        assertThat(audit.get(), nullValue());
    }

    @Test
    void refuse_attachments_that_break_the_chat_rules() {
        JsonObject withContent = PNG.copy();
        // An earlier message names its files only: the content went with that message.
        assertThat(attachmentRefusal(PNG_OR_PDF, withAttachments(new JsonArray().add(withContent), new JsonArray())).getMessage(),
                equalTo("Attachment 1: The file cannot be read. Choose it again."));
        JsonObject earlierText = new JsonObject().put("name", "notes.txt").put("type", "text/plain").put("size", 5);
        assertThat(attachmentRefusal(PNG_OR_PDF, withAttachments(new JsonArray().add(earlierText), new JsonArray())).getMessage(),
                equalTo("Attachment 1: Choose a PNG or PDF file."));
        JsonObject earlierLarge = new JsonObject().put("name", "big.png").put("type", "image/png").put("size", 21);
        assertThat(attachmentRefusal(PNG_OR_PDF, withAttachments(new JsonArray().add(earlierLarge), new JsonArray())).getMessage(),
                equalTo("Attachment 1: Choose a file of at most 20 bytes."));
        JsonObject earlierName = new JsonObject().put("name", "a/b.png").put("type", "image/png").put("size", 8);
        assertThat(attachmentRefusal(PNG_OR_PDF, withAttachments(new JsonArray().add(earlierName), new JsonArray())).status(), is(400));
        JsonObject bad = PNG.copy().put("type", "application/pdf");
        assertThat(attachmentRefusal(PNG_OR_PDF, withAttachments(null, new JsonArray().add(PNG).add(bad))).getMessage(),
                equalTo("Attachment 2: Choose a PNG or PDF file."));
        assertThat(attachmentRefusal(null, withAttachments(null, new JsonArray().add(PNG))).getMessage(),
                equalTo("This chat takes no attachments"));
        assertThat(attachmentRefusal(new ChatAttachments(List.of("image/png"), 20, 1),
                withAttachments(null, new JsonArray().add(PNG).add(PNG))).getMessage(), equalTo("Attach at most 1 file."));
        JsonObject fromAssistant = message();
        fromAssistant.getJsonArray("messages").getJsonObject(1).put("attachments", new JsonArray().add(PNG));
        assertThat(attachmentRefusal(PNG_OR_PDF, fromAssistant).status(), is(400));
        assertThat(attachmentRefusal(PNG_OR_PDF, message().put("messages", new JsonArray().add(new JsonObject().put("role", "user")
                .put("content", "x").put("attachments", PNG)))).status(), is(400));
    }
}
