# example-services

A fixture extension for local development. `server.mjs` is its backend: it has no dependencies, and
it answers only requests that carry a valid CALM Hub identity assertion. `identity.mjs` verifies the
assertion with the JWKS only. `logo.svg` and `logo-dark.svg` are its logo for the light and dark themes.

Run it from `calm-hub/`:

```bash
mkdir -p ../sandbox/keys
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ../sandbox/keys/hub-private.pem
openssl pkey -in ../sandbox/keys/hub-private.pem -pubout -out ../sandbox/keys/hub-public.pem

../mvnw quarkus:dev -Pstandalone,server-only \
  -Dcalm.extensions.dir=local-dev/extensions \
  -Dcalm.extensions.example-services.backend-url=http://localhost:8091 \
  -Dcalm.extensions.identity.private-key-location=../sandbox/keys/hub-private.pem \
  -Dcalm.extensions.identity.public-key-locations=../sandbox/keys/hub-public.pem \
  -Dcalm.extensions.allow-without-auth=true \
  -Dcalm.extensions.chat-provider=example-services

# In another shell
node local-dev/extensions/example-services/server.mjs
curl http://localhost:8080/api/calm/extensions/example-services/api/namespaces/finos/services
```

The standalone profile has auth off, so `allow-without-auth` is needed and every caller is the
`no-auth` principal. Hub warns that `calm.hub.base-url` is not set: its default, `http://localhost:8080`, is the
issuer that `server.mjs` expects. Set `PORT`, `CALM_HUB_URL` or `CALM_HUB_ISSUER` to change the defaults.

`chat-provider` turns on the chat page of the Hub UI, `/chat`, with the `Service assistant` entry. The chat route
has no model: before each answer it sends a `status` event for each step, such as `Looking up the services you own`,
then it streams a fixed kind of answer about the services that the caller owns and about the resource that
the caller shares, then citations: the shared resource, the `Services` screen and the CALM documentation. The entry has
`opensConversation`, so a conversation that shares an architecture starts with the backend's opening about it, and
suggested questions about its first nodes. Its `companion` is the `My services` designer tab, so the chat beside an
architecture shows the caller's services above the conversation. Its `inspectorWidth` opens the inspector at 560 pixels. A
question with `slow` in it streams slowly, so you can try Stop. A question with `fail` in it ends part way, so you
can try Retry. A question with `propose` in it also sends a [proposal](../../../../docs/docs/calm-hub/extension-points.md#proposals):
an architecture with a node for each service that the caller owns, as a new version of the shared architecture, if any.
Its **Review** button lets you check and save it.

With an architecture shared, these messages propose a change to it, so you can test proposals without a model. Name a
node by its `unique-id`, or by its name in quotes. `help` lists them.

| Message | Change |
|---|---|
| `add node <id> [type]` | Adds a node. The type is `service` unless you give one, such as `database` |
| `remove node <id>` | Removes the node and each relationship that names it |
| `connect <from> to <to>` | Adds a `connects` relationship `<from>-to-<to>` |
| `disconnect <from> from <to>` | Removes the `connects` relationships from `<from>` to `<to>` |

A command that cannot apply, such as one that names no node, gets a reply with no proposal. `CHAT_WORD_DELAY_MS` sets the pause between words (default `60`), and each status shows for 15 times that pause. The log names the `messageId` of
each request, and says when a reply ended early because Hub closed the connection. The chat route has `hubData`, so a conversation that shares a
namespace, from the namespace page, gets the patterns and standards of that namespace and its parents, and the reply names them.

The [release-tracker demo](../../demo-extensions/release-tracker/README.md) is in its own folder, `local-dev/demo-extensions`.

Test the verifier and the backend with `node --test local-dev/extensions/example-services/*.test.mjs`.
