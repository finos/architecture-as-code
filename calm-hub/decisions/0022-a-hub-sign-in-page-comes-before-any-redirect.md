# ADR 0022: A Hub sign-in page comes before any redirect

**Status**: Proposed. Not built.

## Context

[#4087](https://github.com/finos/architecture-as-code/issues/4087). With a login provider
([ADR 0021](0021-login-providers-are-extensions-that-issue-the-oidc-token.md)), a user
can have more than one way to sign in, and must know which Hub asks.

Facts in the code:

- With OIDC on, `ProtectedRoute` sends a user with no session to the provider at once, also
  after a sign-out.
- `GET /api/calm/auth/plugin-login`, which VS Code opens, also redirects at once.
- `GET /api/calm/ui/config` and the logo are `@Authenticated`. The config reply also holds
  the caller's identity, the operator's values and links, and the navigation.
- `logout()` in the UI calls `signoutRedirect()`, which needs the end-session endpoint of
  the issuer. The `login` extension publishes none (ADR 0021).
- The `oidc` profile replaces the base list of public paths with its own complete list.
  The `secure` and `proxy-auth` profiles use the base list.

## Decision

**Hub shows its own sign-in page first, when sign-in options exist.** The page shows the
application name, the organisation name and logo, the brand colour, the environment label,
and one button for each sign-in option. Nothing redirects until the user clicks. With no
sign-in options, the UI redirects at once, as today.

**A new public endpoint gives only what the page needs.**

| Value | Public | Reason |
|---|---|---|
| Organisation name, application name, colours, logo | Yes | The user must see which Hub asks |
| Environment label | Yes | The user must see which environment asks |
| Sign-in options: id and label | Yes | The buttons |
| The caller's identity | No | There is no caller yet |
| The operator's values and links, and the navigation | No | They can describe internal systems |

The endpoint and a public path for the logo exist only when the login provider mode is on
(ADR 0021). The reply
of `GET /api/calm/ui/config` and the current logo route do not change, and they keep their
authentication in each profile.

**A session also ends on this page.**

| Event | What the user sees |
|---|---|
| Sign-out | The page, with a message that the user signed out. The session at the upstream provider stays |
| The provider refuses the sign-in, or Hub refuses the user ([ADR 0023](0023-user-records-and-registration.md)) | The page, with the reason. Hub gives this `403` an error code of its own |
| The session ends, because the UI cannot renew its token (ADR 0021) | The dialog that the UI has today |
| Hub refuses a request for one resource (`403`) | The dialog that the UI has today |

In the login provider mode, sign-out clears the Hub session in the browser and makes no
redirect to the issuer. The other modes keep the current sign-out.

**VS Code and the CLI open the same page.** When sign-in options exist, `plugin-login`
shows the page before it redirects. With a login provider, `plugin-login` reads a `client`
parameter:

| Value | Name on the page | Client (ADR 0021) |
|---|---|---|
| `vscode` | Visual Studio Code | The VS Code client |
| `cli` | The CALM CLI | The CLI client |
| None | "An application on this computer" | The VS Code client, because the VS Code releases before this change send no value |
| Another value | None: `400` | None |

Hub reads the client from the manifest, and uses it for the request. The value is no proof
of which application asks. With no login provider, `plugin-login` does not read the value.
A request has a `client` and a code challenge, or neither
([ADR 0021](0021-login-providers-are-extensions-that-issue-the-oidc-token.md)).

**Only the sign-in page can send the browser to the login provider.** A link that names a
sign-in option must not skip the page. So Hub makes a value for each pending sign-in and
binds it to a cookie of the browser. The page sends that value back with the option that
the user chose, and Hub redirects only when the value and the cookie agree, one time. A
request that names an option without that value gets the sign-in page.

The application also sends the `S256` challenge of a PKCE verifier that it made.
`plugin-callback` then sends the browser to the application with the code and no token,
and the application redeems the code. The browser tab then tells the user to go back to
the application. The application shows a failure to redeem the code, and a refusal by Hub
([ADR 0023](0023-user-records-and-registration.md)), because the browser cannot know of
them. A request with no challenge gets the flow of today: a Hub page redeems the code with
the client of the application and sends one token to the application.

**A machine with no browser uses the device flow of the login provider.** The CLI prints
a code and an address, and the user opens that address on another device. That page
belongs to the login provider, not to Hub. When more than one sign-in option is on, it
shows its own list of them.
The CLI prints the Hub name and address beside the code, so that the user knows which Hub
asks. The CLI reads its client and its scopes from `/api/calm/auth/config`.

## Consequences

- A user needs one more click to sign in.
- Each person who can reach a Hub in the login provider mode sees its organisation name, logo
  and environment label with no sign-in. The operator guide must say this.
- After a sign-out, the next click on the same button can sign in with no prompt, because
  the upstream session stays. The guide must say this for shared computers.
- With a refresh token and no sign-out, the Hub session stays in the browser, also after
  the browser closes, for up to 30 days after the last renewal by default (ADR 0021). The
  guide must tell the users of a shared computer to sign out.
- The device flow is the one sign-in with no Hub page first.
- The second factor, passkey or single sign-on belongs to the upstream provider. Hub does
  not see it and does not check it.
- The `login` profile must list the full set of public paths, as the `oidc` profile does,
  or the page gets a `401`.
- A later change can offer the page to a Hub in the `oidc` profile, with one "Sign in"
  button, behind a setting.
