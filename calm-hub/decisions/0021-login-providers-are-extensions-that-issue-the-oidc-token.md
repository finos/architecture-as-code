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
- The `oidc` profile does not ask for the `offline_access` scope by default, so the UI
  cannot rely on a refresh token. The UI keeps its session in `sessionStorage`, which is
  for one browser tab.
- [ADR 0010](0010-extension-identity-is-a-hub-signed-assertion.md) says that an extension
  calls Hub with its own service account. A token from the sign-in of a person cannot serve
  a program that runs with no person.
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
| Client ID | The public client of the UI. Also the audience that Hub checks |
| Application clients | A public client for VS Code and one for the CLI, each with its scopes. Both are required |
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

Hub takes its issuer, client IDs, scopes and claims from the entry and these settings, and
gives them to its clients through `/api/calm/auth/config`, with the client ID and the
scopes of each application.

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
| Client ID | `calm-hub` |
| Application clients | `calm-hub-vscode` and `calm-hub-cli`. Their scopes are those of the UI and `audience:server:client_id:calm-hub` |
| Option parameter | `connector_id` |
| Option claim | `federated_claims.connector_id`, which Dex adds for the `federated:id` scope |
| Scopes | `openid profile email groups federated:id`, and `offline_access` when the Dex release in the image can renew (see the consequences) |
| User-name claim | `email` |
| Groups claim | `groups` |

The `github` option keeps `useLoginAsID` off, so Dex makes `sub` from the numeric id of the
GitHub user. It uses `orgs` and sets `teamNameField` to `slug`, so the group of a GitHub
team is `org:team-slug`, with no spaces. The group of a Google group is its address. Google gives
groups only when the operator adds a service account for the directory. Without one, a
Google user has no groups.

**A sign-in lasts through a refresh token.** With the `offline_access` scope, the `login`
extension gives each sign-in a refresh token. The client uses it to get a new ID token,
with no action from the user.

| Setting of the `login` extension | Default |
|---|---|
| Lifetime of an ID token | 1 hour |
| Time that a refresh token stays valid with no renewal | 30 days |
| Maximum time from the sign-in | 90 days |
| Time after a renewal in which a further renewal gets the same token | 30 seconds |

When Dex replaces the refresh token, it reads the user again at the upstream provider. A
person who left the GitHub org or the Google domain gets no new token. For 30 seconds
after a renewal, Dex gives the same token again with no read at the provider, so that two
browser tabs can renew at the same time. In the login provider mode, the UI keeps the
session in `localStorage`, so the session stays when the user closes the tab or the
browser. VS Code and the CLI keep the refresh token in the secret store of the computer. A
Hub with no login provider keeps its scopes and its session storage.

**Each application has its own client.** Dex keeps one refresh token for each user,
sign-in option and client. With one client for all, a sign-in in VS Code or the CLI ends
the renewal of the browser session. With a client for each application, each keeps its own
refresh token. Hub refuses a manifest in which two of the three client IDs are equal.

| Rule for an application client | Reason |
|---|---|
| Its token names the Hub client as an audience. The Hub client trusts the application client for that | Hub checks one audience |
| Its token has the same `sub` as a token of the UI client, for the same upstream account and sign-in option | A user has one identity for each option (ADR 0023) |
| The VS Code client has only the Hub sign-in callback as a redirect address. The CLI client has that callback and the device callback of the login provider. The UI client has only the Hub address | A client cannot send a code to an address of another application |

`plugin-login` selects the client from its `client` parameter
([ADR 0022](0022-a-hub-sign-in-page-comes-before-any-redirect.md)), and redeems the code
with the same client. A renewal keeps the scopes of the sign-in.

**A service account is a client of the login provider.** The operator names each client
and gives it a secret. The `login` extension gives that client a token through the
client-credentials grant, which stays off when the operator names no client. The Hub client
trusts each such client, so the token of a service can name the Hub client as an audience.
The program asks for the scope `openid`, for that audience and, when it needs groups, for
`groups`, and sends the ID token to Hub. Hub replies `401` to a token with no such audience. Dex refuses
`offline_access` and `federated:id` for this grant.

| Claim of the token | Value |
|---|---|
| Audience | Includes the client ID that Hub checks |
| `sub` | Made from the client id |
| Groups | The groups that the operator sets for that client |
| Email, sign-in option | None |

Hub accepts the token only for a user record of the kind `service`
([ADR 0023](0023-user-records-and-registration.md)). This is the service account of
ADR 0010 for a Hub with a login provider. It gets no refresh token: the program asks for a
new token with its secret.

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
- Dex v2.46.0 and v2.46.1 can stop all token requests at the renewal of a refresh token,
  with SQLite or memory storage
  ([dexidp/dex#5017](https://github.com/dexidp/dex/issues/5017)). The fix is not in a
  release yet, and v2.45.1 has no client-credentials grant. An image with a Dex release
  that has the defect leaves `offline_access` out of the manifest and gives an ID token of
  8 hours. A user then signs in again when that token expires.
- A script that runs in the Hub page can read the tokens in `localStorage`. The
  replacement at each use and the time limits reduce the use of a stolen refresh token.
  They do not prevent it. The second option in the table keeps tokens out of the page.
- Dex publishes no revocation endpoint. A sign-out removes the refresh token from the
  browser and does not revoke it at the login provider. The token stays valid until a time
  limit ends it, or until Dex gives a new refresh token for the same upstream account,
  sign-in option and client.
- A client for each application does not help a person who uses one application in two
  places. A new sign-in through the same option in a second browser, or in VS Code on a
  second computer, ends the renewal of the earlier one. That application asks the user to
  sign in again when its ID token expires.
- A browser tab that stays open renews the session. The limit of 30 days counts from the
  last renewal, not from the last action of the user.
- For a refresh token, Dex asks Google for consent at each sign-in, so a Google user sees
  the consent screen of Google each time.
- The public URL of the login provider is the issuer. If it changes, each stored identity
  names the old issuer. With `calm.auth.replaced-issuers`, Hub moves the identity of a user
  at the next sign-in of that user (ADR 0023).
- A secret of a service account gives the access of that account to each holder. The
  operator must keep it as a credential and replace it when a holder leaves.
- Hub must reach the login provider to read its keys.
- Quarkus sets up a static OIDC tenant at start-up, and `ExtensionRegistry` loads the
  manifests in a start-up observer. The spike in #4087 must show one source of settings for
  the tenant, `/api/calm/auth/config` and `plugin-login`, in the JVM and native images.
- The spike must also show that the UI, VS Code and CLI flows work with Dex, with a
  client for each application, and whether a browser can redeem a Google code with no
  secret. It must show how Hub detects that the `proxy-auth` mechanism is on (#3078).
- MCP clients must still supply a bearer token themselves.
  [#3077](https://github.com/finos/architecture-as-code/issues/3077), which asks for the
  access token as the bearer, stays possible: Dex issues both tokens as JWTs.
- The second option in the table can come later as another kind of login provider, behind
  the same setting.
