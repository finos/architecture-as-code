package org.finos.calm.extensions;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.finos.calm.domain.extensions.ExtensionManifest;
import org.finos.calm.domain.extensions.ExtensionManifest.Form;
import org.finos.calm.domain.extensions.ExtensionManifest.FormField;
import org.finos.calm.domain.extensions.ExtensionManifest.Route;
import org.finos.calm.domain.extensions.ExtensionManifest.Wizard;
import org.finos.calm.domain.extensions.ExtensionManifest.WizardStep;

import java.io.IOException;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The rules of a {@code wizard} contribution: the loader checks a manifest wizard with {@link #check}, and the wizard
 * endpoints check the state reply with {@link #checkedState}. A step with {@code fields} has the rules of a form, so
 * Hub checks it as the form {@link #stepForm}.
 */
public final class ExtensionWizards {

    static final Set<String> STATUSES = Set.of("todo", "done", "blocked");
    static final int MAX_MESSAGE_LENGTH = 1000;
    private static final ObjectMapper MAPPER = new ObjectMapper()
            .enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    private ExtensionWizards() {
    }

    /** The fields of a step as a form that sends to the wizard route with the wizard target. */
    static Form stepForm(Wizard wizard, WizardStep step) {
        return new Form(wizard.id(), step.title(), step.description(), wizard.route(), wizard.target(), null,
                step.fields() == null ? List.of() : step.fields());
    }

    /** Adds a problem for each wizard that the loader must refuse. */
    static void check(ExtensionManifest manifest, List<String> problems) {
        List<Wizard> wizards = manifest.contributes().wizard();
        if (wizards == null) {
            return;
        }
        Set<String> ids = new HashSet<>();
        for (Wizard wizard : wizards) {
            String where = "wizard '" + wizard.id() + "'";
            if (!ids.add(wizard.id())) {
                problems.add(where + " is declared more than once");
            }
            manifest.route(wizard.state()).ifPresentOrElse(route -> {
                if (!"GET".equals(route.method()) || !route.readOnly()) {
                    problems.add(where + " state must name a GET readOnly route, but route '" + route.id() + "' is not one");
                }
                checkPath(where + " state", wizard, route, problems);
            }, () -> problems.add(where + " state names route '" + wizard.state() + "', which is not declared"));
            manifest.route(wizard.route()).ifPresentOrElse(route -> {
                if (!ExtensionForms.BODY_METHODS.contains(route.method())) {
                    problems.add(where + " must name a POST, PUT or PATCH route, but route '" + route.id() + "' is "
                            + route.method());
                }
                if (route.sendsHubData()) {
                    problems.add(where + " names route '" + route.id() + "', which has hubData. Hub would replace the input");
                }
                checkPath(where, wizard, route, problems);
            }, () -> problems.add(where + " names route '" + wizard.route() + "', which is not declared"));
            Set<String> stepIds = new HashSet<>();
            for (WizardStep step : wizard.steps()) {
                String at = where + " step '" + step.id() + "'";
                if (!stepIds.add(step.id())) {
                    problems.add(at + " is declared more than once");
                }
                checkStep(manifest, wizard, step, at, problems);
            }
        }
    }

    private static void checkStep(ExtensionManifest manifest, Wizard wizard, WizardStep step, String where,
                                  List<String> problems) {
        if (step.forms() != null) {
            Set<String> forms = new HashSet<>();
            for (String formId : step.forms()) {
                if (!forms.add(formId)) {
                    problems.add(where + " names form '" + formId + "' more than once");
                } else if (manifest.form(formId).isEmpty()) {
                    problems.add(where + " names form '" + formId + "', which is not declared");
                }
            }
            return;
        }
        Form form = stepForm(wizard, step);
        Set<String> fieldIds = new HashSet<>();
        for (FormField field : form.fields()) {
            String at = where + " field '" + field.id() + "'";
            if (!fieldIds.add(field.id())) {
                problems.add(at + " is declared more than once");
            }
            ExtensionForms.checkField(at, field, problems);
            ExtensionForms.checkOptionsFrom(manifest, form, at, field, problems);
            // Hub sizes the file limits from contributes.form only, so a file step uses a form step.
            if (field.type().equals("file")) {
                problems.add(at + " is a file field. A step takes files only through a form in forms");
            }
        }
    }

    private static void checkPath(String where, Wizard wizard, Route route, List<String> problems) {
        List<String> params = ExtensionForms.TARGET_PARAMS.get(wizard.target());
        for (String param : ExtensionManifestLoader.pathParams(route.path())) {
            if (!params.contains(param)) {
                problems.add(where + " route '" + route.id() + "' has {" + param + "} in its path, which target '"
                        + wizard.target() + "' does not give. It gives " + params);
            }
        }
    }

    /**
     * The state reply with only what the UI reads: a {@code status} (and an optional {@code message}) for each step of
     * the wizard, the {@code values} of the fields of that step, and {@code current} when it names a step. A step with
     * no entry is {@code todo}. A {@code 2xx} reply that is not a state is a 502: the UI cannot draw the progress.
     */
    static ExtensionProxyResponse checkedState(Wizard wizard, ExtensionProxyResponse reply) {
        if (reply.status() < 200 || reply.status() > 299) {
            return reply;
        }
        JsonNode body = null;
        if (ExtensionProxyService.isJson(reply.headers().get("Content-Type"))) {
            try {
                body = MAPPER.readTree(reply.body());
            } catch (IOException e) {
                // Refused below.
            }
        }
        JsonNode given = body == null ? null : body.get("steps");
        if (body == null || !body.isObject() || (given != null && !given.isObject())) {
            throw notState();
        }
        ObjectNode checked = JsonNodeFactory.instance.objectNode();
        ObjectNode steps = checked.putObject("steps");
        for (WizardStep step : wizard.steps()) {
            JsonNode entry = given == null ? null : given.get(step.id());
            if (entry == null) {
                continue;
            }
            String status = entry.isObject() ? entry.path("status").textValue() : null;
            if (status == null || !STATUSES.contains(status)) {
                throw notState();
            }
            ObjectNode out = steps.putObject(step.id());
            out.put("status", status);
            JsonNode message = entry.get("message");
            if (message != null && message.isTextual() && message.asText().length() <= MAX_MESSAGE_LENGTH) {
                out.set("message", message);
            }
            JsonNode values = entry.get("values");
            if (values != null && values.isObject() && step.fields() != null) {
                ObjectNode kept = JsonNodeFactory.instance.objectNode();
                for (FormField field : step.fields()) {
                    JsonNode value = values.get(field.id());
                    if (value != null && isValue(value)) {
                        kept.set(field.id(), value);
                    }
                }
                out.set("values", kept);
            }
        }
        JsonNode current = body.get("current");
        if (current != null && current.isTextual() && wizard.step(current.asText()).isPresent()) {
            checked.set("current", current);
        }
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json");
        headers.put("Cache-Control", reply.headers().getOrDefault("Cache-Control", "private, no-store"));
        try {
            return new ExtensionProxyResponse(reply.status(), headers, MAPPER.writeValueAsBytes(checked));
        } catch (IOException e) {
            throw notState();
        }
    }

    /** A value that a block {@code values} entry can hold. The UI shows a value that its field refuses with its error. */
    private static boolean isValue(JsonNode value) {
        if (value.isTextual() || value.isNumber() || value.isBoolean()) {
            return true;
        }
        return value.isObject() && value.size() == 2 && value.path("value").isTextual() && value.path("label").isTextual()
                && !value.path("label").asText().isBlank();
    }

    private static ExtensionProxyException notState() {
        return new ExtensionProxyException(502, "The extension sent a wizard state that CALM Hub cannot read");
    }
}
