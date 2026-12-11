package org.finos.calm.extensions;

import com.fasterxml.jackson.core.StreamReadFeature;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectReader;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.TextNode;
import io.quarkus.security.identity.SecurityIdentity;
import io.vertx.core.json.DecodeException;
import io.vertx.core.json.Json;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.finos.calm.domain.extensions.ExtensionManifest.ChatAttachments;
import org.finos.calm.resources.ResourceValidationConstants;
import org.finos.calm.security.CalmHubPermissionChecker;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;
import java.util.function.Predicate;
import java.util.regex.Pattern;

/**
 * The chat contract of hubApi 0. Hub checks each message before it goes to the chat route, and builds the body that the
 * extension gets, so the extension can trust the context in it. Hub passes back a citation only when the caller can open
 * it, with the check that Hub does for the page that the citation names. A user message can carry attachments, with the
 * checks of {@link ExtensionFormFiles}: the last message with the content of each file, earlier ones with only the name,
 * type and size.
 */
final class ExtensionChat {

    static final int MAX_MESSAGES = 100;
    static final int MAX_MESSAGE_CHARS = 16_000;
    static final int MAX_ELEMENT_CHARS = 256;
    /** The longest citation label that the chat shows. */
    static final int MAX_LABEL_CHARS = 200;
    /** The limits of a {@code suggestions} event, the same as those of the {@code suggestions} of a chat entry. */
    static final int MAX_SUGGESTIONS = 4;
    static final int MAX_SUGGESTION_CHARS = 200;
    /** The longest text of a {@code status} event. */
    static final int MAX_STATUS_CHARS = 200;
    private static final Pattern ID = Pattern.compile("^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$");
    private static final Pattern NAMESPACE = Pattern.compile(ResourceValidationConstants.NAMESPACE_REGEX);
    private static final Pattern VERSION = Pattern.compile(ResourceValidationConstants.SNAPSHOT_VERSION_OR_SHA_REGEX);
    private static final Pattern RESOURCE_ID = Pattern.compile("^(?:\\d{1,9}|[a-zA-Z][a-zA-Z0-9]*(?:-[a-zA-Z0-9]+)*)$");
    private static final Pattern CONTROL = Pattern.compile("\\p{Cc}");
    private static final Set<String> ROLES = Set.of("user", "assistant");
    /** The resource types whose document Hub can send. */
    private static final Set<String> RESOURCE_TYPES = Set.of("architectures", "patterns");
    /** The events that end a chat reply. Hub then ends the stream, so an old reply cannot reach a later attempt. */
    static final Set<String> TERMINAL_EVENTS = Set.of("done", "error");
    // Hub passes on the event data as it came, so the data that Hub checks must be the data that the browser reads.
    private static final ObjectReader EVENT_READER = JsonMapper.builder()
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build()
            .reader();
    private static final ObjectMapper FILE_READER = new ObjectMapper();

    /** The bytes of {@code ,"hubData":} in the chat body. */
    private static final int HUB_DATA_KEY_BYTES = 12;
    private static final String CONTEXT_MESSAGE = "The chat context must name a namespace, and for a resource also its "
            + "resourceType (architectures or patterns), resourceId and version";

    /**
     * The namespace or the resource version that a chat message shares, as Hub checked it. The audit entry names it. A
     * namespace alone has no resource type, id or version.
     */
    record Context(String namespace, String resourceType, String resourceId, String version) {}

    private final CalmHubPermissionChecker permissions;
    private final ExtensionHubData hubData;

    ExtensionChat(CalmHubPermissionChecker permissions, ExtensionHubData hubData) {
        this.permissions = permissions;
        this.hubData = hubData;
    }

    /**
     * The body for the chat route: the conversation and message ids, the messages and, only when the caller shared one,
     * the context: a namespace, or a resource version with its document. Hub reads the document and the {@code hubData}
     * of the route for the namespace of the context, with the caller's read scope. Hub gives {@code shared} the context
     * as soon as it is valid, before the read check, so that a refusal names it too. When the entry {@code opens}
     * conversations, a request with no messages and a context asks the route for the opening.
     */
    byte[] body(SecurityIdentity identity, byte[] request, boolean opens, List<String> hubDataValues, int maxBytes,
                Consumer<Context> shared) {
        return body(identity, request, opens, hubDataValues, maxBytes, null, shared, files -> { });
    }

    /**
     * As {@link #body(SecurityIdentity, byte[], boolean, List, int, Consumer)}, for an entry that takes
     * {@code attachments}, or null for one that takes none. {@code files} gets the audit summary of the files that the
     * last message sends, or null. Hub builds the messages, with their files, before {@code hubData}, so the hubData
     * lists get only the bytes that the attachments leave.
     */
    byte[] body(SecurityIdentity identity, byte[] request, boolean opens, List<String> hubDataValues, int maxBytes,
                ChatAttachments attachments, Consumer<Context> shared, Consumer<String> files) {
        JsonObject in = parse(new String(request, StandardCharsets.UTF_8));
        String conversationId = in.getValue("conversationId") instanceof String s && ID.matcher(s).matches() ? s : null;
        String messageId = in.getValue("messageId") instanceof String s && ID.matcher(s).matches() ? s : null;
        if (conversationId == null || messageId == null) {
            throw new ExtensionProxyException(400, "The chat message needs a conversationId and a messageId");
        }
        Object context = in.getValue("context");
        boolean opening = opens && context != null && in.getValue("messages") instanceof JsonArray list && list.isEmpty();
        List<JsonNode> sent = new ArrayList<>();
        JsonObject out = new JsonObject()
                .put("hubApi", 0)
                .put("conversationId", conversationId)
                .put("messageId", messageId)
                .put("messages", opening ? new JsonArray() : messages(in.getValue("messages"), attachments, sent));
        files.accept(ExtensionFormFiles.auditSummary(sent));
        if (context != null) {
            JsonObject checked = context(identity, context, shared);
            out.put("context", checked);
            if (hubDataValues != null) {
                // The context already holds the document, so hubData does not send it again.
                JsonObject data = new JsonObject();
                int left = maxBytes - out.encode().getBytes(StandardCharsets.UTF_8).length - HUB_DATA_KEY_BYTES;
                hubData.add(identity, hubDataValues, checked.getString("namespace"), checked.getJsonObject("document"), data,
                        left);
                out.put("hubData", data);
            }
        }
        return out.encode().getBytes(StandardCharsets.UTF_8);
    }

    private static JsonObject parse(String text) {
        try {
            return new JsonObject(text);
        } catch (DecodeException | ClassCastException e) {
            throw new ExtensionProxyException(400, "The chat message must be a JSON object");
        }
    }

    private static JsonArray messages(Object value, ChatAttachments attachments, List<JsonNode> sent) {
        if (!(value instanceof JsonArray messages) || messages.isEmpty() || messages.size() > MAX_MESSAGES) {
            throw new ExtensionProxyException(400, "The chat message needs 1 to " + MAX_MESSAGES + " messages");
        }
        JsonArray out = new JsonArray();
        for (Object item : messages) {
            if (!(item instanceof JsonObject message) || !(message.getValue("role") instanceof String role)
                    || !ROLES.contains(role) || !(message.getValue("content") instanceof String content)
                    || content.isBlank() || content.length() > MAX_MESSAGE_CHARS) {
                throw new ExtensionProxyException(400, "Each chat message needs a role of user or assistant, and content "
                        + "of 1 to " + MAX_MESSAGE_CHARS + " characters");
            }
            JsonObject checked = new JsonObject().put("role", role).put("content", content);
            Object files = message.getValue("attachments");
            if (files != null) {
                boolean last = out.size() == messages.size() - 1;
                JsonArray checkedFiles = attachments(files, role, last, attachments, sent);
                if (!checkedFiles.isEmpty()) {
                    checked.put("attachments", checkedFiles);
                }
            }
            out.add(checked);
        }
        if (!"user".equals(out.getJsonObject(out.size() - 1).getString("role"))) {
            throw new ExtensionProxyException(400, "The last chat message must be from the user");
        }
        return out;
    }

    /**
     * The checked attachments of one message. Only the last message sends the content of its files; earlier messages
     * name each file with its name, type and size, as the UI sent it with that message. {@code sent} gets the files of
     * the last message, for the audit entry.
     */
    private static JsonArray attachments(Object value, String role, boolean last, ChatAttachments attachments,
                                         List<JsonNode> sent) {
        if (attachments == null) {
            throw new ExtensionProxyException(400, "This chat takes no attachments");
        }
        if (!"user".equals(role) || !(value instanceof JsonArray files)) {
            throw new ExtensionProxyException(400, "Only a user message can have attachments, as a list");
        }
        if (files.size() > attachments.max()) {
            throw new ExtensionProxyException(400, "Attach at most " + attachments.max()
                    + (attachments.max() == 1 ? " file." : " files."));
        }
        JsonArray out = new JsonArray();
        for (int i = 0; i < files.size(); i++) {
            JsonNode file = fileNode(files.getValue(i));
            String error = last ? ExtensionFormFiles.attachmentError(attachments, file)
                    : ExtensionFormFiles.sentAttachmentError(attachments, file);
            if (error != null) {
                throw new ExtensionProxyException(400, "Attachment " + (i + 1) + ": " + error);
            }
            if (last) {
                sent.add(file);
            }
            out.add(files.getValue(i));
        }
        return out;
    }

    private static JsonNode fileNode(Object value) {
        try {
            return FILE_READER.readTree(Json.encode(value));
        } catch (IOException e) {
            throw new ExtensionProxyException(400, "Attachment cannot be read");
        }
    }

    private JsonObject context(SecurityIdentity identity, Object value, Consumer<Context> shared) {
        if (!(value instanceof JsonObject context)
                || !(context.getValue("namespace") instanceof String namespace) || !NAMESPACE.matcher(namespace).matches()) {
            throw new ExtensionProxyException(400, CONTEXT_MESSAGE);
        }
        boolean namespaceOnly = context.getValue("resourceType") == null && context.getValue("resourceId") == null
                && context.getValue("version") == null && context.getValue("selectedElement") == null;
        if (namespaceOnly) {
            shared.accept(new Context(namespace, null, null, null));
            requireRead(identity, namespace);
            return new JsonObject().put("namespace", namespace);
        }
        if (!(context.getValue("resourceType") instanceof String resourceType) || !RESOURCE_TYPES.contains(resourceType)
                || !(context.getValue("resourceId") instanceof String resourceId) || !RESOURCE_ID.matcher(resourceId).matches()
                || !(context.getValue("version") instanceof String version) || !VERSION.matcher(version).matches()) {
            throw new ExtensionProxyException(400, CONTEXT_MESSAGE);
        }
        Object element = context.getValue("selectedElement");
        if (element != null && (!(element instanceof String text) || text.isEmpty() || text.length() > MAX_ELEMENT_CHARS
                || CONTROL.matcher(text).find())) {
            throw new ExtensionProxyException(400, "The selectedElement of the chat context is not valid");
        }
        shared.accept(new Context(namespace, resourceType, resourceId, version));
        requireRead(identity, namespace);
        JsonObject document = hubData.read(namespace, resourceType, resourceId, version)
                .orElseThrow(() -> new ExtensionProxyException(404, "There is no such resource version"));
        JsonObject out = new JsonObject()
                .put("namespace", namespace)
                .put("resourceType", resourceType)
                .put("resourceId", resourceId)
                .put("version", version);
        if (element != null) {
            out.put("selectedElement", element);
        }
        return out.put("document", document);
    }

    /** The same check as the page of the namespace or the resource, so a shared context never names what the caller cannot read. */
    private void requireRead(SecurityIdentity identity, String namespace) {
        if (!permissions.canRead(identity, namespace)) {
            throw new ExtensionProxyException(403, "You do not have read access to the namespace that you shared");
        }
    }

    /**
     * Passes every event except a citation that is not valid or that names a namespace the caller cannot read, a
     * suggestions or status event that breaks its limits, and a proposal event that is not a proposal (#4048).
     */
    Predicate<ExtensionEventStream.Event> events(SecurityIdentity identity) {
        return event -> switch (event.name()) {
            case "citation" -> canOpen(identity, event.data());
            case "suggestions" -> isSuggestions(event.data());
            case "status" -> read(event.data()) instanceof JsonNode status && isLine(status.get("text"), MAX_STATUS_CHARS);
            case "proposal" -> ExtensionProposals.isProposal(read(event.data()));
            default -> true;
        };
    }

    private static JsonNode read(String data) {
        try {
            return EVENT_READER.readTree(data);
        } catch (IOException e) {
            return null;
        }
    }

    /** {@code {"suggestions": [...]}}: 1 to 4 replies that the user can send, each of 1 to 200 characters. */
    private static boolean isSuggestions(String data) {
        JsonNode event = read(data);
        if (event == null || !(event.get("suggestions") instanceof ArrayNode suggestions) || suggestions.isEmpty()
                || suggestions.size() > MAX_SUGGESTIONS) {
            return false;
        }
        for (JsonNode suggestion : suggestions) {
            if (!isLine(suggestion, MAX_SUGGESTION_CHARS)) {
                return false;
            }
        }
        return true;
    }

    /** Text of 1 to {@code max} characters that is not blank and has no control character. */
    private static boolean isLine(JsonNode node, int max) {
        return node instanceof TextNode text && !text.asText().isBlank() && !CONTROL.matcher(text.asText()).find()
                && text.asText().codePointCount(0, text.asText().length()) <= max;
    }

    private boolean canOpen(SecurityIdentity identity, String data) {
        JsonNode citation = read(data);
        if (citation == null || !(citation.get("label") instanceof TextNode label) || label.asText().isBlank()
                || label.asText().length() > MAX_LABEL_CHARS) {
            return false;
        }
        // The same READ check as the page that the citation opens.
        return ExtensionDestinations.link(citation)
                .map(namespaces -> namespaces.stream().allMatch(namespace -> permissions.canRead(identity, namespace)))
                .orElse(false);
    }
}
