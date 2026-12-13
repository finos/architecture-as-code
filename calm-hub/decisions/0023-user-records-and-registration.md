# ADR 0023: User records and registration

**Status**: Proposed. Not built.

## Context

[#4087](https://github.com/finos/architecture-as-code/issues/4087). With GitHub or Google
sign-in, the provider gives no roles. Hub must know who its users are, for two cases: a
person can register, or an admin must add each person first.

Facts in the code and in Dex:

- Hub has no user record. It stores grants (`UserAccess`) in MongoDB and NitriteDB. A
  grant can name a user who has never signed in.
- `NamespaceService.createNamespace` adds a `*` read grant, so each person with a valid
  token can read the namespace.
- A grant name must match `^(\*|[A-Za-z0-9._-]+)$`, which refuses `@` and `:`.
- GitHub storage mode stores no grants, and Hub cannot write to that store.
- Hub takes the principal from one token claim.
- Dex gives a Google user `email` and no `preferred_username`. It gives a GitHub user the
  login as `preferred_username`, and as `email` the public address or else the primary
  verified address. Its `preferredEmailDomain` option prefers a verified address in one
  domain.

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
| `off` (default) | Access as today. Hub stores no user record |
| `open` | Hub adds a record. Access as today |
| `invite` | Hub replies `403` to each request. An admin adds the user first, by user name |

**The record holds:**

| Field | Purpose |
|---|---|
| User name | The principal name. It is the name in grants |
| Stable ids | The `sub` claim of the first sign-in, one for each sign-in option that the person has used |
| Email and display name | For the admin screens |
| Status | `invited`, `active` or `disabled` |
| Dates, and the admin who added the user | For the admin screens and for audit |

**A login provider names a user by email.** The `login` extension
([ADR 0021](0021-login-providers-are-extensions-that-issue-the-oidc-token.md)) sets the
user-name claim to `email` for each sign-in option. A person who signs in with GitHub and
with Google is then one user, when both give the same address. The GitHub option sets
`preferredEmailDomain`, so that Dex prefers the work address. Grant names must accept an
email address, and `org:team` for a group.

**The first sign-in through an option binds the user name to a stable id.** If a later
token has the same user name and another id for that option, Hub refuses it. An address
that passes to another person does not carry the access with it.

**A disabled user loses access at once**, and the grants stay. Hub reads the record on
each request when registration is not `off`.

**In `invite` mode, a `*` grant means each Hub user**, because Hub refuses an unknown
person before it reads the grants.

**GitHub storage mode has no user records.** Hub refuses to start there with `open` or
`invite`. The limit on who can sign in is the only list.

**The first global admins come from configuration.** A setting names them. Hub uses it
only when no `GLOBAL admin` grant exists, and adds a user record for each name.

## Consequences

- A Hub with `off` stores nothing new and refuses nobody who has a valid token.
- The feature does not need a login provider. A Hub in the `oidc` profile can use it with
  its own user-name claim.
- Hub now stores an email address and a display name for each user. This is personal
  data, and the operator guide must say so.
- The same address at two providers is one user, so Hub trusts each provider for each
  address. On github.com, Dex gives only an address that GitHub verified. GitHub
  Enterprise Server cannot verify an address, so the `github` option is not safe there.
- A person with no work address on their GitHub account is a separate user, under a
  personal address.
- If a person changes their address at the provider, Hub sees a new user. An admin moves
  the grants.
- Hub compares user names exactly, and Dex does not change the letter case of an address.
  The spike in #4087 must show that the two providers agree.
- The read on each request may need a short cache. A disabled user then keeps access for
  the cache time.
- The store needs a migration step for the collection and its indexes.
- Personal namespaces ([ADR 0018](0018-personal-namespaces.md)) work with an email
  address, because `.` and `@` become `-`.
- A third value, `request`, can come later: the first sign-in adds a record that waits for
  an admin.
