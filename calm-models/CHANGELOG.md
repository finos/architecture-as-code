# Changelog

## 1.1.0

- **Java:** a relationship `protocol` outside `CalmProtocol` no longer fails the parse, because
  CALM schema 1.4 accepts any value. `protocol()` is empty for such a value. Every value is also
  available from `parseExtension("protocol", ...)`.
- **TypeScript:** `CalmRelationshipSchema.protocol` accepts any string.
