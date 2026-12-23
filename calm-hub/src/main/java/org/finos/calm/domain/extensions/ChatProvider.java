package org.finos.calm.domain.extensions;

import io.quarkus.runtime.annotations.RegisterForReflection;

/**
 * The chat entry that the operator chose for Hub UI: an extension id and the id of one of its {@code chat} entries.
 * {@code applyProposals} is {@code snapshot} when Hub applies the chat's proposals as snapshot versions (#4108), and
 * {@code null} otherwise.
 */
@RegisterForReflection
public record ChatProvider(String extension, String contribution, String applyProposals) {

    public ChatProvider(String extension, String contribution) {
        this(extension, contribution, null);
    }
}
