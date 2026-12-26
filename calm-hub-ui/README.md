# 🏛️ CALM Hub UI


https://github.com/user-attachments/assets/931cca52-6dff-4895-8de4-88a291acd41a


Explore, visualize, and manage CALM architecture models through an interactive web interface. Features graph-based visualization, pattern decision exploration.

## ✨ Features

### 🎯 Interactive Architecture Visualization
- **Styles**: node colours and line routing come from `metadata._style`. The older `standard-node-style` and `routing` keys still work
- **Graph-Based Rendering**: ReactFlow-powered diagrams with automatic layout via ELK, which runs in a web worker. The layout and the line routing are the ones the docs site draws with, from `@finos/calm-diagram`. Two or more top-level containers are laid out one by one and packed into a near-square. **Fold** shows a container as one node, with the relationships of its nodes, and **Open** shows its nodes again. The browser remembers the folds of each diagram until **Reset to default layout**
- **Smart Node Rendering**: Each node shows the icon and colour of its node type from the node packs in `calm-diagram`, as the docs diagrams do, also for pack types such as `aws:lambda`, with the node type under its name
- **Group Nodes**: Automatic container grouping for `deployed-in` and `composed-of` relationships
- **Routed Edges**: Right-angled edges routed around the nodes, with badges. A label shows on hover, when selected, or from 120% zoom. When you drop a dragged node, its edges are routed again. Edges routed after a drop, and between top-level blocks, bring arrows into a node and lines out of it on different sides where they can. **Reset to default layout** puts back the saved or automatic layout. Patterns keep the Dagre layout.
- **Pan, Zoom & Minimap**: Full interactive controls with fit-to-view
- **Snap to Grid**: A dragged node, or one moved with the arrow keys, snaps to the grid of the background dots. The magnet button in the diagram controls turns it off. The browser remembers the choice for all diagrams

### 🧩 Pattern Visualization with Decision Support
- **JSON Schema Patterns**: Render architecture patterns with automatic layout
- **Decision Points**: Extract and display `oneOf`/`anyOf` constraints as interactive decision selectors
- **Dynamic Filtering**: Select decision paths to see how the architecture changes
- **Decision Group Nodes**: Visual grouping highlights pattern variants

### 🌳 Hub Navigation
- **Tree-Based Browsing**: Collapsible sidebar to explore Namespaces, Architectures, Patterns, Flows, and ADRs
- **Diagram & JSON Views**: Toggle between interactive visualization and raw JSON with syntax highlighting
- **Version Selection**: Browse and switch between architecture revisions
- **Version Comparison**: Compare two versions side by side. Both diagrams use one ELK layout of the two versions, so a node in both versions is in the same place on each side, and an added node has its own place. A node that moves to another container, or becomes or stops being a container, has a place for each version. Patterns keep the Dagre layout, and so does a comparison where ELK fails
- **Quick Visualize**: Jump from any document into the full Visualizer workspace
- **Extension Round Trips**: A resource or extension link keeps the exact namespace, resource, version and selected element, and the next page shows **Back to …**. Browser Back and Forward select again the node that you selected, also when the URL does not name it. See [Extension Navigation](https://calm.finos.org/calm-hub/calm-hub-extension-navigation)
- **Extension Identity**: An extension's logo, or its generated marker, shows beside its name in the menu, home cards, screen headings, inspector, search and chat
- **Operator Branding**: The operator can set the organisation name, logo and colour, a menu at the side of each page, hidden namespace or control domain sections, and a start page. The browser tab icon and some messages still show CALM. See [UI Customization](https://calm.finos.org/calm-hub/#ui-customization)
- **Collapsible Menu**: Collapse the desktop side menu to make more room for the page. The browser remembers the choice; narrow screens still use the menu drawer

### 🔍 Search & Filtering
- **Node Search**: Find nodes by name, unique-id, or node-type
- **Type-Based Filtering**: Filter by node type via dropdown
- **Opacity Dimming**: Matching nodes at full opacity, non-matching dimmed to 15%
- **Edge Filtering**: Edges follow connected node visibility

### 📋 Metadata Panel
- **Flows Panel**: View business and data flows with step-by-step transitions
- **Controls Panel**: Hierarchical security and compliance controls
- **Flow Highlighting**: Click a transition to highlight the corresponding relationship in the graph
- **Control Deep-Linking**: Jump from a control to the affected node

### 🛡️ Risk & Control Integration
- **Risk-Aware Borders**: Node border color indicates risk level (red, yellow, green)
- **Hover Details**: Tooltips show associated risks and mitigations
- **Control Badges**: Quick visibility into control coverage per node

### 📝 ADR Rendering
- **Rich Display**: Context, decision drivers, considered options, outcome, and links
- **Markdown Support**: GitHub-flavored Markdown in context, option descriptions, and rationale, including tables, task lists, strikethrough, and footnotes. Overflowing tables scroll and enter the tab order, with labels identifying their section and source line; footnotes keep the current ADR route.
- **Revision Browsing**: Switch between ADR versions
- **Status Badges**: Visual indicators for approved, deprecated, and other statuses

### 🧩 Extensions
- **Home Page Cards**: One card for each extension that has a landing card or a top-level page, with its name, provider, landing card figures and a link to each of its screens, and to the chat for the chat provider. The `menu` of a screen or chat entry can hide its link, for every user or for each caller (see [extension points](../docs/docs/calm-hub/extension-points.md#menu-entries-for-each-caller))
- **Grouped Menu**: The side menu groups the screens of each extension, and the chat of the chat provider, under the extension name, with the same links in the same order as the cards
- **Architecture Extensions**: Actions, forms and resource or node panels in the diagram-side inspector, plus decorator overlays and diagram lenses. An extension lens draws the decorator overlays too
- **Table Filters**: Summary tiles filter their tables. Screen filters, search and page position stay in the URL and return links
- **Search Providers**: Extension results appear beside catalogue results, with separate loading, error and pagination states
- **Chat**: Submitting a search also asks the operator's chosen assistant. Its answer appears above results, which remain usable while it replies or fails. Long answers have **Show more / Show less**; expansion sends no request. Follow-ups continue the conversation. A new search starts fresh and sends only its query, never an architecture. Provider charges and retention policies apply. `/chat` also supports opt-in architecture sharing, Stop, Retry and citations. Answers and drafts stay in memory only. A chat entry can also take [attachments](../docs/docs/calm-hub/extension-points.md#attachments): files that go with one message only and stay in memory
- **Search History**: A search URL asks the assistant only in a tab that has started no conversation since it loaded and has no draft, such as a new tab or a reloaded page. Back and Forward preserve the current conversation and draft; a different search offers **Ask &lt;provider&gt;** instead of sending again. Changing the configured assistant also requires a new submission
- **Chat Provider Limit**: `calm.extensions.chat-provider` selects one chat entry for the whole Hub. Other enabled extensions can declare chat, but users cannot switch assistants and questions are not sent to multiple providers. Search can use multiple providers independently
- **Chat For Each Caller**: A chat entry with `"availability": "caller"` shows in the menu, on the card, in the inspector, in search and at `/chat` only for the users that the extension's menu route lists (see [extension points](../docs/docs/calm-hub/extension-points.md#chat-for-each-caller))
- See the [extension point reference](../docs/docs/calm-hub/extension-points.md) for where each contribution shows

### 🔎 Inspector Sidebar
- **Edge Handle**: The **Details & extensions** handle opens the inspector from a separate right-edge rail, without covering diagram or tab controls
- **Selection Details**: Click any node or edge to see its details, readable or as JSON. The selected node or edge is drawn bold. With no selection, the inspector shows the resource
- **View Menu**: Details comes first, followed by views grouped under each extension name. Select one view at a time; the extension's actions stay with it. Visited views keep their state without loading in the background. `?extension=<id>` opens the extension's first view on a fresh load. A reload, Back and Forward keep the open tab and the chosen views of each history entry
- **Width**: Drag the inspector's left edge. Each extension keeps its own width for the session. An extension can set the width at which the inspector opens on its views with `inspectorWidth`
- **Chat Companion**: A chat entry can name one of its extension's designer tabs as its `companion`. The chat view then shows that tab above the conversation, in its own scrolling space, with a handle to give the companion or the conversation more space, and **Hide** to give the conversation all of it. With `refreshCompanion: "after-reply"`, the companion loads again after each complete reply and keeps its filters
- **Narrow Screens**: The inspector fills the screen, with **Back to diagram**. A change between the wide and the narrow layout, such as a turned tablet, keeps the chosen views, their state and an open confirmation
- **Drag & Drop Upload**: Load CALM JSON files directly into the visualizer

## 🚀 Getting Started

### Prerequisites
- Node.js (see `.nvmrc` for the recommended version)
- A running instance of CALM Hub (the backend API)

### Development

```bash
npm install
npm run build --workspace calm-models --workspace calm-diagram   # from the repository root
npm start
```

CALM Hub UI imports the built `calm-models` and `calm-diagram` packages, so build them first, and again after you change them.

Open [http://localhost:3000](http://localhost:3000) to view the app in your browser. The page will reload when you make changes.

### 🧪 Running Tests

```bash
# Unit tests
npm test

# End-to-end tests (headed mode)
npm run start-cypress

# End-to-end tests (headless)
npm run test:e2e
```

E2E tests use [Cypress](https://docs.cypress.io/) with [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) queries. All tests are stubbed against the CALM Hub API, so they need no backend.

Start the Vite dev server first. The tests use `http://localhost:5173`; to use a different address, set `VITE_BASE_URL` (see `.env.example`). Build `calm-models` and `calm-diagram` before you start the server.

### 📦 Production Build

```bash
npm run build
```

Outputs an optimized production bundle to the `build` folder. From the repository root, `npm run build:calm-hub-ui` builds `calm-models` and `calm-diagram` first.

## 🛠️ Tech Stack

| Category | Libraries |
|---|---|
| UI Framework | React 19, React Router, TypeScript |
| Visualization | ReactFlow, ELK, Dagre, D3 |
| Styling | TailwindCSS, DaisyUI |
| Code Display | Monaco Editor, react-json-view-lite |
| Auth | OpenID Connect (oidc-client-ts) |
| Testing | Vitest, Cypress |
| Build | Vite |

## 🤝 Getting Involved

Architecture as Code was developed as part of the [DevOps Automation Special Interest Group](https://devops.finos.org/) before graduating as a top level project in its own right. Our community Zoom meetups take place on the fourth Tuesday of every month, see [here](https://github.com/finos/architecture-as-code/issues?q=label%3Ameeting) for upcoming and previous meetings. For active contributors we have Office Hours every Thursday, see the [FINOS Event Calendar](http://calendar.finos.org) for meeting details.

Have an idea or feedback? [Raise an issue](https://github.com/finos/architecture-as-code/issues/new/choose) in this repository.

---

**Contributing**: Issues and PRs welcome! 🎉
