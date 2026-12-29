package org.finos.calm.config;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Properties;
import java.util.stream.Stream;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.empty;

class TestProfilePropertiesShould {

    static List<Path> profileFiles() throws IOException {
        try (Stream<Path> files = Files.list(Path.of("src/main/resources"))) {
            return files.filter(file -> file.getFileName().toString().matches("application.*\\.properties")).toList();
        }
    }

    // Whoever answers for the login server supplies the keys that Hub checks tokens with.
    @ParameterizedTest
    @MethodSource("profileFiles")
    void leave_the_certificate_check_of_the_login_server_on(Path file) throws IOException {
        Properties properties = new Properties();
        try (InputStream in = Files.newInputStream(file)) {
            properties.load(in);
        }

        List<String> tlsOverrides = properties.stringPropertyNames().stream()
                .filter(name -> name.matches(".*quarkus\\.(oidc\\..*tls\\.verification|tls\\..*(trust-all|hostname-verification-algorithm))"))
                .toList();

        assertThat(tlsOverrides, empty());
    }
}
