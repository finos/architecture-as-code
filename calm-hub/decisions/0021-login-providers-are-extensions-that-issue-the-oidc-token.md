# ADR 0021: Login providers are extensions that issue the OIDC token

**Status**: Proposed. Not built. The spike in #4087 must pass before this ADR is accepted.

## Context

[#4087](https://github.com/finos/architecture-as-code/issues/4087) asks for sign-in with
GitHub or Google through configuration only. A Hub that uses the `oidc` profile today must
not change.

Facts in the code and at the providers:

- Hub is an OIDC resource server. In the `oidc` profile it checks the issuer and the
  audience of a bearer JWT, and takes the principal from one claim. It redeems no
  authorisation code and holds no client secret.
- The UI (`oidc-client-ts`) and the VS Code flow (`PluginAuthResource`) redeem the
  authorisation code in the browser, as a public client with PKCE and no client secret.
- GitHub is OAuth2 only. It issues no ID token, and its code exchange for a web
  application needs a client secret.
- Google documents its code exchange for a web application with a client secret, and its
  reference marks the secret as optional. This ADR assumes that a browser cannot redeem a
  Google code with PKCE alone.
- An extension sits behind Hub authentication
  ([ADR 0009](0009-extensions-run-out-of-process-behind-a-hub-proxy.md)). The browser
  reaches it only through the proxy, under the authentication rules of Hub.
- `calm.extensions.chat-provider` selects the one chat entry that the UI shows. Hub never
  picks one itself.
- The `oidc` profile needs `CALM_OIDC_ISSUER_URL` and `CALM_OIDC_CLIENT_ID`. They have no
  default.
- Group grants in MongoDB and NitriteDB take membership from `GroupMembershipResolver`,
  which is `none` or `ldap`. They do not read the groups of the token.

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
as it checks any OIDC token. Hub redeems no authorisation code, holds no provider secret
and calls no upstream provider.

**The manifest declares one `login-provider` entry** under `contributes`. Like
`decorator-views`, it needs no proxy route. This is an additive change, so `hubApi` does
not change ([ADR 0012](0012-extension-manifest-registry-and-versioning.md)). A Hub release
that does not know the entry refuses the manifest.

| Field | Purpose |
|---|---|
| Client ID | The public client that the UI, the VS Code flow and the CLI use. Also the audience that Hub checks |
| Scopes | The scopes that the clients ask for |
| User-name claim, groups claim | The claims that Hub reads |
| Option parameter | The name of the request parameter that carries the sign-in option |
| Option claim | The signed claim that names the sign-in option of a token |
| Sign-in options | An id and a button label for each upstream provider |

**The operator selects one login provider**, with `calm.extensions.login-provider=<id>`.
Hub allows one at most.

| Setting | Purpose |
|---|---|
| `calm.extensions."<id>".public-url` | The address that browsers use. It is also the token issuer |
| `calm.extensions."<id>".sign-in` | The sign-in options that are on |

Hub takes its issuer, client ID, scopes and claims from the entry and these settings, and
gives them to its clients through `/api/calm/auth/config`.

**A login provider has its own profile, `login`.** It is a properties file that turns
authentication and OIDC on and lists the full set of public paths. It combines with a
storage profile, as `oidc` does. The files of the `oidc`, `secure` and `proxy-auth`
profiles do not change.

**Hub checks the effective settings at start-up, not the profile name.** The `login`
profile sets `calm.auth.login.enabled`, which is `false` by default and turns the login
provider mode on. That mode and a named login provider need each other. Hub makes these
checks when the mode is on or a login provider is named. Otherwise the current
authentication settings apply.

| Hub refuses to start when | Reason |
|---|---|
| The mode is on, and no login provider is named | Hub has no issuer |
| A login provider is named, and the mode, authentication or OIDC is off | The current check covers only an extension with routes |
| An issuer or a client ID also comes from another source, such as `CALM_OIDC_ISSUER_URL` or the `secure` profile | A login provider never replaces an issuer that is in use |
| The `proxy-auth` mechanism is on | Hub has one source of identity |
| The named extension is not enabled, or has no `login-provider` entry | Hub has no issuer |
| The public URL is absent, no sign-in option is on, or an option that is on is not in the manifest | The sign-in page has no valid button |
| The registration setting does not fit the storage mode ([ADR 0023](0023-user-records-and-registration.md)) | Hub cannot keep the user records |

These checks read settings. They do not use `@IfBuildProfile`, which does not follow a
runtime profile (#3078).

**The browser calls the login provider directly**, not through the Hub proxy, because
sign-in comes before Hub authentication. This is an exception to ADR 0009, and to the rule
of ADR 0012 that `routes` lists each call that an extension can receive. The exception
covers the OIDC service only. Other routes of the same extension stay behind the proxy, and
the rules of [ADR 0011](0011-extension-proxy-request-handling.md) apply to them. The login
provider needs a public address with HTTPS, and it must allow the Hub origin.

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

**Token groups reach group grants through a new `claims` resolver.** With
`calm.auth.groups.provider=claims`, Hub takes group membership from the groups claim of
the token. The `login` profile sets it. The default stays `none`.

**FINOS ships one login provider, `login`**, as the image `finos/calm-hub-login`. It holds
one [Dex](https://dexidp.io) release, which the image build pins, a Dex configuration
template and the manifest, with the options `github` and `google`. Each option that is on
must have a limit on who can sign in: a GitHub org or a Google Workspace domain. The
extension refuses to start without it.

| Manifest field | Value in the `login` extension |
|---|---|
| Option parameter | `connector_id` |
| Option claim | `federated_claims.connector_id`, which Dex adds for the `federated:id` scope |
| Scopes | `openid profile email groups federated:id` |
| User-name claim | `email` |
| Groups claim | `groups` |

The `github` option keeps `useLoginAsID` off, so Dex makes `sub` from the numeric id of the
GitHub user. It uses `orgs` and sets `teamNameField` to `slug`, so the group of a GitHub
team is `org:team-slug`, with no spaces. The group of a Google group is its address. Google gives
groups only when the operator adds a service account for the directory. Without one, a
Google user has no groups.

## Consequences

- A Hub in the `oidc`, `secure` or `proxy-auth` profile behaves as before.
- Two upstream providers need no multi-issuer code in Hub.
- A Hub that keeps its own OIDC provider cannot add a login provider beside it.
- The login provider is a public service that can grant any access to Hub. If it is
  compromised, Hub is compromised.
- Sign-out ends the Hub session only
  ([ADR 0022](0022-a-hub-sign-in-page-comes-before-any-redirect.md)). The `login`
  extension keeps the sessions feature of Dex off, because Dex marks it experimental, so
  Dex publishes no end-session endpoint.
- We publish an image with Dex inside. A Dex security fix means a new release of that
  image.
- Hub must reach the login provider to read its keys.
- Quarkus sets up a static OIDC tenant at start-up, and `ExtensionRegistry` loads the
  manifests in a start-up observer. The spike in #4087 must show one source of settings for
  the tenant, `/api/calm/auth/config` and `plugin-login`, in the JVM and native images.
- The spike must also show that the UI, VS Code and CLI flows work with Dex, with one
  client for the three callbacks, and whether a browser can redeem a Google code with no
  secret. It must show how Hub detects that the `proxy-auth` mechanism is on (#3078).
- MCP clients must still supply a bearer token themselves.
  [#3077](https://github.com/finos/architecture-as-code/issues/3077), which asks for the
  access token as the bearer, stays possible: Dex issues both tokens as JWTs.
- The second option in the table can come later as another kind of login provider, behind
  the same setting.
