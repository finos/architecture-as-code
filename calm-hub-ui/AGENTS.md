# CALM Hub UI - AI Assistant Guide

This guide helps AI assistants work efficiently with the CALM Hub UI frontend codebase.

## Tech Stack

- **Language**: TypeScript
- **Framework**: React 19 with React Router
- **Build Tool**: Vite
- **Testing**: Vitest, React Testing Library, Cypress (E2E)
- **Styling**: TailwindCSS + DaisyUI
- **HTTP Client**: Axios
- **Auth**: OIDC via `oidc-client-ts` (see `src/authService.tsx`)

## Key Commands

```bash
# All commands from repository root using workspaces
npm run build --workspace calm-hub-ui     # Production build (vite build → build/)
npm test --workspace calm-hub-ui          # Run unit tests (vitest run)
npm run lint --workspace calm-hub-ui      # Lint (eslint + stylelint on src/**/*.css)
npm run start --workspace calm-hub-ui     # Dev server with hot reload

# Root-level aliases
npm run calm-hub-ui:run                    # Alias for `start`
npm run build:calm-hub-ui                  # Build calm-models + calm-diagram + calm-hub-ui
npm run calm-hub-ui:prod                   # Build, then rsync build/ into calm-hub resources
```

The build output goes to `build/` (Vite `outDir`). `npm run prod` (via the
`calm-hub-ui:prod` alias) copies that output into
`../calm-hub/src/main/resources/META-INF/resources` — the UI ships **embedded
in the Quarkus backend**. A `copy-public` prebuild step copies brand assets from
`../brand` into `public/` before both `start` and `build`.

## Directory Structure

```
src/
├── authService.tsx       # OIDC auth (oidc-client-ts) + getAuthHeaders helper
├── ProtectedRoute.tsx    # Route guard for authenticated routes
├── service/              # API service classes (axios-based)
├── model/                # TypeScript interfaces and types
├── hub/
│   └── components/       # Feature components
│       ├── tree-navigation/
│       ├── control-detail-section/
│       ├── interface-detail-section/
│       ├── document-detail-section/
│       ├── diagram-section/
│       ├── json-renderer/
│       ├── adr-renderer/
│       └── section-header/
├── visualizer/           # Architecture visualiser (largest subtree)
│   ├── components/       # UI: reactflow/, sidebar/, drawer/
│   ├── contracts/        # Typed *-contracts.ts interface definitions
│   ├── helpers/          # Pure helpers (e.g. set-functions)
│   └── services/         # e.g. node-position-service
├── diff/                 # Architecture diff view (components, model, fixtures)
├── components/           # Shared/common components
├── fixtures/             # Test fixtures
└── theme/                # Theme configuration
```

The `visualizer/contracts/*-contracts.ts` files hold the typed interfaces shared
across the visualiser (nodes, edges, decorators, panels, etc.); add new
visualiser-facing types there rather than inline.

## Conventions

### Service Pattern

All API services follow a **class-based pattern with injectable Axios instances**. `ControlService` (`src/service/control-service.ts`) is the clearest reference; `InterfaceService` and `SearchService` follow the same shape:

```typescript
import axios, { AxiosInstance } from 'axios';
import { getAuthHeaders } from '../authService.js';

export class MyService {
    private readonly ax: AxiosInstance;

    constructor(axiosInstance?: AxiosInstance) {
        if (axiosInstance) {
            this.ax = axiosInstance;
        } else {
            this.ax = axios.create();
        }
    }

    public async fetchItems(domain: string): Promise<Item[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/calm/domains/${encodeURIComponent(domain)}/items`, { headers })
            .then((res) => (Array.isArray(res.data?.values) ? res.data.values : []))
            .catch((error) => {
                const errorMessage = `Error fetching items for domain ${domain}:`;
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }
}
```

Key rules:
- Constructor accepts an optional `AxiosInstance` (defaults to `axios.create()`)
- Methods return promises directly — **no setter callbacks**
- Resolve auth via `await getAuthHeaders()` and pass `{ headers }` to each request
- Use `.then(...).catch(...)` chaining; on error log then `Promise.reject(new Error(...))`
- Log errors in the format-string style: `console.error('%s', errorMessage, error)`
- Encode user-supplied path segments with `encodeURIComponent`

> Note: the older `CalmService` (`src/service/calm-service.tsx`) predates these
> conventions and is not a clean template — prefer the services above.

### Service Testing Pattern

Tests mock HTTP with `msw`. Call `startMswServer()` (`src/test-support/msw-server.ts`) in the spec: it starts a
server for the file, fails a test that sends a request without a handler, and records the requests in `requests`.
Add handlers for a test with `server.use(...)`. Do not use `axios-mock-adapter`.

```typescript
import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

const { server, requests } = startMswServer();
const service = new MyService(axios.create());

it('fetches items', async () => {
    server.use(http.get('/api/items', () => HttpResponse.json(['item1'])));
    const result = await service.fetchItems();
    expect(result).toEqual(['item1']);
});
```

- Write handler paths without a query string; msw ignores it. Assert the query on `requests[0].url`.
- The first handler that `server.use` gets wins. Put a specific route before a catch-all.
- `vitest.setup.ts` sets the Axios adapter to `http`: msw cannot complete a jsdom `XMLHttpRequest`.
- A table of cases (`it.each`) builds its fixtures before any test runs, and `server.use` handlers are
  cleared after each test. Register the handler in a `beforeEach` (see `ChatPage.test.tsx`).

### Component Decomposition

**Prefer small, focused components in separate files over large monolithic components with comment-delimited sections.**

When a component grows beyond roughly 150 lines or contains logically distinct UI regions, extract those regions into their own component files. This keeps files readable, simplifies testing, and makes it easier to review diffs.

Avoid patterns like:
```typescript
// ---- Header Section ----
function HeaderSection() { ... }

// ---- Body Section ----
function BodySection() { ... }

// Main component
export default function BigPage() { ... }
```

Instead, place `HeaderSection` and `BodySection` in their own files and import them.

### React Hooks

- Instantiate services with `useMemo`: `const service = useMemo(() => new MyService(), []);`
- Use `useCallback` for functions referenced in `useEffect` dependency arrays
- **Never suppress** `react-hooks/exhaustive-deps` — fix the dependency array properly

### Diagram tabs and decorators

`DiagramSection` draws its tabs from `DIAGRAM_TABS` (`diagram-section/tabs/`). A tab has an id (the
`?tab=` value), a label, an icon, an optional visibility rule and a render function. An unknown or
hidden tab falls back to `diagram`. An unknown tab id is also dropped from the URL. A tab that keeps state in the URL lists its parameters in
`searchParams`, so a version change keeps them. Add a tab there, not as a new branch in
`DiagramSection`.

### CALM diagram layout

`ArchitectureGraph` lays out the CALM diagram with ELK (`layoutWithElk()` in `reactflow/utils/elkLayout.ts`), in the
shared web worker (`src/utils/elk.ts`). The layout and the routing rules come from `@finos/calm-diagram/layout`
(`layoutGraph()`, `connectorsFor()`, `finishRoutes()`, `nameAreas()`), which the docs site's SVG renderer also uses, so
change them there. `CustomNode` takes the icon and colour of a card from `nodeTypeStyle()` in
`@finos/calm-diagram/packs`, as the SVG renderer does, and `getNodeTypeColor()` reads the same colour. `cardSize()` wraps
the label with `labelLines()` from the shared layout, and makes room for the node type under it. `layoutWithElk()` gives it the card sizes and padding, and `routeJob()` runs its routing in the
reroute workers. With one top-level container or none, one layered pass lays out the whole
hierarchy. With more, each top-level container, and the nodes outside every container as one block that is not
drawn, gets its own layered pass, and `rectpacking` packs the blocks into a near-square. Each block follows the block
it has the most edges with (`packOrder()`). `orthogonal-router` routes the edges between blocks, in the reroute
worker, as it routes edges after a drag. Each routed edge gets its route
in `data.route`, in absolute coordinates, with the boxes of its ends. `FloatingEdge` draws the route while both ends
stay where the layout put them, moves it when they move together, and draws its floating curve when one end moves.
A saved or dragged layout wins over the ELK positions, also when the diagram is laid out again. When no node is being
dragged, `useEdgeRerouting` (`reactflow/hooks/`) finds the edges whose ends moved apart with `rerouteJob()` (`reactflow/utils/reroute.ts`) and routes them again
with `orthogonal-router`, in web workers (`reroute.worker.ts`): `routeJob()` splits the edges across a worker for
each spare core, up to four, and spreads the joined routes with `spreadRoutes()`. A newer job stops the one before. The edges
are curves until the routes arrive. A redraw of the same diagram, such as a flow step, keeps those routes (`keepRoutes()`). If ELK fails or runs more than 10 s, the diagram uses the dagre layout from
`parseCALMData()`.

- A container folds and opens with its **Fold** and **Open** buttons. `foldGraph()` (`reactflow/utils/fold.ts`)
  draws a folded container as one node of `FOLDED_SIZE`, hides the nodes in it, and gives their edges to it: the
  edges between the same two nodes become one, labelled with the number of relationships (`relationshipIds`); the
  backward edge of a two-way flow stays apart. `FlowArchitectureDiagram` passes `initialFolded={[]}`. The diagram starts with `initialFolded`,
  else with `defaultFolded()`: a container below the top level with more than five children, when another container
  stands beside it. A fold or an open lays the diagram out again. The nodes then move to their new places over `FOLD_MS`
  (`foldFrame()`), with the edges hidden (`data-diagram-folding`) and no rerouting until they stand still; reduced motion
  skips the move. In a saved or dragged layout, a container that opens
  stays where it is, and `makeRoom()` pushes each node that it covers right or down and grows the containers around
  them. A container that the stored positions hold without a size, as one saved while folded, makes room in the
  same way when it is drawn open. The positions that an open by the viewer pushed are saved as a drag is; a push for a
  stored container with no size is not saved, so a saved layout does not turn into local positions. A layout during
  the move takes the positions where the move ends (`foldTarget`), not a frame of it. When the drawn container is not wholly in the pane, the view
  centres it with `fitView`, at the current zoom or lower, in a slow eased move (`RECENTRE_MS`), or at once
  with reduced motion. A folded container stores no size, and ignores a
  stored size, so that it opens at the size of its nodes.
- Search matches the model, not the drawn nodes: a match that a fold hides shows on the outermost folded container
  that holds it (`shownAs()`). An open container always matches; a folded one matches on its own label, id and type, as a
  card does, or for a node that it hides.
- The folds and the drags are kept in `layoutStorage` (default `localStorage`). `useDefaultLayout` takes the same
  storage, so that a reset clears it. Pass a `createMemoryStorage()` in tests.
- A drag snaps the top-left corner of the dragged node to the grid of the background dots (`GRID_SIZE`), until the viewer
  turns it off with the magnet button. `useSnapToGrid()` keeps the choice in `localStorage` for all diagrams. React Flow
  snaps the absolute position during the drag; a child is saved relative to its container, so its saved position need not
  be a multiple of the grid. ELK positions are not snapped. The `Background` offset of 0.5 puts the 1 px dots on the
  grid points.
- React Flow sends a drag position only when it differs from the last one it sent, relative to the parent, and repeats
  the last one at drag-end. So while a child is dragged, `reflowContainersToFitChildren` keeps its container's origin and
  does not shrink it; the container fits its children again at drag-end. A drag starts after `DRAG_THRESHOLD` (4 px),
  so a click does not snap a node. A moved origin drops the next step of the drag
  and moves the node on release. With snapping on, the arrow keys move a node one grid cell.
- ELK does not pass layout options down to a child graph, so each container sets the spacing (`SPACING`) again.
- The block of loose nodes does not use `INCLUDE_CHILDREN`: with it, ELK puts the unconnected parts of a block in one
  row. ELK packs unconnected parts 20 apart by default, so `SPACING` sets 40, which leaves room for a line and lets
  the router keep its buffer.
- `useElkLayout` runs ELK again only when `layoutKey()` (the structure and what sets a card's size), presentation mode
  or the text size changes. A flow step changes only the styling, so it shows at once.
- While the cards stand at their ELK positions, a card that React Flow measures at another size, for example with
  decorator badges, lays the diagram out again with the measured size. The measured sizes outlive a change of structure, such as a
  fold, so that the layout after it does not run twice.
- On a timeout, `resetElk()` takes the stuck ELK, so a late timeout cannot stop the worker that replaced it.
- `connectorsFor()` gives each end that `orthogonal-router` routes one side, so that the arrows into a node and the
  lines out of it do not share a side. An end takes only a side that faces its other end; when its way has none, the
  end may use any side, because a side that faces away sends the line back across its own container. The router puts each end at the middle of its side, so without this an arrow
  in and a line out of the same side meet at one point. The ends of the routes that stay, from ELK or an earlier
  drag, keep their sides, and a side that they use both ways is left to them. A side goes to the way (in or out) that
  faces it with more edges, but each way keeps at least one side. A side with a card less than twice the router's
  `buffer` in front of its middle is not used, and an end with no clear side may use any side. `finishRoutes()` routes an
  end that finds no route on its side again on any side, because the router can fail on a side that it could reach. An edge with only a
  start marker, as the backward edge of a two-way flow, counts as an edge into its source. ELK routes do not use
  this: ELK puts each end at its own point along a side, and can still use a side both ways.
- `nameAreas()` adds an obstacle over each container's name (`GROUP_LABEL_HEIGHT`, taller when presenting), so a routed
  line does not run over it. `rerouteJob()` routes again an edge that a container's name now stands on, unless an end
  of the edge is in that container, because ELK's routes into a container cross its name. The router agrees: the job's
  `crossable` (`crossableNames()`) lets each edge cross the names of the containers around its ends, and `routeEach()`
  routes the edges with the same list together, without those names, as the router takes one set of obstacles.
- The packed layout and the routing between its blocks share the 10 s. If the routing runs out of time, the ELK
  positions stay and those edges stay curves, also after a drag, because `rerouteJob()` skips an edge with no route.

- ELK needs the card sizes before React Flow draws the cards. `cardSize()` copies the sizes in `CustomNode`, and
  measures the label in the page font with a canvas. Change both together. The measured sizes correct what it misses.
- A container has `SYSTEM_NODE_PADDING` above its children, for its label, and `SYSTEM_NODE_SIDE_PADDING` on the
  other sides. ELK, dagre and `reflowContainersToFitChildren` use the same values, so a drag does not move the cards
  of other containers.
- The layout leaves no room for edge labels. A routed edge shows its label on hover, when selected, or from
  `ROUTED_LABEL_ZOOM`. An export shows all labels: `ExportButton` runs it in `withAllLabels()`, and `FloatingEdge`
  reads `useExporting()`.
- The pattern view still uses dagre.
- The version comparison (`CompareView`, also in a proposal review) lays out the two architecture versions as one graph:
  `useCompareLayout()` (`diff/components/`) runs `layoutWithElk()` on the union of their nodes and edges
  (`unionGraph()`), and gives each `DiffGraph` its pane layout (`paneLayouts()`, `withPaneLayout()`). A node shares one
  place only when it is a card in each version or a container in each, and its container shares one place; otherwise
  each version has its own copy in the union. Edge ids are list positions, so an edge matches across versions by its
  ends, its relationship id, its direction and its order among the edges that share these. A card in both versions
  gets the size of its larger card. `FloatingEdge` draws a floating curve when a route's end is not on the drawn card,
  as on the smaller card. Both panes fit the bounds of the whole layout, also from **Fit view**, with a zoom floor
  from those bounds. A pattern comparison, or one where ELK fails, keeps the dagre layout of each version.

### Diagram lenses

A different picture of the same architecture is a **lens** of the Diagram tab, not a tab. A lens has the same
shape as a `DIAGRAM_TABS` entry (`diagram-section/tabs/diagramLenses.tsx`). Hub's own lenses are `calm`, the CALM
diagram, and `json` (`?tab=json` redirects to it) (`HUB_LENSES`). An extension adds a lens with a `diagram-lens`
entry in its manifest, such as the `c4` extension, and `DiagramLensView` draws its graph reply with its notation.
`diagramLenses()` lists Hub's lenses, then the lenses of the enabled extensions from the registry. Until the
registry loads, or if it fails, it lists only Hub's lenses, and `DiagramSection` keeps an unknown `?lens=` while the
registry loads. The backend refuses a lens id that two extensions declare, or `calm` or `json`. Do not add a
lens drawing for one extension: extension code must not run in Hub's origin (ADR 0013).

The URL is `?lens=<id>` plus the lens's own `searchParams`, with no `tab`. An unknown or hidden lens falls back to
`calm`. A version change keeps the lens and its parameters (`diagramTabQuery`). A lens change keeps the other query
parameters, such as `node`, and Hub keeps the selection when only the lens or its parameters change
(`withoutLens`). A lens click that selects a node and changes the lens parameters is one navigation that names the
node (`setLens`): two navigations from one click both start from the old URL, so the second undoes the first. A
choice that leaves the query as it is does not navigate, because Hub reloads the resource on a new location key.
Each lens fits its own view. The layout controls, the component search and the version compare belong
to the `calm` lens. An extension lens draws the decorator overlays too (`extensions/lens/overlays.ts`): a lens
element shows only the decorators of the CALM ids in its `calm` list, and a decorated id that no element names is
reported on the diagram, never moved to another element. `DiagramSection` polls decorators while an extension
lens shows. An extension lens draws its controls on its canvas (`LensToolbar`). On desktop,
the Diagram tab names the open lens, and its chevron opens `LensMenu`: the lenses, with a text filter, so many
lenses take no more space in the header. The list and the mobile View sheet show Hub's lenses first, then the
extension lenses (`DiagramLens.extension`) under an "Extensions" heading, with the extension name on each row
(`lensGroups`). The layout controls keep their space (`invisible`) on another lens, so the tabs do not move when the
lens changes.

`src/decorator-renderer/` renders any decorator by the shape of its `data`. It must not import Hub
code, so that it can move to a package that the VS Code extension shares. The UI calls them
"Decorators", never "Metadata", which is the CALM `metadata` field (`MetadataPanel` is the panel
under the diagram). Hub gets the decorators from `DiagramSection` (`onDecoratorsChange`) and gives
them to the details drawer through `DecoratorsContext`, with the containment map that the overlays use, so a
container lists each decorator that its badges count. The API does not require any decorator field, so guard each
read. A missing type shows as "(no type)". A card is keyed by `decoratorKeys()`: the `uniqueId`, or the list index when the id is missing or
not unique, so a shift in the list does not remount a card. The details drawer heads its list "All decorators": a badge can count only
the newest decorator of each key. The card's
JSON view uses the write field names (`writableDecorator`) and leaves out the Hub-owned times, so it can be copied into
a `PUT`. Hub has no page or tab that lists all decorators of a version. A decorator type shows through a decorator view
(the overlays) or an extension `designer-tab` or `detail-panel`, and the details drawer lists those of the selected element.
**Show decorators** on an overlay legend row selects that view (`onOpenView` → `DiagramSection.onSelectDecoratorView` → Hub):
the inspector opens on Details with `DecoratorViewDetails`. A view selection is separate from `selectedItem`. Selecting an
element clears it, and it holds through the same view-only URL changes as an element selection. The old `?tab=decorators`
and `?tab=deployments` links open the Diagram tab without their filters (`DIAGRAM_TAB_REDIRECTS`).
A decorator whose target names the architecture on display with no version shows "All versions" on its card, in the
badge details, in the Evaluations panel and in a node's hover list of control evaluations (`appliesToEveryVersion`). `useArchitectureDecorators` gives that `architectureTarget` with the list, and Hub
passes it on through `DecoratorsContext`. Do not mark a decorator by the shape of its targets alone: a decorator can name
another architecture with no version.

### Decorator overlays

One engine (`visualizer/overlay/`) draws decorators on the diagram from `decorator-views` entries that have an
`overlay` (types in `visualizer/contracts/decorator-view-contracts.ts`). Status values map to the fixed scale
`ok`, `warn`, `error`, `info`. The built-in views for `control-evaluation` and `deployment` come from classpath manifests through
`GET /api/calm/extensions`. If the registry is unavailable, `useDecoratorViews()` returns the bundled copy in
`builtinDecoratorViews.ts`; its test keeps it the same as the manifests. It reads the views again when `useExtensionsStatus()`
becomes `loaded`, so a retry that succeeds brings back the extension views. Only the registry says that an operator turned a
built-in off (`calm.extensions."<id>".enabled=false`), so the fallback draws both built-ins. `DiagramSection` polls all decorators of
the version every 5 s while the diagram, a lens or the details drawer shows (`useArchitectureDecorators`, one request;
after three failures in a row it backs off to 30 s, also when the view shows again) and gives the one list to the
details drawer and `Drawer`. Do not add a second request. `Drawer` gives the overlays to the diagram through
`DecoratorOverlayContext`, and `DiagramLensView` does the same for a lens, keyed by `lensOverlayKey()`.
`OverlayBadgeDetails` takes `subscribeToMoves`, so it closes on a pan or zoom of either canvas. Nodes and
edges read `useElementOverlays(id)`; do not add a type-specific badge. The decision callouts, the hover list and the
Evaluations panel read control-evaluation fields, so they use `isControlEvaluationView()`: the id and
`source.builtIn`: when the built-in extension is disabled, an operator view can take its id.

`ExtensionService` uses its own axios instance, not `apiClient`, so a registry or extension call failure does not
open the global auth or outage page. The exception is a registry `401`: the registry is a Hub call, so it opens
the sign-in prompt. `ExtensionsProvider` (`extensions/ExtensionsContext.tsx`) owns the one `ExtensionService`.
Get it with `useExtensionService()`, not `new ExtensionService()` or a module singleton: the registry, the
decorator views and the slots then share one registry request, and a test can inject a service. The service
drops registry entries whose `hubApi` the UI does not support, and malformed entries (no string `id`, no list of routes, no
`contributes` object, or a UI extension point that is not a list of entries), for both paths. A `decorator-views` value
that is not a list gives no views, and the other views stay. After a failed load the provider
tries again with a backoff (5 s, doubled, up to 60 s; a new service starts it again), but not after a `401`.
`useExtensionsStatus()` gives `loading`, `loaded`, `failed` or `signed-out`. Use it where an empty list must not
mean "no extension", for example `ExtensionScreenPage` on a deep link.

### Extension UI layout

Each contribution kind has one place (see `docs/docs/calm-hub/extension-points.md`). Do not add a
per-extension toolbar button or tab: it does not scale to many extensions.

- Home: `IntroBrowse` shows an `ExtensionCard` per extension with a `landing-card` or a top-level page.
  `cardHeadline()` (`extensions/landingCard.ts`) picks what the card shows. The card is not a link: it lists a link
  to each page, so a card with no page has no destination.
- Menu: `ExtensionMenuGroup` in the navbar drawer: a group for each extension with a top-level page, labelled by the
  extension `name`, under an optional `heading`. It omits an extension with no page.
- Both list the pages from `extensionNavLinks()` (`extensions/contributions.ts`): the screens in manifest order, then
  the selected chat. A screen with `menu: false` is a record page: it is left out, and only links open it. A chat with `menu: false` is left out too. A screen or chat with `menu: 'caller'` shows only when the extension's `menuRoute` reply lists it in `screens` or `chats` (`useCallerMenus()`, `extensions/callerMenus.ts`): never while it loads or after it fails. The provider's `ExtensionService` holds one map of the replies (`callerMenus()`, `subscribeCallerMenus()`), so the menu and the home page show the same reply. `requestCallerMenus()` reads each menu route one time, and again on the next mount after a failure; the reply then reaches every consumer. Read the map with `get()`: an extension id can be `constructor`. A chat with `availability: 'caller'` shows nowhere until the `chats` list names it: `useChatProvider()` returns `undefined` until then, so every chat surface follows the reply. `useChatChoice()` also gives `loading`, `failed` or `hidden`, which `/chat` and the start page use; `callerMenuFailures()` tells a failure from a load. Add a top-level page there, not in one of them, so the labels and the order stay the same in
  both. Both keep registry order, which is the operator `order`. The extension `id` is the group key; do not add a
  second grouping field to the manifest.
- Architecture: the inspector beside the diagram (`hub/components/inspector/DiagramInspector`, in Hub's `Sidebar` on a
  wide screen and `MobileInspector` on a narrow one). `InspectorHandle` on the right edge of the diagram canvas opens
  it on both widths; do not add a toolbar toggle. Keep the handle in a separate layout column, outside the view's positioned container, so it cannot cover lens notes or tab controls. The handle stays in the page, hidden, while the inspector is open, so
  focus can go back to it. `InspectorMenu` lists Details first, then the chosen chat (`ChatPane`), then individual views grouped by extension name. Details and the chat are not in the URL (`memoryTab` in `Hub`); a selection keeps an open chat. Hub keeps the open tab and the chosen view of each extension for each history entry (`readEntryInspector()` and `writeEntryInspector()` in `hooks/entrySelection.ts`, session storage), so a reload, Back and Forward open the inspector of that entry; a link to another resource starts again with the first view of each extension. `DiagramInspector` takes the views as `viewIds` and reports `onViewIdsChange`. `Sidebar` takes `preferred` (the extension on show, chosen as `DiagramInspector` chooses it, also for the chat of the provider's extension, with its `inspectorWidth` if it has one) and keeps a resize under its own key for each extension. `resourceExtensions()` decides which extensions show; `inspectorViews()` keeps resource views before node views, in manifest order within each kind. An action-only extension has an Actions entry. `MobileInspector` is a
  `<dialog>` that opens with `showModal()`, so focus stays in it and the page behind it is inert. It stays in the page
  when it closes, so slot state stays. Its `cancel` handler ignores the cancel of a dialog in a slot, which closes only
  that dialog. Hub owns the inspector, so the
  diagram stays mounted while it opens and closes. Hub renders the inspector once, with `createPortal`, into one node
  (`inspectorNode`) that the `Sidebar` or the `MobileInspector` holds. A change of breakpoint moves that node, so the
  chosen views and the slot state stay. Do not render the inspector as a child of either one: a new parent remounts it.
  A move ends the modal state of an open `<dialog>` in a slot, and the dialog stays open. `SlotHostContext` names the
  host; when it changes, `ConfirmActionDialog` shows itself modally again, on top, with focus on Cancel. A new dialog in
  a slot must do the same. `placeInspector` does not move the node to the host that holds it: StrictMode attaches the
  ref of a new host twice, and a second move ends the modal state again.
  `?extension=<id>` (`EXTENSION_PARAM`) opens it on an extension;
  Details and each extension's chosen view are not in the URL, but a reload keeps them (see above). A fresh `?extension=` link shows the extension's first view. A change of only `extension` keeps the selection.
  The router shows a replace in a transition, so a close can come before the choice before it shows, also while a
  render of it waits. Hub shows the latest choice at once (`inspectorChoice`) and sends one replace at a time. It never
  sends a replace to the URL that shows: that loads the resource again and clears the selection. Set each choice as a
  whole value, not with an update that reads the state: a render that has not shown can change what React reads. Each
  replace adds its id (`inspectorWrite`) to the history state. A location is Hub's replace only if it is a replace in
  the same browser entry with that id. Never compare URLs: another navigation can have the URL of the replace. Every
  other navigation drops the choice, and its URL decides the inspector. A selection that takes `node` out of the URL
  (`handleItemSelect`) is one of these replaces: it takes the latest choice, and the place and the id of a replace that
  has not shown. It reads them from a ref, so its identity stays. The old
  `?tab=extensions` redirects to `?extension=` (`DIAGRAM_TAB_REDIRECTS`). Do not add an extension tab to
  `DIAGRAM_TABS`, and keep diagram lenses (`?lens=`) apart from the inspector.
- Actions: `ExtensionActionButton`, only in the inspector, so each action runs with a resource context. There
  is no home placement. A route that is not `readOnly` asks in `ConfirmActionDialog`, not
  `window.confirm`. The dialog opens with `showModal()`, gives Cancel the focus, and names the target context. Do not abort a confirmed
  write: the backend can still finish it, so a retry can write twice. The busy state and the last result live in
  the provider's `ActionRuns` (`extensions/actionRuns.ts`), not in the button, so a remount cannot enable a write
  in flight or lose its result. A call in flight disables each button of the action (key: extension and
  contribution); a result shows only on the button that ran it (key: also the `placement` prop, which must be
  stable across a remount). An action slot must name its `placement`: there is no default that two places could share.
  The button says `<title>: running…` in a live region that is always in the page. An action slot key leaves out the context, so a change of selection does not remount
  it. A change of context clears the result. The button uses `aria-disabled`, not `disabled`, so focus can go back to it after the
  dialog. While the dialog is modal the page is inert and `focus()` outside it does nothing: the dialog calls
  `close()` before its callback, and the button takes focus in an effect after the dialog unmounts. jsdom has no
  modal dialogs, so a test that checks focus must model inertness (see `ExtensionSlot.test.tsx`).
- A block slot (a screen, a landing card, a designer tab or a detail panel) loads its blocks from a `GET` route. A designer
  tab or a detail panel can also use a `POST` route with `hubData` (`isBlockRoute` in `ExtensionSlot.tsx`). The slot sends
  the context as the body, and Hub replaces it with the `hubData` body. Any other route shows "must use GET" and sends no
  request, so a slot never calls a write to load blocks. Hub checks the same rule when it loads the manifest
- Stat tiles and tables: a stat `filter` names a table `id` in the same reply; the schema requires an `id` with
  `search` or `source`. `ExtensionSlot` gives the reply to its blocks through `BlockScopeContext`
  (`blocks/BlockScope.tsx`) and keys each filterable table by its `id`, so a reply that moves a table keeps its search
  box with it, also text not sent yet; outside a slot a tile is a figure and a table has no filters.
  `blocks/tableFilters.ts` holds the rules. Inline `rows` are the whole dataset, so the browser filters them; a table
  with a `source` gets each page from a `GET` `readOnly` route and never filters a page. It sends no page request over
  Hub's request-line limit (`fitsRequestLine`, `MAX_REQUEST_LINE` 4096, after the browser's own URL encoding): it says
  the search is too long and keeps it. Tile figures are the extension's numbers, never recounted. `UrlTableState`
  (screen page only) keeps `<table>.filter|q|page` in the URL with `replace: true` and the fields of the current
  `location.state`, at most 12 such keys (the limit #3799's return points keep); over that, or with a value that
  `isTableStateEntry` refuses (page 10001), the table keeps its filters in memory and says so. Other slots keep them in
  memory for one context (`useTableStateStore(view)`): a query change on an architecture page clears the selection.
  The router shows a navigation in a transition, so the page can show a query late: `UrlTableState` keeps the newest
  filters in its own state, the tables read them there, and `update(tableId, change)` changes them. Of the changes in
  one render, only the last goes to the router. Each write adds its id (`tableStateWrite`, unique to the page load, the mounted store and the write) to the history state, and
  the store keeps a list of the writes it sent. A location is a write of the store only if it is a replace on the same
  page with the id of a write that has not shown yet (`showLocation`). Never compare queries: another navigation can
  have the query of a write. It knows a location by its key, path and query, because React Router keys every location
  that the browser makes, such as an address typed in, `default`. Every other navigation, such as a link or Back, sets
  the filters from the address, also when its query is that of a write. It ends the filters in memory and changes
  `origin`. A search box replaces its text only when `origin` or Clear filters changes its `resetKey`.
- Reload: `ExtensionRefresh` (`extensions/extensionRefresh.ts`), one per `ExtensionsProvider`. Call
  `refresh(extensionId)` only after a confirmed 2xx write or a chat reply that ends with `done` (`refreshCompanion`), never after a failure or an unknown outcome. Slots and
  source tables read `useExtensionRevision()` and load again through `useRefreshingRequest`, which keeps the earlier
  value, shows a value only for the view (context, filters) it was loaded for, and drops a late reply. Do not add a
  second refresh store.
- Chat: one chat page at `/chat` (`extensions/chat/`), and the same chat as a view of the inspector (`ChatPane`), for the chat entry that the operator chose
  (`calm.extensions.chat-provider`, `useChatProvider()` from the registry `chat`). With no choice there is no chat
  and no link. `SearchChatEntry` names the recipient, charges and retention before submission, without waiting for catalogue results; it is not a chat action. `useSearchNavigation.submitSearch()` calls `startSearch()` before navigating, including for a repeated query. Do not clear the session and let the old search page's effect restart it while Router's transition waits. `SearchAnswer` starts an initial query once, after effect replay; catalogue and provider searches never wait for it. Automatic startup cannot replace an existing conversation or draft, or send after a provider change. Back and Forward reuse a matching session or show Ask for an explicit fresh start. `ChatAnswerText` hides long answer content from keyboard and accessibility navigation until expanded, without a request; keep its toggle and composer mounted while streaming. `ChatEntryLink` is the shared link, labelled with the entry `title` and no fixed prefix. It offers
  the resource of the page in router state, never in the URL, and the user must tick Share for each new resource.
  A `ChatContext` is a resource or a namespace alone (`NamespaceChatContext`, from the namespace page header);
  `isChatContext()` accepts a namespace only with no resource field.
  `ChatSessionProvider` sits above the router and holds the conversation in memory only, so it stays while the user
  follows a citation and comes back, and goes on a reload. The page is a `{ kind: 'chat' }` return point, so a
  citation page shows **Back to** the chat; `parseCitation` accepts a citation only when `isDestination()` does. Do
  not store history. `sendChatMessage` uses `fetch`, not axios, because it reads the event stream as it arrives.
  `streamReply()` (`chatReply.ts`) reads the events of a reply for both the page and the pane; add a new event there.
  The pane keeps one conversation per chat entry and resource version in `ChatPanes`, a store that `ChatSessionProvider`
  owns, so it stays while Hub unmounts. It shares the version and the selected node until the user turns Share off; the
  node is not in the key, so a new selection changes only the next message. The entry `opening` and `suggestions`
  (`chatOpening()`) and the `suggestions` event (`parseSuggestions()`) never go to the provider as history; a
  suggestion shows only until the next message. An entry with `opensConversation` gets an opening turn (`openingTurn()`,
  `opening: true`, no question, no messages) when a conversation starts while Share is on: `ChatPanes.open` from the
  pane, only for the version on show when the user picks the chat (`chooseChat()` from the inspector menu and Hub
  `openInspector`, kept in `ChatPanes` because Hub unmounts the pane between versions), and `openConversation` from the chat page. Its reply
  goes back as history. When it failed or ended with nothing to show (`isAbsentOpening()`), the transcript hides it and
  shows the entry `opening` and `suggestions`; a failed opening with text shows as a failed reply.
  Stop marks the attempt stopped at once, also while sign-in is pending, then aborts the fetch; the partial reply
  stays. Each callback changes only a streaming turn of its own attempt (`update()`). Retry sends the same
  `messageId` again and replaces the failed reply, so the question shows once. The live status (`replyAnnouncement()`)
  says only the state of the reply (replying, complete, stopped) or its progress, never its text; a failure has its own
  alert. A `status` event (`parseStatus()`) sets the turn's `progress`, which shows (`progressOf()`) only while the reply
  streams. The first `delta` with text clears it, and a later `status` is ignored; an empty `delta` does neither. It
  never goes to the provider as history.
  An entry with `companion` shows that designer tab above the conversation (`ChatCompanion`, in `DiagramInspector`), at
  most 35% of the chat region, with its own scroll bar, which the user can hide. Its separator, a full-width grip bar (drag, arrow keys,
  Home and End, double click to reset), sets a share from 10% to 80%, kept in session storage for each extension. The conversation scrolls in its own box under it, so
  `useFollowConversation` never moves the companion and the companion never covers the conversation. The companion
  shows the hint of `designerTabHint()` while it needs a selection, and nothing when it cannot show for the resource.
  The chat region stays mounted, hidden, once it has shown, so the companion keeps its Hide choice and slot state while
  the inspector closes or shows another view; its slot is active only while the chat shows and it is not hidden. The
  `ChatPane` itself mounts only while the chat shows, so a hidden chat sends no opening.
  With `refreshCompanion: 'after-reply'`, `DiagramInspector` gives the companion the pane key, and the companion calls
  `ExtensionRefresh.refresh()` for its extension after each reply of that pane that ends with `done`
  (`ChatPanes.repliesDone()`, a count that never goes down). This is the one other call of `refresh()` besides a
  confirmed write: the companion loads again in place, and the other views of the extension when they next show.
  `useFollowConversation` keeps the end of the conversation in view in its nearest scroll box. A send or a Retry (a new
  `attempt` on the last turn) goes to the end. After any other render, such as a reply chunk, a new opening or a move
  to another `SlotHostContext` host, it follows only while the reader is at the end. Any scroll up stops following,
  except the browser clamping shorter content at the end; a scroll down to within 32 px of the end starts it again. The
  search answer does not move the page.
- Identity: `ExtensionLogo` (`extensions/ExtensionLogo.tsx`) is the mark beside an extension name everywhere, also in
  search and chat attribution. It is the `ExtensionMarker` when the manifest has no `logo`, and while a logo loads or
  after it fails. A logo has loaded when its `img` fires `load` or is `complete`, not when its bytes arrive: Firefox
  draws nothing for a large SVG until then. It is decorative (`aria-hidden`), so keep the name as text beside it. Do
  not fetch a logo yourself: `useImageAsset()` (`assets/`) reads Hub assets with the user's credentials through
  `ImageAssetLoader`, which has its own axios instance (a failure must not open the sign-in prompt), accepts only a
  same-origin `/api/calm/` path and the image types of `ImageAsset`, and gives a `data:` URL. Never use a `blob:` URL
  or put asset bytes in markup: an SVG opened from a `blob:` URL as a page runs with Hub's origin. Tests inject a
  loader with `ImageAssetContext` (`test-support/fake-image-assets.tsx`).
- Forms: a `form` block draws `FormBlock` (`extensions/forms/`) from `contributes.form`. It shows only in a slot
  that passes its `point` (`screen`, `designer-tab`, `detail-panel`), not in a landing card. Block `values` (the saved data) take the
  place of the field defaults; a draft holds only the fields that the user changed, so a reload with new `values` changes
  only the others. The form shows the draft `baseline` only while the pinned target is not the context target, and a
  reload for the pinned target updates it. A target that the user picks on a screen gets `{}` (the defaults). A saved value that its field refuses shows its error until the user edits it. `fixedTarget` on a
  screen shows the context target as text, with no picker. A `choice` with `optionsFrom` is `RouteOptionsInput`: it
  calls its `GET` `readOnly` route through `ExtensionService.call` with the target and the typed text, and the draft
  keeps the chosen label (`labels`). Only a pick (or an empty box) changes its value; blur and Escape show the chosen
  value again. A success reply's `next` link shows only if `isDestination()` accepts it. The draft lives in the
  provider's `FormDrafts`, keyed by extension, form and `<point>:<contribution id>`, so a remount, a closed section or
  a page change keeps the input and a submission in flight. Never put form values in the URL, history state or
  `localStorage`. The first edit pins the target: a change of selection shows a notice and never retargets by
  itself. `submitForm()` never throws and never aborts. It reads `Calm-Extension-Dispatch`, not the body, to tell a
  refusal from an unknown outcome. After an unknown outcome, `FormDrafts.submit` sends only a repeat of the same
  target and input, with the same id, and the form holds changed input until the user changes it back or forgets the
  earlier submission (`forget`). Do not keep more than one unresolved submission. Only a 2xx, a backend reply
  (`sent: true`) to that id or `forget` settles it: a Hub refusal before it sent the repeat keeps the warning, the id
  and the beforeunload prompt, also for input that the user did not edit. Read field-id dictionaries (values, errors,
  backend `fields`) with `own()`: a field can be called `constructor` or `toString`. A
  screen form fills its target picker from the slot context. The picker lists a pattern's nodes with `getPrefixItems()`
  (`patternTransformer.ts`), so it finds them where the diagram does: at the root, else in the first `allOf` branch
  that declares them. Call `useExtensionRefresh().refresh(id)` only after a 2xx. `formRules.ts` copies the messages of
  `ExtensionForms` and `ExtensionFormFiles` in calm-hub, and `formRules.test.ts` reads the shared cases. A `file` field
  (`FileFieldInput`) holds the `{name, type, size, content}` that it sends, so a draft keeps a file in memory only and
  **Send again** sends the same bytes. It takes the type from the bytes (`detectType`), as Hub does.
- Chat attachments: a chat entry with `attachments` (`chatAttachments()`) shows `ChatAttachments` in `ChatComposer`. It
  reads files with `readFile()` and checks them with `checkFile()` and `attachmentsError()`, the form file rules. The draft
  files live in `ChatSessionProvider` and `ChatPanes`, in memory only. `chatMessages()` sends the `content` of a file only
  with its own question; history names each file with `{name, type, size}`. A file whose read fails is kept with no `content`, so `checkFile()` shows its error. After a `413` (`streamReply()` resolves `true`), the turn's files go back to an empty draft.
- Wizards: a `wizard` block draws `WizardBlock` (`extensions/forms/`) from `contributes.wizard`, where a form block shows.
  It reads the progress with `fetchWizardState()` (`useRefreshingRequest`, so a refresh reloads it) and always sends to
  the slot context, with no picker. A step with `fields` is a `FormView` with `wizardStep`: its draft key is
  `wizard:<wizard>:<step>` in `FormDrafts`, with the wizard target as `draftTarget`, and it saves with `saveWizardStep()`, so drafts, Send again and the unknown
  outcome work as for a form. A form of a `forms` step reports its 2xx through `FormBlock` `onSaved`, and still sends to
  the form endpoint, with the same `draftTarget`, so a new selection never sends a step to the target before. After a 2xx the wizard drops only the saved draft, loads the state again (also for a `readOnly`
  route), and opens the next step that is not done once a newer state has come. A `forms` step stays open until it is
  done. On a screen, `WizardBlock` reads and replaces `<wizard>.step` through the `viewKey` of the `UrlTableState`
  store: a link or Back (a new store `origin`) opens the step of the URL, and only a click or a save writes it. A link
  to a blocked or unknown step opens the usual step with a notice. Other slots have no `viewKey` and ignore the key.
  `WizardBlock` keys its view by extension and wizard id, and passes no `load` while `useSlotActive()` is false. Do not move this into an effect: lint refuses `setState` in an effect.
- Proposals (#4048, `extensions/proposals/`): `parseProposal()` copies the rules of `ExtensionProposals` in calm-hub;
  change both together. A form or wizard success reply (`FormDraft.proposal`), a chat `proposal` event
  (`ChatTurn.proposals`, at most `MAX_PROPOSALS`) and a `proposal` block show `ProposalReviewButton`. The proposal stays
  in component state only: never put it in the URL, history state or storage. `ProposalReviewDialog` is a modal
  `<dialog>` that shows itself again on a `SlotHostContext` change, as `ConfirmActionDialog` does. It asks Hub to check
  the document when it opens, and shows the diff from `target.baseVersion` with `CompareView` and `InlineDiffSummary`.
  The review renders into `document.body`, and the save form stops its submit event, because React passes it on to the
  extension form that showed the proposal. The Review button pins the proposal when it opens, so a new reply cannot
  change what the user saves. The diagram shows only after the schema check passes. `ProposalSaves` (the provider's,
  keyed by extension and proposal) holds each save and its outcome, so a closed and reopened review cannot save twice.
  `ProposalSaveForm` sends nothing before the user presses Save. After an unknown outcome it warns and allows Save
  again: a snapshot is overwritten with the same content, and a release returns 409. For an architecture that exists
  (`useExistingArchitecture`) it starts with the header's title and description, because the save writes both, and
  warns when the chosen version exists. A numeric name finds the architecture by its numeric id, also one with no
  name (#4107).
  When the chat provider has `applyProposals` (#4108), `ChatPanes.apply` sends the first proposal of a reply for the
  shared version to `ExtensionService.applyProposal`, never one of an opening, and `ChatTurn.applies` holds the outcome
  at the proposal's index. Hub answers after the reply can end, so find the turn by the conversation, never by the pane
  key. While a save or an Undo runs (`savingChange()`), the pane sends nothing and Undo waits, because the next message
  must share the saved version. A saved version moves the pane to the key of the new version (`moved`), and the
  `ChatPane` that `follow`s the old key navigates there; when no pane shows, the pane opens it when it shows again
  (`unopened`). Undo is only for the last applied change, and sends `undo`, so Hub refuses it after another write. A
  retry never replaces a reply whose change Hub saved. `ChatPage` never applies.
  A wizard keeps the proposal of the last saved step and shows Review in its saved and completed notices.
  `useWritableNamespaces()` only offers choices; Hub checks the grant. Call `refresh(extensionId)` only after a save
- `ExtensionInspector` shows one extension at a time; `ExtensionInspectorSection` shows its actions and one chosen resource or node view. Each view mounts when it first shows and stays mounted, hidden, after
  that, also while the inspector is closed, so slot state stays. `SlotActiveContext` is false for a hidden slot:
  `ExtensionSlot` and its `SourceTable`s then pass no `load` to `useRefreshingRequest`, so they send no request, and
  load when they show again if their context, revision or table query changed. A failed request does not load again
  when it shows: the slot and the table show **Try again**, also for a first load. A reply that cannot render shows
  **Try again** too (`ScreenErrorBoundary` with `retry`): it mounts the slot content again, which loads the reply again
  for the same context and sends no write. Form drafts and their targets stay in `FormDrafts`. Give `retry` only where
  the children load again on mount. Keep the inspector's tree the same when it closes, or React remounts the slots.
- On a wide screen, each selection that the user makes opens the inspector, also a click on the item that is already
  selected (`selections` in `Hub`). `handleItemSelect` counts it with a functional update, so its identity stays.
  Each link, and each Back or Forward, whose URL names the selected node opens it too, also a link to the URL that
  shows (`useLinkKey()` in `hooks/entrySelection.ts`: a count of the new `location` values and the browser moves of
  `useBrowserEntry()`). A replace that changes the URL, such as closing the inspector or Hub taking `node` out when
  the user selects another node, updates the page in place and is not a link: the open extension, its chosen view and
  the slots stay. React Router makes a link to the URL that shows a replace, so a replace that keeps the URL is a link.
- The `ExtensionSlot` key is the extension and the contribution, not the context, so a change of selection keeps
  the slot mounted. `useRefreshingRequest` shows a reply only for the context it was loaded for, so a slot shows
  Loading, never the earlier target's data, beside actions that follow the new context. `ScreenErrorBoundary`
  takes the context and screen parameters as its `resetKey`. Key a slot in a list as `<point>:<contribution id>`.
  Give `ExtensionSlot` a `headingLevel` one below the heading of the place that holds it: `h3` in the inspector
  (the extension name is the `h2`), `h1` on a screen page (nothing else there is an `h1`).
  A block slot shows its title and its named region in every state (loading, failed, a reply it cannot show:
  the error boundary takes a `frame`), and the screen page has
  an `h1` in the same region (`SlotFrame`) before the registry loads, so the outline does not change. The heading is
  the contribution title; a reply `title` shows under it. On a screen only, a reply `heading` (`replyHeading()`)
  replaces it once the reply loads, and `ExtensionScreenPage` uses it (through `onHeading`) for the tab title and the
  return point label.
- Sections: a `section` block (`blocks/SectionBlock.tsx`, rules in `blocks/sections.ts`) nests at most 2 levels and
  keeps its blocks mounted when closed. In a slot, the open state lives in `BlockScope.sections`, keyed by section
  id, so it stays when the slot loads again. `BlockScope.blocks` and the filterable tables are `leafBlocks()`, so a
  tile can filter a table in a section. `contents: true` draws `ContentsList`.
- Search: `SearchResultsPage` shows the catalogue groups, then a `ProviderResults` group per `search-provider`
  (`searchProviders()`). Each group has its own `useProviderSearch` state, so a slow or failed provider does not hold
  back the catalogue or another provider. A generation guard drops a stale reply and aborts its request. Show only
  what Hub returns: do not add a total or a count of hidden results. A catalogue result (`useSearchNavigation`, also
  in the navbar search) calls `linkState(here, to)` with the path that it opens. Any version of the resource on show
  is the same page, as for a version change: its latest version can redirect back to the current moment.
- Overlays: `fetchDecoratorViews()` adds `source` (the extension) to each view. Key a view with `viewKey()`, never
  `view.id` alone. Hub does not start when two enabled extensions declare the same view id, but a disabled one frees
  its id for another extension, and a stored legend choice must not move to it.
  `extensionMarkerColour()` gives the marker colour.
  When there is no stored choice, `useOverlayVisibility` switches on the built-in views and the first 3 extension
  views in registry order. It takes the registered views, not the views drawn, so a default is the same on each diagram.
- Diagram lens: `DiagramLensView` (`extensions/lens/`) draws a `diagram-lens`. `parseLensReply()` checks the reply
  and the limits, `layoutLens()` runs ELK in a web worker (`src/utils/elk.ts`; tests have no `Worker`, so ELK runs in the
  test), and `LensCanvas` draws SVG elements built from the notation data. Never put notation or reply text into
  markup or a style sheet. Node sizes come from `textWidth()`, an estimate, so layout is the same in every browser
  and in jsdom. An element that takes a click has `data-clickable`: a press on it must not start a drag-pan,
  because pointer capture would send the click to the pane.

### Navigation and return points

A link from an extension, a search result or a chat citation names a typed `Destination` (`model/extensions.ts`):
exactly one of `href`, `hub` (namespace, type, id, version, optional `element` and `extension`) or `screen`
(extension, screen, optional `context` and `params`). A screen `context` is a resource, or a namespace alone, which
gives the route only `namespace` so that its path can have `{namespace}`. Never accept or build an internal URL from extension
data. `navigation/destinations.ts` is the one place that maps a destination to a route (`destinationLocation()`),
checks one (`isDestination()`, the same rules as `blocks.schema.json#/$defs/destination`) and reads a screen URL
(`readScreenQuery()`). Screen params (no dot, at most 8) go to the screen route; view keys, the table keys
(`<table>.filter|q|page`, `isTableStateEntry()`) and wizard step keys (`<wizard>.step`), at most 12 together
(`isViewStateEntry()`), stay in the browser and do not reload the screen. The context and the screen params
have at most 2048 characters form-encoded (`SCREEN_STATE_LIMITS.routeQuery`): the extension's query budget inside Hub's
4096-byte request line. Every length counts Unicode code points, as JSON Schema `maxLength` does (`isWithin()`), not
UTF-16 units. `resourceContext()` maps a target to the `ExtensionContext` names, and `screenContext()` a screen context. The server applies the same limits to search
results and chat citations in `ExtensionDestinations` (calm-hub); change both together.

Render links with `DestinationLink` (or `ScreenLink` for a block link with a label). A Hub or screen link records the
current page as a return point in `location.state.returnTo` (`navigation/returnPoints.ts`, at most 5), never in the
URL: a page, its query and a label. A page declares itself with `ReturnPointProvider` (the screen page, `Hub` for
resource pages and `/search`; the chat view adds `{ kind: 'chat' }`). `ReturnLink` shows **Back to …**. A navigation
that is not a new destination, such as a breadcrumb or a detailed-architecture hop, keeps the points with
`carryReturnPoints(location.state)`, and a URL state change uses `{ replace: true, state: location.state }`. Pass the
target to `useLinkState(to)`: a link to the same page, such as a filter, keeps the points and adds none. A link whose
target is known only on a click, such as a lens node, reads `const here = useContext(ReturnPointContext)` during render
and calls `linkState(here, to)` in the click handler. A typed
Hub link (`destinationLocation()`) and a return to a resource (`returnPointLocation()`) add `exact=1`
(`EXACT_VERSION_PARAM`) to the URL, so DiagramSection's timeline redirect (`isExactVersion(location)`) leaves the
version, also for a copied link. Pass `destinationLocation()` the location that shows the link: a Hub link to the
resource version on show keeps `lens` and the other query parameters of the open lens. A plain latest-version URL keeps the redirect; a timeline pick still uses
`EXACT_VERSION_STATE` in history state. DiagramSection keeps `exact` through tab and lens changes, and a lens param
cannot take the name. `boundLabel()` shortens a label to 200 code points on write and
read; a long title never costs the return point. `safeHref()` takes `unknown`: extension data is untyped at run time. Form
input never goes in a URL, a param or a return point. `ReturnBar` shows the return link and the notices for a linked
`node` that is not in the version or a linked `extension` that does not apply. Hub finds a linked `node` of a pattern
with `findPatternElement()` (`patternTransformer.ts`), which gives the data that a diagram click gives the details
panel. A node that the user selects is not in the URL: Hub keeps it per history entry (`hooks/entrySelection.ts`,
session storage keyed by `location.key`), so browser Back and Forward select it again. The browser makes an entry with
no state for a first visit or a pasted URL, and the router gives each one the key `default`: such an entry gets its own
id in `history.state` (`calmHubEntry`, next to the router's fields), which a reload keeps. Do not detect an entry
change with the key or the `location` value alone: the router gives two entries that the browser made at the same URL
the same `location` and does not render again. `useBrowserEntry()` counts the `popstate` events and sets its count in
a transition, as the router sets its location, so one render gets both. After Back, Forward or a URL that the user
opens, the entry decides: Hub opens its kept selection or none. A lens change keeps the selection only on the page. Hub
reads the selection on each new `location` value and each browser move, and the effect that keeps it waits while
`hasMoved()`, so a restore comes before a write. A `node` in the URL comes first, and a node of a dropped file is
never kept.

### Namespace conventions

`NamespaceConventions` (`namespace-page/`) lists the namespace's conventions (such as `c4-mapping`) under the type
tabs, one group per type from `GET /api/calm/convention-types`, with the default that applies to the namespace.
Conventions are not a `TypeInUI`: they have no tab, no count and no detail route. The list is read-only.

### Archive and Hub capabilities

Hub can archive a document or a version (#2856). `useCapabilities()` (`components/ui-config/`) reads
`capabilities` from the UI config: `{ writable, archive }`. A missing section or a failed config load means "not
supported", and `archive` is never true without `writable`. It says what the Hub can do, not what the user may do:
the actions also need `canWriteNamespace(namespace)`.

- `ArchiveService` (`service/`) reads, archives and unarchives with `application/merge-patch+json`. A slug id goes to
  the name-based route, and an ADR uses `revisions` for its versions. It has its own axios instance, so a failure does
  not open the global auth or outage page.
- Archiving is rare, so the page does not show an action for it. `ArchiveProvider` (`components/archive/`) holds the
  archive state of the document and version on show, and `ArchiveScope` gives it to a page for a type with
  `isArchivable(typeSegment)`. `SectionHeader` shows `ArchiveMenu` in the title bar (a "⋯" button, only for a user who
  can write the namespace on a Hub with `capabilities.archive`) and `ArchiveStatusRow` under it. The row appears only
  when something is archived: the badges show to every reader. The mobile `DiagramSection`, which has no
  `SectionHeader`, renders `ArchiveControls`: one slim line with the same badges and menu, and nothing when there is
  neither. A failed read shows nothing. A version that is archived only through its document shows "Archived with its
  document" and has no action of its own. Archiving asks first, unarchiving does not.
  The "⋯" panel is a disclosure (`aria-expanded`, `aria-controls`, a labelled group), not a menu. Opening it moves
  focus to the first action, the confirmation takes focus when it shows, and Escape or a change that succeeds gives
  focus back to "⋯".
- `useShowArchived()` keeps the "Show archived" choice (`calmHub.showArchived`) with injected storage. The toggle is on
  the namespace page and the search results only. A list or search entry has `archived: true` only when the request
  had `includeArchived=true`: do not read it for another purpose.
- The version lists and the timeline leave archived versions out, and the UI does not yet ask to show them there
  (#3960). The page still opens an archived version by its id.
- An archived document has an empty default version list. A link from a list or a search result then asks for all
  its versions (`ArchiveService.fetchAllVersions`), so that it can still be opened.

### Operator UI config

`UiConfigProvider` (`components/ui-config/`) loads `GET /api/calm/ui/config` one time.
`useUiConfig()` returns only the sections the operator configured, or `{}` if the request
fails. The `EnvironmentPill` shows in the `Navbar` and on the `IntroScreen`, which has no navbar. A tap shows a truncated
name in full, because a touch screen has no hover for its `title`. The pill is a button only while the name is truncated.
Identity and items show at the bottom of the navbar drawer (`MenuInfo`). The drawer identity is
the server's principal, not the OIDC token profile that `UserMenu` shows.

`useUiConfigStatus()` tells `loading`, `loaded` or `failed`. `BrandLockup` shows nothing while it loads, so the CALM
logo does not flash before the organisation's. A request that has no reply after `UI_CONFIG_WAIT_MS` (3 s) counts as
`failed`, so the page continues with the defaults. A later reply still applies.

- **Branding** (`components/branding/`): `BrandTheme` turns `branding.colour` into a `<style>` that replaces the
  interaction tokens (`--color-primary`, `--color-interaction`, `--calm-interaction-text`,
  `--calm-redesign-active-text`, `--calm-redesign-tint-bg`, `--calm-rail-accent`) for each theme. `brand-colours.ts`
  moves the colour only as far as it must for 4.5:1 text and 3:1 focus rings; `brand-colours.test.ts` checks this.
  `useProductName()` gives the name that the UI uses for the product, "CALM Hub" by default. Logos load through
  `useImageAsset`, never through a plain `<img src>`, because the logo endpoint needs the auth header. `BrandLockup`
  also handles the `<img>` `error` event: the browser can refuse a `data:` URL that loaded (a CSP without `data:`, or
  bytes it cannot decode). Without a dark logo, the dark theme puts the light logo on a white plate.
- **Navigation** (`components/navigation/`): `NavigationMenu` is the one menu, used by the navbar drawer and by the
  `AppLayout` sidebar. Its desktop toggle stores `calm-navigation-collapsed` in the injected storage and hides the menu from keyboard navigation; storage failure must not break toggling. It does not change the mobile drawer. A page uses `AppLayout`, not `Navbar`. `useNavigationSettings()` gives the settings with their
  defaults. `show-namespaces` and `show-control-domains` only hide entries: routes, deep links and access checks must
  not read them. `StartPageRedirect` sends a user to `start-page` only on the first load of `/`. It wraps the routes in
  `App`, not the `/` route, so it decides once for the life of the app: a route unmounts when the user leaves it, and
  Back to the first entry gives `/` the `default` key again. It decides after `START_PAGE_WAIT_MS` (3 s) at most, so a
  slow config or registry neither keeps the page empty nor moves the user later. `App.test.tsx` checks this through the
  real routes and browser history. The navbar drawer is a `<dialog>` opened with `showModal()`: the rest of the page is inert, and a click outside
  the drawer only closes it. It has its own close button, which takes the focus, and Tab stays in the drawer. When it
  closes, the focus goes back to the menu button. jsdom has no modal dialogs, so `Navbar.test.tsx` models them.

## Theming (light + dark)

The app ships a light and a dark theme. `<html data-theme>` is the **single source of
truth**: it is always present and always `light` or `dark`.

### The two systems, and why tokens are split

Colour reaches the DOM two ways, and both must be satisfied:

1. **daisyUI semantic classes** (`bg-base-100`, `text-base-content`, `btn-primary`).
   These follow `data-theme` for free.
2. **`src/theme/colors.ts`**, consumed by **inline `style` props** in ~35 files (the
   ReactFlow visualiser, timeline, explore rail, namespace cards). `data-theme` cannot
   reach these, because JavaScript bakes the value into the DOM.

So `colors.ts` leaves come in two flavours, and which one a token gets is **not** an
aesthetic choice:

- **Neutrals** (surfaces, text, borders, washes, the `ink` ramp) are `var(--calm-…)`
  strings, defined per theme in `src/theme/theme.css`. Inline styles resolve them
  against the active `data-theme`. No React state, no provider.
- **Chromatic** values (node-type hues, risk/status, brand accents) stay **hex**,
  because they are alpha-concatenated (`` `${color}20` ``) — `var(--x)20` is not a
  colour — and because ReactFlow serialises some into SVG presentation attributes.
  The exception is `redesign.primary`, which is `var(--color-interaction)` so that it follows the operator's brand
  colour. Mix it with `color-mix(in srgb, … N%, transparent)`, never with a hex suffix.

### Adding a colour

- Neutral? Add `--calm-*` to **both** blocks in `theme.css` and point `colors.ts` at it.
  The `[data-theme='light']` value must equal the hex it replaces — light mode must not
  move.
- Chromatic and used as **text or an icon**? It needs a separate `…Text` token
  (`brand.accentText`, `redesign.primaryText`, `resourceTypes.*.accentText`). `#007dff`
  and `#2563EB` cannot reach 4.5:1 on *any* dark background, not even black, so the
  text role has to lighten while the fill/border/stripe role does not. Check every new
  dark tint against its accent with a contrast checker.

### Three traps that have already bitten

1. **SVG presentation attributes ignore `var()`.** ReactFlow writes `<Background color>`
   and `<MiniMap maskColor>` straight into `fill`/`stroke` attributes (`nodeColor` and
   `nodeStrokeColor` go into a `style`, so `var()` works there). Don't
   pass theme colours through those props — omit them and style
   `.react-flow__background circle`, `.react-flow__minimap-mask` etc. in `index.css`,
   where a CSS *property* beats the attribute.
2. **`@xyflow/react/dist/style.css` is bundled after `index.css`.** It defines
   `.react-flow__controls-button`, `.react-flow__minimap` and `.react-flow__attribution a`,
   so an unqualified override here silently loses the source-order tie. Scope ours under
   `.react-flow` to win on specificity.
3. **Components with their own theme system need telling.** Monaco (`JsonRenderer`)
   paints its own colours. Use `useResolvedTheme()` from `src/theme/useTheme.ts`, which
   observes the `data-theme` attribute — never call `useTheme()` a second time, as each
   call holds its own state and the copies drift apart when the toggle is pressed.
   Monaco's theme API takes literal hex and cannot read `--calm-*`, so the dark editor
   chrome is duplicated in `src/theme/monaco-theme.ts`; `monaco-theme.test.ts` parses
   theme.css and fails if the copies drift. It registers the theme from `beforeMount`
   unconditionally — an editor first mounted in light must still be able to switch.

### Toggle and persistence

`useTheme(storage?)` owns the attribute. It reads `localStorage['calm-theme']`
(`light` | `dark` | absent → follow the OS via `prefers-color-scheme`, tracked live).
An inline script in `index.html` applies the same resolution before the bundle loads,
so there is no flash; do **not** rely on daisyUI's `--prefersdark`, which emits a media
query for daisyUI's own variables only and would leave every `--calm-*` token unresolved.

Pass a `createMemoryStorage()` from `src/test-support/memory-storage.ts` in tests.

### Testing colour

jsdom resolves `var(...)` in computed styles, and the tests do not load `theme.css`, so
`toHaveStyle` with a token never matches. Use `toHaveInlineStyle` (`test-support/inline-style-matcher.ts`),
which reads the inline style and keeps `var(...)` verbatim. Assert **by reference**
(`toHaveInlineStyle({ backgroundColor: colors.redesign.tintBg })`), never against a literal
hex — a literal will break the moment the token becomes a var.

Beware the `mockViewport`/`mockMobileViewport` helpers: they return `matches: <isMobile>`
for **every** query, not just the width one. Since the Navbar also asks for
`(prefers-color-scheme: dark)`, a `mockMobileViewport(true)` test silently resolves the
theme to dark and stamps `data-theme="dark"` on the document. Harmless for the
assertions that exist today, but if you write a theme-sensitive assertion inside a
mobile test, match on the query string in the mock.

## Responsive Design

The CALM Hub UI is **mobile responsive** — it must be usable on phones as well as
desktops. Both renders are first-class; a change is not complete until it has been
verified at **both** a desktop and a mobile viewport.

### The `useIsMobile` hook

Layout decisions key off `src/hooks/useMediaQuery.ts`:

- `useMediaQuery(query)` — subscribes to a CSS media query (test-safe: returns
  `false` when `window.matchMedia` is absent, so components fall back to desktop).
- `useIsMobile()` — `useMediaQuery('(max-width: 1023px)')`. The breakpoint is
  Tailwind's `lg` (1024px): anything narrower is treated as mobile.

```typescript
const isMobile = useIsMobile();
if (!isMobile) {
    return <DesktopLayout … />;   // early-return keeps desktop untouched
}
return <MobileLayout … />;
```

### Mobile-only changes must not alter desktop

When adding or reworking mobile behaviour, **branch on `isMobile` and keep the
desktop path byte-for-byte unchanged** (an early `return` for the desktop layout is
the clearest way). Reviewers have repeatedly rejected diffs that "accidentally"
restyled desktop while targeting mobile — don't.

### Established mobile patterns

- **Full-screen push overlays**, not float-overs: menus, the view-options menu, the
  timeline, and detail panels take over the viewport (`fixed inset-0`,
  `animate-slide-in-right`) rather than floating above the canvas where iOS chrome
  would hide them.
- **Navbar-hosted actions**: page-level controls (e.g. the diagram view-options
  menu) portal into the navbar `#navbar-actions` slot instead of floating in the
  render pane. See `components/navbar/Navbar.tsx` and `diagram-section/DiagramSection.tsx`.
- **iOS-style drill-down explorer** on mobile (`tree-navigation/MobileNavMenu.tsx`):
  one flat list per level for `types`, `resources`, `domains` and `controls`. The
  `namespaces` level is the exception — it renders as a nested tree, because the
  hierarchy is already latent in the dotted names.
- **Full-bleed render pane** with the minimap/zoom controls hidden (pinch is the
  native gesture) — see `visualizer/components/reactflow/`.
- **Tabbed detail views** where desktop stacks panels (e.g.
  `control-detail-section/ControlDetailSection.tsx` shows Requirement/Configuration
  as tabs on mobile).
- **Device safe areas**: `viewport-fit=cover` in `index.html` plus
  `env(safe-area-inset-*)` so the navbar clears the notch (`navbar/Navbar.css`).

Reference components for the patterns above: `hub/Hub.tsx`, `components/navbar/Navbar.tsx`,
`hub/components/diagram-section/DiagramSection.tsx`,
`hub/components/tree-navigation/MobileNavMenu.tsx`, and
`hub/components/control-detail-section/ControlDetailSection.tsx`.

## Testing

- Unit tests use Vitest + React Testing Library
- All new components and services must have tests
- Mock services at the module level with `vi.mock` and class constructor patterns
- A test must not reach the network. Mock each service that the rendered tree builds, also in a child component
  (for example `WriteStampService` and `ArchiveService`). An unmocked request fails with `ECONNREFUSED`, and the
  logs of many such errors make the run fail with `EnvironmentTeardownError`, also when every test passes.
- E2E tests are in `cypress/`
- A test that fails only on CI with `Number of calls: 0` just after `await screen.findBy…` is
  usually an effect that has not run yet. To reproduce it, stub `performance.now` to add 10 ms on
  each call before `render`. Fix it with `await waitFor(...)` around the assertion.
- React Flow 11 gives a custom edge `url('#')` for an unset marker. Treat it as no marker (see
  `referencedMarker` in `FloatingEdge.tsx`), and test marker changes through a real `<ReactFlow>`.

### Storage must be injected, never taken from the global

Node 25+ ships the Web Storage API as a real global, and Node 26 **throws a
`DOMException`** when `localStorage` is touched without `--localstorage-file`. Under
Vitest's jsdom environment Node's global shadows jsdom's working implementation, so any
test that calls `.clear()` or `.getItem()` on the bare global fails.

Two defences, and new code needs both:

1. **Take `Storage` as a parameter.** `node-position-service.tsx`, `TimelineBar.tsx` and
   `viewportStore.ts` all accept an optional `Storage`, defaulting to `localStorage` /
   `sessionStorage`. In services and utilities take it as an argument; in components take
   it as a `storage?: Storage` prop. Tests pass `createMemoryStorage()` from
   `src/test-support/memory-storage.ts`. In a browser that blocks site data, reading the
   `localStorage` global itself throws, and a default parameter is read outside any
   `try`. So resolve a default with a `defaultStorage()` helper that returns `undefined`
   on failure (see `theme/useMotion.ts`, `theme/useTheme.ts` and `AppLayout`), and treat
   `undefined` as no storage: the control still works, but the choice is not kept. To
   test it, make the `localStorage` getter throw (see `AppLayout.test.tsx`).
2. **The safety net.** `vitest.setup.ts` stubs both globals with `createMemoryStorage()`
   for the whole run via `vi.stubGlobal`, so a test that forgets to inject still sees a
   working Storage rather than a throwing one. Do not rely on this in new code — it exists
   to stop the failure mode being silent. It also hides a default that reads the global
   outside a `try`, so test that case as item 1 says.

### Test both desktop and mobile

Any change that touches layout/rendering **must be verified at both a desktop and a
mobile viewport** — never just one.

- **Unit tests**: components that branch on `useIsMobile()` need cases for both
  renders. Drive the breakpoint by mocking `window.matchMedia` (returning
  `matches: true` simulates mobile, `false` desktop). `ControlDetailSection.test.tsx`
  and `hub/Hub.test.tsx` show the `mockViewport`/`mockMobileViewport` helper pattern.
  For a change of breakpoint in one render, `resizableViewport` in `hub/Hub.test.tsx` fires the change event.
  The default (no mock) reports desktop, so add explicit mobile cases.
- **Manual/visual check**: run `npm run start --workspace calm-hub-ui` and confirm the
  change at a desktop width and at a mobile width (≤1023px — e.g. a 390px-wide device
  in browser dev-tools). Confirm desktop is unchanged when the work was mobile-only.
