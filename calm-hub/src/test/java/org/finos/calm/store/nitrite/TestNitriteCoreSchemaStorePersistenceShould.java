package org.finos.calm.store.nitrite;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.IntFunction;
import java.util.stream.Stream;

import org.dizitart.no2.Nitrite;
import org.dizitart.no2.mvstore.MVStoreModule;
import org.finos.calm.domain.exception.SchemaVersionExistsException;
import org.finos.calm.domain.exception.SchemaVersionRefusedException;
import org.junit.jupiter.api.Named;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

// An in-memory store never serializes, so only a reopened file shows what NitriteDB can read back.
class TestNitriteCoreSchemaStorePersistenceShould {

    private static final String VERSION = "2026-10";

    @TempDir
    Path dataDirectory;

    @ParameterizedTest
    @MethodSource("schemasOfDepth")
    void keep_a_schema_version_that_is_100_levels_deep_after_the_database_file_is_reopened(IntFunction<Map<String, Object>> schemasOfDepth) throws SchemaVersionExistsException {
        assertKeptAfterReopen(schemasOfDepth.apply(100));
    }

    @Test
    void keep_a_shallow_schema_version_whose_key_has_many_dots() throws SchemaVersionExistsException {
        assertKeptAfterReopen(map("calm.json", map("a" + ".a".repeat(5000), 1)));
    }

    @ParameterizedTest
    @MethodSource("schemasOfDepth")
    void refuse_a_schema_version_that_is_101_levels_deep_and_keep_the_others(IntFunction<Map<String, Object>> schemasOfDepth) throws SchemaVersionExistsException {
        Path dbFile = dataDirectory.resolve("schemas.db");
        Map<String, Object> shallow = map("calm.json", map("type", "object"));

        try (Nitrite db = open(dbFile)) {
            NitriteCoreSchemaStore store = new NitriteCoreSchemaStore(db);
            assertThrows(SchemaVersionRefusedException.class,
                    () -> store.createSchemaVersion("refused", schemasOfDepth.apply(101)));
            store.createSchemaVersion(VERSION, shallow);
        }

        try (Nitrite db = open(dbFile)) {
            NitriteCoreSchemaStore store = new NitriteCoreSchemaStore(db);
            assertThat(store.getVersions(), is(List.of(VERSION)));
            assertThat(store.getSchemasForVersion(VERSION), is(shallow));
        }
    }

    @Test
    void create_a_schema_version_once_when_requests_arrive_at_the_same_time() throws Exception {
        int requests = 8;
        CyclicBarrier start = new CyclicBarrier(requests);
        ExecutorService executor = Executors.newFixedThreadPool(requests);
        try (Nitrite db = open(dataDirectory.resolve("schemas.db"))) {
            NitriteCoreSchemaStore store = new NitriteCoreSchemaStore(db);
            List<Callable<Boolean>> creates = new ArrayList<>();
            for (int i = 0; i < requests; i++) {
                Map<String, Object> schemas = map("calm.json", map("request", i));
                creates.add(() -> {
                    start.await();
                    try {
                        store.createSchemaVersion(VERSION, schemas);
                        return true;
                    } catch (SchemaVersionExistsException e) {
                        return false;
                    }
                });
            }

            List<Integer> created = new ArrayList<>();
            List<Future<Boolean>> results = executor.invokeAll(creates);
            for (int i = 0; i < requests; i++) {
                if (results.get(i).get()) {
                    created.add(i);
                }
            }

            assertThat(created.size(), is(1));
            assertThat(store.getVersions(), is(List.of(VERSION)));
            assertThat(store.getSchemasForVersion(VERSION), is(map("calm.json", map("request", created.get(0)))));
        } finally {
            executor.shutdownNow();
        }
    }

    private void assertKeptAfterReopen(Map<String, Object> schemas) throws SchemaVersionExistsException {
        Path dbFile = dataDirectory.resolve("schemas.db");
        try (Nitrite db = open(dbFile)) {
            new NitriteCoreSchemaStore(db).createSchemaVersion(VERSION, schemas);
        }

        try (Nitrite db = open(dbFile)) {
            assertThat(new NitriteCoreSchemaStore(db).getSchemasForVersion(VERSION), is(schemas));
        }
    }

    private static Stream<Named<IntFunction<Map<String, Object>>>> schemasOfDepth() {
        return Stream.of(
                Named.of("nested objects", TestNitriteCoreSchemaStorePersistenceShould::nestedObjects),
                Named.of("nested lists", TestNitriteCoreSchemaStorePersistenceShould::nestedLists),
                Named.of("lists in objects", TestNitriteCoreSchemaStorePersistenceShould::listsInObjects));
    }

    // Deepest scalar sits at `depth`: each wrapping object adds one level.
    private static Map<String, Object> nestedObjects(int depth) {
        Object value = 1;
        for (int i = 0; i < depth; i++) {
            value = map("a", value);
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> schemas = (Map<String, Object>) value;
        return schemas;
    }

    // Deepest scalar sits at `depth`: the single map key is level 1, each nested list adds one more.
    private static Map<String, Object> nestedLists(int depth) {
        Object value = 1;
        for (int i = 0; i < depth - 1; i++) {
            List<Object> list = new ArrayList<>();
            list.add(value);
            value = list;
        }
        return map("a", value);
    }

    // Deepest scalar sits at `depth`: objects and lists take turns, and the outermost value is an object.
    private static Map<String, Object> listsInObjects(int depth) {
        Object value = 1;
        for (int level = depth; level > 1; level--) {
            value = level % 2 == 0 ? new ArrayList<>(List.of(value)) : map("a", value);
        }
        return map("calm.json", value);
    }

    private static Map<String, Object> map(String key, Object value) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put(key, value);
        return map;
    }

    private static Nitrite open(Path dbFile) {
        return Nitrite.builder()
                .loadModule(MVStoreModule.withConfig().filePath(dbFile.toString()).build())
                .openOrCreate();
    }
}
