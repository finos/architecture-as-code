# ADR 0021: Login providers are extensions that issue the OIDC token

**Status**: Proposed. Not built.

## Context

[#4087](https://github.com/finos/architecture-as-code/issues/4087) asks for sign-in with
GitHub or Google through configuration only. A Hub that uses the `oidc` profile today must
not change.

Facts in the code and at the providers:

- Hub is an OIDC resource server. In the `oidc` profile it checks the issuer and the
  audience of a bearer JWT, and takes the principal from one claim. It never runs a login.
- The UI (`oidc-client-ts`) and the VS Code flow (`PluginAuthResource`) redeem the
  authorisation code in the browser, as a public client with PKCE and no client secret.
- The Google token endpoint needs a client secret. GitHub is OAuth2 only: it issues no ID
  token, needs a client secret and sends no CORS headers.
- An extension sits behind Hub authentication
  ([ADR 0009](0009-extensions-run-out-of-process-behind-a-hub-proxy.md)). The browser
  reaches it only through the proxy, with a valid token.
- `calm.extensions.chat-provider` names the one extension that supplies the chat. Hub
  never picks one itself.
- The `oidc` profile needs `CALM_OIDC_ISSUER_URL` and `CALM_OIDC_CLIENT_ID`. They have no
  default.

| Option | Hub holds a provider secret | Token check | Verdict |
|---|---|---|---|
| A login extension issues an OIDC token, and Hub checks it | No | As today | Chosen |
| Hub issues its own tokens, and a small extension redeems the provider code | No | New signing and session code in Hub | Possible later |
| Hub runs the login, with the Quarkus provider presets | Yes | New for each provider | Rejected |
| An authenticating proxy with `proxy-auth` | No | None | Rejected: [#3078](https://github.com/finos/architecture-as-code/issues/3078), no groups, no path for VS Code or the CLI |
| One extension for each provider, each with its own issuer | No | Hub trusts a list of issuers | Rejected |

## Decision

**A login provider is an extension that is an OIDC issuer.** It signs the user in at the
upstream provider, holds the client secret, and issues an ID token. Hub checks that token
as it checks any OIDC token. Hub never runs a login, never holds a provider secret and
never calls a provider.

**The manifest declares one `login-provider` entry** under `contributes`. It refers to no
route. This is an additive change, so `hubApi` does not change
([ADR 0012](0012-extension-manifest-registry-and-versioning.md)).

| Field | Purpose |
|---|---|
| Client ID | The public client that the UI, the VS Code flow and the CLI use. Also the audience that Hub checks |
| Scopes | The scopes that the clients ask for |
| User-name claim, groups claim | The claims that Hub reads |
| Option parameter | The name of the request parameter that carries the sign-in option |
| Sign-in options | An id and a button label for each upstream provider |

**The operator selects one login provider**, with `calm.extensions.login-provider=<id>`.
Hub allows one at most.

| Setting | Purpose |
|---|---|
| `calm.extensions."<id>".public-url` | The address that browsers use. It is also the token issuer |
| `calm.extensions."<id>".sign-in` | The sign-in options that are on |

Hub takes its issuer, client ID, scopes and claims from the entry and these settings, and
gives them to its clients through `/api/calm/auth/config`.

**A login provider has its own profile**, `login`. The `oidc`, `secure` and `proxy-auth`
profiles do not read the setting, and their files do not change. Hub refuses to start when:

- `calm.extensions.login-provider` is set in a profile other than `login`.
- The named extension is not enabled, or has no `login-provider` entry.
- The public URL is absent, or a sign-in option is not in the manifest.

**The browser calls the login provider direct**, not through the Hub proxy, because
sign-in comes before Hub authentication. The rules of
[ADR 0011](0011-extension-proxy-request-handling.md) do not apply to those calls. The
login provider needs a public address with HTTPS, and it must allow the Hub origin.

**Hub trusts the login provider for identity.** The user name and the groups come from
its token, so a login provider can sign in as any user, also as a global admin. Only the
operator installs an extension (ADR 0009), and the operator must run this one with the
same care as Hub. At start-up, Hub logs which extension is the login provider and its
issuer. The identity assertion of
[ADR 0010](0010-extension-identity-is-a-hub-signed-assertion.md) has no part in sign-in,
and Hub still rejects that assertion as a credential.

**Sign-in options share one issuer.** One login provider can sign users in at more than
one upstream provider. Hub adds the option id to the authorisation request, so the login
provider shows no chooser of its own.

**FINOS ships one login provider, `login`**, as the image `finos/calm-hub-login`. It holds
a pinned [Dex](https://dexidp.io), a Dex configuration template and the manifest, with the
options `github` and `google`. Each option that is on must have a limit on who can sign
in: a GitHub org or a Google Workspace domain. The extension refuses to start without it.

## Consequences

- A Hub in the `oidc`, `secure` or `proxy-auth` profile behaves as before.
- Two upstream providers need no multi-issuer code in Hub.
- A Hub that keeps its own OIDC provider cannot add a login provider beside it.
- The login provider is a public service that can grant any access to Hub. If it is
  compromised, Hub is compromised.
- Neither GitHub nor Google has a logout endpoint, so sign-out ends the Hub session only
  ([ADR 0022](0022-a-hub-sign-in-page-comes-before-any-redirect.md)).
- We publish an image with Dex inside. A Dex security fix means a new release of that
  image.
- Hub must reach the login provider to read its keys. The spike in #4087 must show how
  Hub takes its OIDC settings from the extension at start-up, and that the UI and VS Code
  flows work with Dex as they are.
- MCP clients still need a pasted token.
  [#3077](https://github.com/finos/architecture-as-code/issues/3077), which asks for the
  access token as the bearer, is not blocked: Dex issues both tokens as JWTs.
- The second option in the table can come later as another kind of login provider, behind
  the same setting.
