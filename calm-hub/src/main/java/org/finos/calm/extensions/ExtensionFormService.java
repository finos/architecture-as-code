package org.finos.calm.extensions;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.finos.calm.domain.extensions.ExtensionManifest;
import org.finos.calm.domain.extensions.ExtensionManifest.Form;
import org.finos.calm.domain.extensions.ExtensionManifest.Wizard;
import org.finos.calm.domain.extensions.ExtensionManifest.WizardStep;
import org.finos.calm.resources.ResourceValidationConstants;
import org.finos.calm.security.CalmHubPermissionChecker;

import java.io.IOException;
import java.io.InputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Submits a form (ADR 0013). Hub checks the target and the input against the manifest form, then calls the form route
 * through {@link ExtensionProxyService}, so the scope, read-only, audit, limit and identity rules of the proxy apply.
 * The backend gets {@code {submission, context, input}}: the context is the target that the UI pinned, and the input is
 * only the values that the fields accept. Only this service can call a form route ({@link ExtensionManifest#dedicatedRoutes()}).
 * A wizard step with fields saves in the same way, through the wizard route, and the wizard state route is read here too.
 */
@ApplicationScoped
public class ExtensionFormService {

    private static final ObjectMapper MAPPER = new ObjectMapper()
            .enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private static final Pattern PATH_PARAM = Pattern.compile("\\{([^}]+)}");
    private static final Pattern NAMESPACE = Pattern.compile(ResourceValidationConstants.NAMESPACE_REGEX);
    private static final Pattern CONTROL_CHARACTER = Pattern.compile("[\\x00-\\x1f\\x7f]");
    private static final Set<String> RESOURCE_TYPES = Set.of("architectures", "patterns");
    private static final Set<String> SUBMISSION_FIELDS = Set.of("submission", "context", "input");
    private static final int MAX_CONTEXT_VALUE_LENGTH = 256;
    private static final String BAD_TARGET = "The form target is missing or not valid";

    private final ExtensionRegistry registry;
    private final ExtensionProxyService proxy;
    private final CalmHubPermissionChecker permissions;

    @Inject
    public ExtensionFormService(ExtensionRegistry registry, ExtensionProxyService proxy, CalmHubPermissionChecker permissions) {
        this.registry = registry;
        this.proxy = proxy;
        this.permissions = permissions;
    }

    /** Throws {@link ExtensionProxyException} when Hub refuses the submission or the backend fails. */
    public ExtensionProxyResponse submit(SecurityIdentity identity, String extensionId, String formId, String contentType,
                                         String acceptLanguage, String sourceIp, InputStream body) {
        RegisteredExtension extension = extension(extensionId);
        // The full manifest, not the read-only view, so a write form on a read-only Hub gets the proxy's 405.
        Form form = extension.manifest().form(formId)
                .orElseThrow(() -> new ExtensionProxyException(404, "The extension has no such form"));
        return send(identity, extension, form, null, contentType, acceptLanguage, sourceIp, body);
    }

    /**
     * Saves the fields of one wizard step through the wizard route, with the rules of a form. The backend also gets
     * {@code step}. A step with {@code forms} has no fields to save: its forms save through the form endpoint.
     */
    public ExtensionProxyResponse saveStep(SecurityIdentity identity, String extensionId, String wizardId, String stepId,
                                           String contentType, String acceptLanguage, String sourceIp, InputStream body) {
        RegisteredExtension extension = extension(extensionId);
        Wizard wizard = wizard(extension, wizardId);
        WizardStep step = wizard.step(stepId).filter(s -> s.fields() != null)
                .orElseThrow(() -> new ExtensionProxyException(404, "The wizard has no such step with fields"));
        return send(identity, extension, ExtensionWizards.stepForm(wizard, step), step.id(), contentType, acceptLanguage,
                sourceIp, body);
    }

    /**
     * Reads the progress of a wizard from its state route, for the target in {@code context}. The route gets the target
     * in its path and query, as a designer tab does, and Hub passes on only the parts of the reply that the UI reads.
     */
    public ExtensionProxyResponse readState(SecurityIdentity identity, String extensionId, String wizardId,
                                            Map<String, String> context, String acceptLanguage, String sourceIp) {
        RegisteredExtension extension = extension(extensionId);
        Wizard wizard = wizard(extension, wizardId);
        ExtensionManifest.Route route = route(extension, wizard.state());
        ObjectNode given = JsonNodeFactory.instance.objectNode();
        context.forEach(given::put);
        Map<String, String> target = target(wizard.target(), given);
        String query = target.entrySet().stream()
                .map(e -> URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8) + "="
                        + URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8))
                .collect(Collectors.joining("&"));
        ExtensionProxyRequest request = new ExtensionProxyRequest(extensionId, route.method(), path(route.path(), target),
                query.isEmpty() ? null : query, null, "application/json", acceptLanguage, null, null, sourceIp, null);
        return ExtensionWizards.checkedState(wizard, proxy.callDedicated(identity, request, route.id(), null));
    }

    private RegisteredExtension extension(String extensionId) {
        return registry.find(extensionId)
                .orElseThrow(() -> new ExtensionProxyException(404, "There is no such extension"));
    }

    private static Wizard wizard(RegisteredExtension extension, String wizardId) {
        return extension.manifest().wizard(wizardId)
                .orElseThrow(() -> new ExtensionProxyException(404, "The extension has no such wizard"));
    }

    private static ExtensionManifest.Route route(RegisteredExtension extension, String routeId) {
        // The loader checked that the route is declared.
        return extension.manifest().route(routeId)
                .orElseThrow(() -> new ExtensionProxyException(404, "The extension has no such route"));
    }

    private ExtensionProxyResponse send(SecurityIdentity identity, RegisteredExtension extension, Form form, String stepId,
                                        String contentType, String acceptLanguage, String sourceIp, InputStream body) {
        String extensionId = extension.id();
        ExtensionManifest.Route route = route(extension, form.route());
        if (!ExtensionProxyService.isJson(contentType)) {
            throw new ExtensionProxyException(415, "The request must be JSON");
        }
        JsonNode submission = read(body, extension.limits().maxRequestBytes());
        for (Iterator<String> names = submission.fieldNames(); names.hasNext(); ) {
            if (!SUBMISSION_FIELDS.contains(names.next())) {
                throw new ExtensionProxyException(400, "The request has a field that a form submission does not have");
            }
        }
        String submissionId = submissionId(submission.get("submission"));
        Map<String, String> target = target(form.target(), submission.get("context"));
        String path = path(route.path(), target);

        ExtensionProxyRequest request = new ExtensionProxyRequest(extensionId, route.method(), path, null,
                "application/json", "application/json", acceptLanguage, null, null, sourceIp, null);
        // The proxy builds the body after its scope check, so a caller with no scope learns nothing from the input check.
        AtomicReference<String> files = new AtomicReference<>();
        ExtensionProxyResponse reply = proxy.callDedicated(identity, request, route.id(),
                () -> body(form, submissionId, stepId, target, submission.get("input"), files::set), files::get);
        return withCheckedNext(identity, reply);
    }

    /**
     * A {@code 2xx} JSON reply can name the next page in {@code next}, a link. Hub drops a link that is not valid, or
     * that names a namespace that the caller cannot read, as it does for a search result. It also drops a
     * {@code proposal} that does not have the shape of one (#4048). It checks any body that is a
     * JSON object, whatever its content type, because the browser parses JSON under {@code text/plain} too.
     */
    private ExtensionProxyResponse withCheckedNext(SecurityIdentity identity, ExtensionProxyResponse reply) {
        if (reply.status() < 200 || reply.status() > 299) {
            return reply;
        }
        JsonNode body;
        try {
            body = MAPPER.readTree(reply.body());
        } catch (IOException e) {
            return reply;
        }
        if (body == null || !body.isObject() || !(body.has("next") || body.has("proposal"))) {
            return reply;
        }
        boolean changed = false;
        if (body.has("next")) {
            Optional<Set<String>> namespaces = ExtensionDestinations.link(body.get("next"));
            if (namespaces.isEmpty() || !namespaces.get().stream().allMatch(ns -> permissions.canRead(identity, ns))) {
                ((ObjectNode) body).remove("next");
                changed = true;
            }
        }
        // A proposal is checked again when the user reviews it, so Hub drops only one that is not a proposal (#4048).
        if (body.has("proposal") && !ExtensionProposals.isProposal(body.get("proposal"))) {
            ((ObjectNode) body).remove("proposal");
            changed = true;
        }
        if (!changed) {
            return reply;
        }
        try {
            return new ExtensionProxyResponse(reply.status(), reply.headers(), MAPPER.writeValueAsBytes(body));
        } catch (IOException e) {
            throw new ExtensionProxyException(502, "The extension sent a reply that CALM Hub cannot read");
        }
    }

    /** {@code files} gets what the audit entry keeps of the files that Hub sends: never their content. */
    private static byte[] body(Form form, String submissionId, String stepId, Map<String, String> target,
                               JsonNode input, Consumer<String> files) {
        Map<String, String> errors = new LinkedHashMap<>();
        ObjectNode checked = ExtensionForms.checkInput(form, input, errors);
        if (!errors.isEmpty()) {
            throw new ExtensionFormInputException(errors);
        }
        files.accept(ExtensionFormFiles.auditSummary(form, checked));
        ObjectNode sent = JsonNodeFactory.instance.objectNode();
        sent.put("submission", submissionId);
        if (stepId != null) {
            sent.put("step", stepId);
        }
        ObjectNode context = sent.putObject("context");
        target.forEach(context::put);
        sent.set("input", checked);
        try {
            return MAPPER.writeValueAsBytes(sent);
        } catch (IOException e) {
            throw new ExtensionProxyException(400, "The request body cannot be read");
        }
    }

    private static JsonNode read(InputStream body, int maxBytes) {
        try {
            byte[] bytes = body == null ? new byte[0] : body.readNBytes((int) Math.min(Integer.MAX_VALUE - 8L, maxBytes + 1L));
            if (bytes.length > maxBytes) {
                throw new ExtensionProxyException(413, "The request body is too large for this extension");
            }
            JsonNode json = MAPPER.readTree(bytes);
            if (json == null || !json.isObject()) {
                throw new ExtensionProxyException(400, "The request must be a JSON object");
            }
            return json;
        } catch (IOException e) {
            throw new ExtensionProxyException(400, "The request must be a JSON object");
        }
    }

    /** A UUID that the UI keeps across a retry with the same target and input, so a backend can find a duplicate. */
    private static String submissionId(JsonNode value) {
        if (value != null && value.isTextual()) {
            try {
                String id = value.asText();
                if (UUID.fromString(id).toString().equals(id)) {
                    return id;
                }
            } catch (IllegalArgumentException e) {
                // Refused below.
            }
        }
        throw new ExtensionProxyException(400, "The submission must be a UUID in lower case");
    }

    /**
     * The context of the form target. Hub takes only the names that the target gives, and derives {@code resource},
     * so that a caller cannot send a context that disagrees with itself.
     */
    private static Map<String, String> target(String targetType, JsonNode context) {
        List<String> names = ExtensionForms.TARGET_PARAMS.get(targetType);
        Map<String, String> target = new LinkedHashMap<>();
        if (context == null || context.isNull()) {
            context = JsonNodeFactory.instance.objectNode();
        }
        if (!context.isObject()) {
            throw new ExtensionProxyException(400, BAD_TARGET);
        }
        boolean resourceTarget = !names.isEmpty();
        for (Iterator<Map.Entry<String, JsonNode>> fields = context.fields(); fields.hasNext(); ) {
            Map.Entry<String, JsonNode> field = fields.next();
            String name = field.getKey();
            // A resource target can name a selected node; the UI also sends the resource that it derived.
            boolean known = names.contains(name) || (resourceTarget && (name.equals("selectedElement") || name.equals("resource")));
            if (!known || !field.getValue().isTextual() || !isContextValue(field.getValue().asText())) {
                throw new ExtensionProxyException(400, BAD_TARGET);
            }
        }
        if (!resourceTarget) {
            return target;
        }
        for (String name : names) {
            JsonNode value = context.get(name);
            if (value == null) {
                throw new ExtensionProxyException(400, BAD_TARGET);
            }
            target.put(name, value.asText());
        }
        if (!NAMESPACE.matcher(target.get("namespace")).matches() || !RESOURCE_TYPES.contains(target.get("resourceType"))) {
            throw new ExtensionProxyException(400, BAD_TARGET);
        }
        String resource = target.get("resourceType") + "/" + target.get("resourceId");
        if (context.has("resource") && !context.get("resource").asText().equals(resource)) {
            throw new ExtensionProxyException(400, BAD_TARGET);
        }
        Map<String, String> ordered = new LinkedHashMap<>();
        ordered.put("namespace", target.get("namespace"));
        ordered.put("resource", resource);
        ordered.put("resourceType", target.get("resourceType"));
        ordered.put("resourceId", target.get("resourceId"));
        ordered.put("version", target.get("version"));
        if (context.has("selectedElement")) {
            ordered.put("selectedElement", context.get("selectedElement").asText());
        }
        return ordered;
    }

    private static boolean isContextValue(String value) {
        return !value.isEmpty() && value.length() <= MAX_CONTEXT_VALUE_LENGTH && !CONTROL_CHARACTER.matcher(value).find()
                && value.codePoints().noneMatch(c -> c >= Character.MIN_SURROGATE && c <= Character.MAX_SURROGATE);
    }

    /** Fills the route path from the target, as the UI fills a designer tab path. The proxy checks the result again. */
    private static String path(String template, Map<String, String> target) {
        Matcher matcher = PATH_PARAM.matcher(template);
        StringBuilder path = new StringBuilder();
        while (matcher.find()) {
            String value = target.get(matcher.group(1));
            String encoded = value == null ? null : ExtensionPaths.encodePathValue(value);
            if (encoded == null || value.equals(".") || ExtensionPaths.hasForbiddenPart(encoded)) {
                throw new ExtensionProxyException(400, "The form target cannot fill the path of the form route");
            }
            matcher.appendReplacement(path, Matcher.quoteReplacement(encoded));
        }
        matcher.appendTail(path);
        return path.toString();
    }
}
