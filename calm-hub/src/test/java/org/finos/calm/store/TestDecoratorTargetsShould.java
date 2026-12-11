package org.finos.calm.store;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import java.util.List;
import java.util.stream.Stream;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;

class TestDecoratorTargetsShould {

    static Stream<Arguments> targets() {
        return Stream.of(
                Arguments.of("/api/calm/namespaces/finos/architectures/12/versions/1.0.0",
                        List.of("/api/calm/namespaces/finos/architectures/12/versions/1.0.0",
                                "/api/calm/namespaces/finos/architectures/12")),
                Arguments.of("/calm/namespaces/finos/architectures/1/versions/1-0-0",
                        List.of("/calm/namespaces/finos/architectures/1/versions/1-0-0", "/calm/namespaces/finos/architectures/1")),
                Arguments.of("/api/calm/namespaces/finos/architectures/12",
                        List.of("/api/calm/namespaces/finos/architectures/12")),
                Arguments.of("/api/calm/namespaces/finos/patterns/3/versions/1.0.0",
                        List.of("/api/calm/namespaces/finos/patterns/3/versions/1.0.0")),
                Arguments.of("/api/calm/namespaces/finos/architectures/12/versions/",
                        List.of("/api/calm/namespaces/finos/architectures/12/versions/")),
                Arguments.of("/api/calm/namespaces/finos/architectures/12/versions/1.0.0/extra",
                        List.of("/api/calm/namespaces/finos/architectures/12/versions/1.0.0/extra")),
                Arguments.of("/api/calm/namespaces/finos/architectures//versions/1.0.0",
                        List.of("/api/calm/namespaces/finos/architectures//versions/1.0.0")),
                Arguments.of("/api/calm/namespaces/finos/architectures/12/sub/versions/1.0.0",
                        List.of("/api/calm/namespaces/finos/architectures/12/sub/versions/1.0.0")),
                Arguments.of("architectures/orders.json", List.of("architectures/orders.json"))
        );
    }

    @ParameterizedTest
    @MethodSource("targets")
    void match_the_architecture_path_only_for_a_version_of_an_architecture(String target, List<String> expected) {
        assertThat(DecoratorTargets.matching(target), is(expected));
    }
}
