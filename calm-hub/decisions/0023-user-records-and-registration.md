# ADR 0023: User records and registration

**Status**: Proposed. Not built.

## Context

[#4087](https://github.com/finos/architecture-as-code/issues/4087). With GitHub or Google
sign-in, the provider gives no roles. Hub must know who its users are, for two cases: a
person can register, or an admin must add each person first.

Facts in the code, in Dex and at the providers:

- Hub has no user record. It stores grants (`UserAccess`) in MongoDB and NitriteDB. A
  grant can name a user who has never signed in.
- `NamespaceService.createNamespace` adds a `*` read grant. When each parent namespace has
  one too, each person with a valid token can read the namespace.
- A grant name must match `^(\*|[A-Za-z0-9._-]+)$`, which refuses `@` and `:`.
- Hub cannot write user records in GitHub storage mode or with `calm.readonly=true`.
- Hub takes the principal from one token claim.
- Dex makes the `sub` claim from the upstream user id and the connector. It gives a Google
  user `email` and no `preferred_username`. It gives a GitHub user the login as
  `preferred_username`, and as `email` the public address or else the primary verified
  address. Its `preferredEmailDomain` option prefers a verified address in one domain, but
  does not refuse other addresses.
- Dex puts `email_verified` in the token. It gives the value from Google for a Google user,
  and `true` for each GitHub user. For the public address of a GitHub user it relies on
  GitHub. It checks the verified flag only when it reads the list of addresses.
- Google tells a relying party to identify a user by `sub`, not by email, because an
  address can pass to another account.

| Place for the list of users | Verdict |
|---|---|
| The Hub store, beside the grants | Chosen |
| Grants only | Rejected: no list, no way to disable a user, and a `*` grant lets in each person who can sign in |
| The store of the login provider | Rejected: Dex records sign-ins, not Hub decisions, and a Hub with its own OIDC provider has no Dex |
| A GitHub team or a Google group | Stays as the limit on who can sign in. Nobody can register there |
| The Hub configuration | Rejected: a restart for each user. Used for the first admins only |

## Decision

**User records live in the Hub store**, in a `users` collection in MongoDB and NitriteDB.
Hub decides access on each request from each client, so the list belongs to Hub and not to
the login provider.

**`calm.auth.registration` selects how a person becomes a user.**

| Value | An unknown person with a valid token |
|---|---|
| `off` (default) | Access as today. Hub stores no user record, and the user name alone identifies a user |
| `open` | Hub adds a record. Access as today |
| `invite` | Hub replies `403` to each request. An admin adds the user first, by user name |

**The record holds:**

| Field | Purpose |
|---|---|
| User name | The principal name. It is the name in grants |
| Identities | The issuer and the `sub` claim of each sign-in that is bound to the user, with its sign-in option |
| Email and display name | For the admin screens |
| Status | `invited`, `active` or `disabled` |
| Dates, and the admin who added the user | For the admin screens and for audit |

**The identity finds the user first.** Hub looks for the issuer and `sub` of the token.
If a record has them, that record is the user, and its user name is the principal name.
A new address at the provider changes only the email on the record. Hub never looks for a
user by that email field.

**For a new identity, the user name finds the user.** The `login` extension
([ADR 0021](0021-login-providers-are-extensions-that-issue-the-oidc-token.md)) sets the
user-name claim to `email` for each sign-in option. With a login provider, Hub replies
`403` to a token with no email, with an email that is not verified, or with no known
sign-in option. For a token whose identity no record has, Hub looks for the record with
that user name:

| The record with that user name | Result |
|---|---|
| `disabled` | `403`. Hub does not change the record |
| None, with `open` | Hub adds a record and binds the identity |
| None, with `invite` | `403` |
| Has no identity for the sign-in option of the token | Hub binds the identity. An `invited` user becomes `active` |
| Has another identity for that sign-in option | `403`, until an admin removes the old identity |

A user name is unique. An identity belongs to one record, and a record has one identity at
most for each sign-in option. A provider with no sign-in options counts as one option.

Grant names must accept an email address, and `org:team` for a group.

**Hub links a new identity by verified email.** A person who signs in with GitHub and with
Google, with the same address, is one user with no extra step. We rejected a separate link
step, because Hub would have to refuse the first sign-in through the second option. We
accept the risk that an organisation gives an address to another person.

Hub reads the sign-in option of a token from a signed claim, never from the request. An
invite that nobody uses expires.

**A user name that has a grant counts as an invite.** A Hub that has grants and then
turns registration on does not lock its users out.

**A disabled user loses access at once**, through each sign-in option, and the grants
stay. Hub reads the record on each request when registration is not `off`. Hub refuses to
disable or remove the last active user with a `GLOBAL admin` grant.

**In `invite` mode, a `*` grant means each Hub user**, because Hub refuses an unknown
person before it reads the grants.

**Hub refuses to start with `open` or `invite` when it cannot keep the records**: in
GitHub storage mode, with `calm.readonly=true`, with authentication off, and in the
`proxy-auth` profile, which has no `sub`. A login provider with more than one sign-in
option needs `open` or `invite`. GitHub storage mode is the exception, because access
there comes from groups, or from `calm.oidc.roles.allow-authenticated-read`.

**The first global admins come from configuration.** A setting names them. Hub reads it
only when no `GLOBAL admin` grant exists. With `off` it adds the grants only. With `open`
or `invite` it also adds an invite for each name.

## Consequences

- A Hub with `off` stores nothing new and refuses nobody who has a valid token. It also
  has no protection when an address passes to another person, as today.
- The feature does not need a login provider. A Hub in the `oidc` profile can use it with
  its own user-name claim.
- Hub must set the principal name from the record. Code that reads the user-name claim of
  the token direct must change.
- Hub now stores an email address and a display name for each user. With a login
  provider, the user name is an email address, so it is also in grants, the audit log,
  stored author names and the `sub` claim that Hub sends to an extension
  ([ADR 0010](0010-extension-identity-is-a-hub-signed-assertion.md)). This is personal
  data, and the operator guide must say so.
- Each sign-in option can give access to the grants that name a user, also to a
  `GLOBAL admin` grant. The organisation accepts the sign-in and account recovery rules of
  each option. Group grants depend on the groups in the token, so one user can have
  different access through each option.
- If an organisation gives an address to another person, that person gets the grants that
  name the old user, when the record has no identity for that sign-in option. Otherwise
  Hub replies `403`. Google advises against email as an identifier for this reason. We
  accept the risk. Before an organisation gives an address to another person, it must
  disable the old user in Hub, or remove the user and the grants that name that user.
- If a person changes their address at one provider, a first sign-in through another
  option with the new address makes a second user in `open` mode.
- A person with no work address on their GitHub account becomes a separate user in `open`
  mode.
- To remove a person, the organisation must also remove them at the provider, or they can
  register again with another address.
- An invite and a first-admin name are open until the first sign-in binds them. Whoever
  first proves that address, through an allowed option, gets the access. A later sign-in
  through another option links by the same rule.
- For GitHub Enterprise Server, Dex treats each address as verified. The `github` option
  is not safe there.
- If the operator removes each `GLOBAL admin` grant in the store, the first-admins
  setting applies again. This is the recovery path.
- The read on each request may need a short cache. A disabled user then keeps access for
  the cache time.
- The store needs a migration step for the collection and its indexes.
- A user gets a personal namespace ([ADR 0018](0018-personal-namespaces.md)) when the
  address has only letters, digits, `.`, `@`, `_` and `-`, and no other user has its
  segment. An address with another character, such as `+`, gets none.
- A `request` value can come later: the first sign-in adds a record that waits for an
  admin.
