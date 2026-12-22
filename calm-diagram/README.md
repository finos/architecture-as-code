# @finos/calm-diagram

Lays out and renders a CALM architecture to an SVG string, and holds the node packs that give node
types their icons and colours. It has no UI framework and runs in Node or in a browser.

| Entry | Use |
|---|---|
| `@finos/calm-diagram` | `renderELKDiagram(architecture, { theme, flow, containers })` |
| `@finos/calm-diagram/layout` | `layoutGraph(nodes, edges, options)`: the positions of the nodes and the routes of the edges, for any renderer |
| `@finos/calm-diagram/packs` | `nodeTypeStyle(type)`: the icon, colour and label of a node type. `initAllPacks`, `getAllPacks`, `resolvePackNode` and the pack definitions |

The layout is the one that CALM Hub uses. With one top-level container or none, ELK lays out the
whole diagram in one pass. With more, ELK lays out each top-level container alone, packs the blocks
into a near-square, and [orthogonal-router](https://github.com/rocketstack-matt/orthogonal-router)
routes the lines between them. Those lines keep off the container names, and each end of a line
uses a side of its card that faces the other end. The caller gives the card sizes, because only it
knows its font.

With `flow`, each step of the flow gets a numbered badge half way along its relationship. When a
flow uses a relationship in both directions, as a request and its response, the diagram draws it as
two lines, as CALM Hub does. The second line is dashed and purple, with its arrow at the source, and
carries the steps that go from the destination to the source.

A node is drawn as CALM Hub draws it: a card with a border in the colour of its node type, the type's
icon before the name, and the node type under the name. `nodeTypeStyle()` gives the icon and colour,
for the core types, for the pack types such as `aws:lambda`, and a grey fallback for any other type.
CALM Hub uses it too, so a node looks the same in both. To change how a node type looks, change its pack.

The [Docusaurus plugin](../calm-docusaurus-plugin) uses the renderer for the docs site. The
[VS Code extension](../calm-plugins/vscode) uses the packs for its node palette.

This package is not published. Build it before the packages that use it:

```bash
npm run build --workspace calm-diagram
```
