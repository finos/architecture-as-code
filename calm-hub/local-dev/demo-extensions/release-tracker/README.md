# release-tracker

A demo extension for local development. It uses two screens, a landing card, an action, a designer tab,
a detail panel, forms, a decorator view and a search provider. Use it to check the CALM Hub UI
layout. `server.mjs` is its backend: it has no dependencies, and it uses the identity verifier of
[example-services](../../extensions/example-services/identity.mjs). The data is made up. The designer tab
route uses `{resourceType}/{resourceId}`, because CALM Hub refuses `%2F` in a path. Test the routes
with `node --test calm-hub/local-dev/demo-extensions/release-tracker/routes.test.mjs`.

It is not in `local-dev/extensions`, because it has routes: a Hub that loads it without its backend
URL does not start, and the UI then shows "CalmHub failed to load".

| Contribution | Where the UI shows it |
|---|---|
| `screen` | Releases and Release calendar: a link to each in the Release tracker group of the side menu, and on the home page card. Release admin (`"menu": "caller"`): the menu and the card show it only for a caller in `RELEASE_ADMINS`, which the `menu` route (`menuRoute`) lists. The Releases tiles filter the releases table (inline rows) and deployments table (a `source` route, 5 rows a page) |
| `landing-card` | The home page card: the first 3 figures of its `stats` block |
| `action`, `designer-tab` | The inspector beside the diagram of an architecture or pattern |
| `detail-panel` | The inspector, for the selected node |
| `decorator-views` | Badges on the diagram for `release-risk` decorators |
| `form` | `log-release` on the screen (with a target chooser, or fixed to the architecture of a screen link) and the designer tab; `approve-release`, a form with no fields, in the designer tab; `set-owner` (saved values, team options from the `find-teams` route, a `next` link) and `review-node` in the inspector, for the selected node |
| `search-provider` | A Releases group on the search page, for example `/search?q=payment` |

Run it from `calm-hub/`, with the keys from the [example-services README](../../extensions/example-services/README.md):

```bash
../mvnw quarkus:dev -Pstandalone,server-only \
  -Dcalm.standalone.seed-demo-data=true \
  -Dcalm.extensions.dir=local-dev/demo-extensions \
  -Dcalm.extensions.release-tracker.backend-url=http://localhost:8092 \
  -Dcalm.extensions.identity.private-key-location=../sandbox/keys/hub-private.pem \
  -Dcalm.extensions.identity.public-key-locations=../sandbox/keys/hub-public.pem \
  -Dcalm.extensions.allow-without-auth=true

# In another shell
node local-dev/demo-extensions/release-tracker/server.mjs
```

`calm.standalone.seed-demo-data=true` adds the `demo` namespace and its architectures, which the screen
links. It seeds only a database with no namespaces: to start again, delete the data directory
(`~/.calm-hub/data` by default).

The forms save in memory. A repeat of a submission id gets the first reply and saves nothing. A
release version that is not `x.y.z`, or that is already logged, gets a `422` field error, and a
review of a node with no data gets a `409`. Put `#slow` in a text field to see an unknown outcome:
the backend saves, then replies after the 10-second Hub timeout.

The detail panel has data for the nodes `web-app`, `api-gateway`, `user-service`, `order-service`,
`database` and `message-queue`.

The screen and the designer tab show the [navigation links](../../../../docs/docs/calm-hub/extension-navigation.md).
The screen tiles filter the releases and deployments tables, and each release row links to its component in the
demo architecture. The designer tab links to the screen for the same
architecture and node. Follow a link, then **Back to …**, to check that Hub returns to the same filter or node. To see the overlay, add a decorator of type `release-risk` with
`data.risk` set to `low`, `medium` or `high`, and `data.summary` set to a short text.

Test the backend with `node --test local-dev/demo-extensions/release-tracker/server.test.mjs`, from
`calm-hub/`. Set `PORT` or `CALM_HUB_URL` (where the backend gets the JWKS) to change the defaults. Set `RELEASE_ADMINS`
to the callers (`sub`, comma-separated) who get the Release admin screen. The default is `no-auth`, the caller of a
Hub in no-auth mode. The backend
accepts one issuer, by default `http://localhost:8080`. Set `CALM_HUB_ISSUER` to the `calm.hub.base-url` of your
Hub to change it.
