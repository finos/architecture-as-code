# Changelog

## 1.1.0

- **Breaking (Java):** `CalmRelationship.protocol()` returns `Optional<String>`, and
  `CalmRelationshipSchema.getProtocol()` returns `String`. CALM schema 1.4 accepts any value.
  `CalmProtocol` still lists the 1.0–1.3 values.
- **TypeScript:** `CalmRelationshipSchema.protocol` accepts any string.
