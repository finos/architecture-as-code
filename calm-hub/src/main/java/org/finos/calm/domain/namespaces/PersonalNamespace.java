package org.finos.calm.domain.namespaces;

import io.quarkus.runtime.annotations.RegisterForReflection;

/**
 * The caller's personal namespace. {@code owned} is true when the caller holds an
 * {@code admin} grant on the namespace itself.
 */
@RegisterForReflection
public record PersonalNamespace(String name, boolean exists, boolean owned) {
}
