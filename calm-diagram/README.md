# @finos/calm-diagram

Renders a CALM architecture to an SVG string, and holds the node packs that give node types
their icons and colours. It has no UI framework and runs in Node or in a browser.

| Entry | Use |
|---|---|
| `@finos/calm-diagram` | `renderELKDiagram(architecture, { theme, flow, containers })`. ELK makes the layout |
| `@finos/calm-diagram/packs` | `initAllPacks`, `getAllPacks`, `resolvePackNode` and the pack definitions |

With `flow`, each step of the flow gets a numbered badge half way along its relationship. When a
flow uses a relationship in both directions, as a request and its response, the diagram draws it as
two lines, as CALM Hub does. The second line is dashed and purple, with its arrow at the source, and
carries the steps that go from the destination to the source.

The [Docusaurus plugin](../calm-docusaurus-plugin) uses the renderer for the docs site. The
[VS Code extension](../calm-plugins/vscode) uses the packs for its node palette.

This package is not published. Build it before the packages that use it:

```bash
npm run build --workspace calm-diagram
```
