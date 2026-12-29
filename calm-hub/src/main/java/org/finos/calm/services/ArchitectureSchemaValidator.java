package org.finos.calm.services;

import io.quarkus.runtime.annotations.RegisterForReflection;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import io.vertx.json.schema.Draft;
import io.vertx.json.schema.JsonSchema;
import io.vertx.json.schema.JsonSchemaOptions;
import io.vertx.json.schema.OutputFormat;
import io.vertx.json.schema.OutputUnit;
import io.vertx.json.schema.SchemaRepository;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.finos.calm.store.classpath.ClasspathCoreSchemaStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Checks a CALM architecture against the CALM release that its {@code $schema} names, from the meta-schemas bundled
 * under {@code META-INF/calm-schemas/}, so the check needs no network. {@code calm.json} is all of the JSON Schema
 * 2020-12 meta-schema and {@code core.json}. Hub does not bundle the first, which only says that the document is a JSON
 * schema, so it checks the document against {@code core.json}, which holds the CALM rules.
 */
@ApplicationScoped
public class ArchitectureSchemaValidator {

    /** The first errors that a result keeps. The rest are counted. */
    public static final int MAX_ERRORS = 20;
    /**
     * The most JSON values for which a check lists the errors. The validator makes every error before it returns, and
     * a document of many small values that each fail makes a few kilobytes of errors per value. Validity alone is
     * decided with {@link OutputFormat#Flag}, which stops at the first error.
     */
    public static final int MAX_LISTED_VALUES = 5_000;

    private static final String META_SCHEMAS_PATH = "META-INF/calm-schemas/";
    private static final String RELEASE_BASE_URI = "https://calm.finos.org/release/";
    private static final Logger LOG = LoggerFactory.getLogger(ArchitectureSchemaValidator.class);

    private static final JsonSchemaOptions OPTIONS = new JsonSchemaOptions()
            .setDraft(Draft.DRAFT202012)
            .setBaseUri("https://calm.finos.org/")
            .setOutputFormat(OutputFormat.Flag);
    private static final JsonSchemaOptions LIST_ERRORS = new JsonSchemaOptions()
            .setDraft(Draft.DRAFT202012)
            .setBaseUri("https://calm.finos.org/")
            .setOutputFormat(OutputFormat.Basic);

    /** One error: a JSON Pointer to the value that fails, and what is wrong with it. */
    @RegisterForReflection
    public record SchemaError(String location, String error) {}

    /** The errors of one check: the first {@link #MAX_ERRORS}, and how many more there are. */
    public record Result(List<SchemaError> errors, int moreErrors) {
        public boolean valid() {
            return errors.isEmpty();
        }
    }

    private final SchemaRepository repository = SchemaRepository.create(OPTIONS);
    private final Set<String> known = new LinkedHashSet<>();

    @Inject
    public ArchitectureSchemaValidator(ClasspathCoreSchemaStore coreSchemaStore) {
        this(coreSchemaStore.getVersions());
    }

    ArchitectureSchemaValidator(List<String> releases) {
        for (String release : releases) {
            try {
                for (String file : readResource(META_SCHEMAS_PATH + release + "/files.txt").lines().map(String::trim)
                        .filter(line -> !line.isEmpty()).toList()) {
                    JsonObject schema = new JsonObject(readResource(META_SCHEMAS_PATH + release + "/meta/" + file));
                    repository.dereference(schema.getString("$id"), JsonSchema.of(schema));
                }
                repository.validator(coreId(release)).validate(new JsonObject());
                known.add(schemaId(release));
            } catch (RuntimeException e) {
                LOG.warn("Architectures with $schema [{}] cannot be checked: {}", schemaId(release), e.getMessage());
            }
        }
    }

    /** The {@code $schema} values that this Hub can check. */
    public Set<String> knownSchemas() {
        return Set.copyOf(known);
    }

    public Result validate(JsonObject architecture) {
        if (!(architecture.getValue("$schema") instanceof String id) || !known.contains(id)) {
            return new Result(List.of(new SchemaError("/$schema",
                    "$schema must name the meta-schema of a CALM release that this CALM Hub has: "
                            + String.join(", ", known))), 0);
        }
        String core = id.replace("/meta/calm.json", "/meta/core.json");
        if (Boolean.TRUE.equals(repository.validator(core).validate(architecture).getValid())) {
            return new Result(List.of(), 0);
        }
        if (values(architecture, MAX_LISTED_VALUES) > MAX_LISTED_VALUES) {
            return new Result(List.of(new SchemaError("", "The document does not match the CALM schema. It has more than "
                    + MAX_LISTED_VALUES + " values, so CALM Hub does not list the errors")), 0);
        }
        OutputUnit result = repository.validator(core, LIST_ERRORS).validate(architecture);
        if (result.getErrors() == null) {
            return new Result(List.of(new SchemaError("", "The document does not match the CALM schema")), 0);
        }
        List<SchemaError> errors = new ArrayList<>();
        for (OutputUnit error : result.getErrors()) {
            if (errors.size() == MAX_ERRORS) {
                break;
            }
            errors.add(new SchemaError(pointer(error.getInstanceLocation()), error.getError()));
        }
        return new Result(errors, result.getErrors().size() - errors.size());
    }

    private static final Object NULL = new Object();

    /** The number of JSON values in the document, counted up to just past {@code limit}. */
    private static int values(Object value, int limit) {
        java.util.ArrayDeque<Object> pending = new java.util.ArrayDeque<>();
        pending.push(value);
        int count = 0;
        while (!pending.isEmpty() && count <= limit) {
            Object next = pending.pop();
            count++;
            if (next instanceof JsonObject object) {
                object.forEach(entry -> pending.push(java.util.Objects.requireNonNullElse(entry.getValue(), NULL)));
            } else if (next instanceof JsonArray array) {
                array.forEach(item -> pending.push(java.util.Objects.requireNonNullElse(item, NULL)));
            }
        }
        return count;
    }

    private static String schemaId(String release) {
        return RELEASE_BASE_URI + release + "/meta/calm.json";
    }

    private static String coreId(String release) {
        return RELEASE_BASE_URI + release + "/meta/core.json";
    }

    private static String pointer(String instanceLocation) {
        return instanceLocation == null ? "" : instanceLocation.replaceFirst("^#", "");
    }

    private static String readResource(String resource) {
        try (InputStream is = Thread.currentThread().getContextClassLoader().getResourceAsStream(resource)) {
            if (is == null) {
                throw new IllegalStateException(resource + " is not on the classpath");
            }
            return new String(is.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
