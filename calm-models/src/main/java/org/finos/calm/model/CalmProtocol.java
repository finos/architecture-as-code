package org.finos.calm.model;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.Optional;

/**
 * The protocol values that schema 1.0–1.3 allows. 1.4 accepts any value: read the value with
 * {@link CalmRelationship#parseExtension}, which works for 1.0+.
 */
public enum CalmProtocol {
    HTTP,
    HTTPS,
    FTP,
    SFTP,
    JDBC,
    @JsonProperty("WebSocket") WEBSOCKET,
    @JsonProperty("SocketIO") SOCKET_IO,
    LDAP,
    AMQP,
    TLS,
    @JsonProperty("mTLS") MTLS,
    TCP;

    public static Optional<CalmProtocol> fromName(String name) {
        return Optional.ofNullable(switch (name) {
            case "WebSocket" -> WEBSOCKET;
            case "SocketIO" -> SOCKET_IO;
            case "mTLS" -> MTLS;
            case "HTTP", "HTTPS", "FTP", "SFTP", "JDBC", "LDAP", "AMQP", "TLS", "TCP" -> valueOf(name);
            default -> null;
        });
    }
}
