/**
 * The identity of a node or relationship that has no `unique-id`, from its place in the file.
 * The parser and the writer must give the same one, or an edit adds a second item.
 */
export const fallbackNodeId = (index: number) => `node-${index}`;
export const fallbackRelationshipId = (index: number) => `edge-${index}`;
export const fallbackFlowId = (index: number) => `flow-${index}`;
