/**
 * The identity of a node or relationship that has no `unique-id`, from its place in the file.
 * The parser, the writer and the merge must give the same one, or an edit adds a second item.
 */
export const fallbackNodeId = (index: number) => `node-${index}`;
export const fallbackRelationshipId = (index: number) => `edge-${index}`;
