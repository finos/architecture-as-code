package org.finos.calm.model;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * The protocol values that schema 1.0–1.3 allows, for reference. 1.4 accepts any value, so
 * {@link CalmRelationship#protocol()} returns a string.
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
    TCP
}
