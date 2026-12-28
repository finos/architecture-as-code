package org.finos.calm.domain.documents;

import io.quarkus.runtime.annotations.RegisterForReflection;

@RegisterForReflection
public record DocumentVersionResponse(String documentMarkdown) {}
