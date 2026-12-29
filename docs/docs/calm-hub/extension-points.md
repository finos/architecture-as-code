---
id: calm-hub-extension-points
title: Extension Point Reference
sidebar_label: Extension Points
sidebar_position: 3
---

# Extension Point Reference

An extension manifest lists its extension points in `contributes`, and its CLI and MCP commands in
`commands`. This page gives each one. For a full example, follow the
[extension tutorial](../tutorials/advanced/hub-extension.md). For the settings, see
[Extensions](index.md#extensions).

| Extension point | Used by | Route method | Context |
|---|---|---|---|
| [`screen`](#screen) | Hub UI | `GET` | None |
| [`designer-tab`](#designer-tab) | Hub UI | `GET`, or `POST` with `hubData` | Resource |
| [`landing-card`](#landing-card) | Hub UI | `GET` | None |
| [`detail-panel`](#detail-panel) | Hub UI | `GET`, or `POST` with `hubData` | Resource and node |
| [`action`](#action) | Hub UI | Any | Resource |
| [`form`](#form) | Hub UI, in a `form` block | `POST`, `PUT` or `PATCH` | None, resource, or resource and node |
| [`wizard`](#wizard) | Hub UI, in a `wizard` block | `GET` `readOnly` state, and a `POST`, `PUT` or `PATCH` save | As for a form |
| [`decorator-views`](#decorator-views) | Hub UI | No route | Decorators |
| [`diagram-lens`](#diagram-lens) | Hub UI | `GET` | Resource |
| [`search-provider`](#search-provider) | Hub UI search | `POST`, `readOnly` | The query |
| [`chat`](#chat) | Hub UI, one chat that the operator chooses: a page and a view of the inspector | `POST` | A resource or a namespace, only when the user shares it, and the route's `hubData` |
| [`commands`](#commands) | CLI and MCP | Any | Command input |

## Shared fields

Each extension point, except `decorator-views`, `diagram-lens` and `form`, is a list of entries with these fields:

| Field | Required | Rule |
|---|---|---|
| `id` | Yes | Lowercase letters, digits and `-`, starting with a letter. Unique in its extension point |
| `title` | Yes | The label that the UI shows. It is the heading of the slot. A blocks reply `title` shows under it. On a `screen`, a reply `heading` replaces it |
| `route` | Yes | The `id` of a route in `routes` |

CALM Hub does not start if an entry names a route that is not declared, if a `screen` or
`landing-card` names a route that is not `GET`, or if a `designer-tab` or `detail-panel` names a route
that is not `GET` and has no [`hubData`](extension-access.md#let-calm-hub-send-the-data).

The UI calls the route through `/api/calm/extensions/<id>/api/<path>`, with the caller's
credentials. The route `scope` decides who can call it (see
[Extension access](extension-access.md)). A user who does not have the scope sees the
contribution, but the call fails.

### Context

The UI sends the context as query parameters. A route path can also use these names as
placeholders, for example `/namespaces/{namespace}/{resourceType}/{resourceId}`. A placeholder
value must not be empty or `.`, or contain `..`, `/`, `\`, `%`, `@`, a look-alike of `/`, `\`, `.`, `%`,
`@` or `;`, a code point whose NFKC form contains `/` or `\` (such as U+2100, `a/c`), a control character or a lone surrogate, because CALM Hub refuses these in a path. A context value must
not contain a control character or a lone surrogate, because the UI sends it in the query. The UI
hides an action whose path gets such a value. Thus use `resource` only as a query parameter.

| Parameter | Value | Sent to |
|---|---|---|
| `namespace` | The namespace of the open resource | `designer-tab`, `diagram-lens`, `detail-panel`, `action` |
| `resource` | `<type>/<id>`, for example `architectures/1` or `patterns/2`. Not for a path | `designer-tab`, `diagram-lens`, `detail-panel`, `action` |
| `resourceType` | `architectures` or `patterns` | `designer-tab`, `diagram-lens`, `detail-panel`, `action` |
| `resourceId` | The resource id, for example `1` | `designer-tab`, `diagram-lens`, `detail-panel`, `action` |
| `version` | The version on screen, for example `1.0.0` | `designer-tab`, `diagram-lens`, `detail-panel`, `action` |
| `selectedElement` | The `unique-id` of the selected node or relationship | `designer-tab` and `action`, when you select an element or a link names one with `?node=<unique-id>`. `detail-panel`, for a selected node only. A change of tab or version clears a clicked selection. `diagram-lens` gets it only when its route path names `{selectedElement}`, because the lens marks a selection with no request |

CALM Hub checks the format of a `{namespace}` or `{domain}` path value, and checks the route `scope`
against the value that the scope needs. It checks no other path value. A user can send any value,
so check that the user may see the data that you return (see [Extension access](extension-access.md#what-hub-checks)).

## screen

A full page, at `/extensions/<extension id>/<screen id>`. An extension can have more than one
screen. Declare them in one manifest, not as one extension for each screen, so that they show
together under the extension `name`.

```json
"contributes": {
  "screen": [
    { "id": "releases", "title": "Releases", "route": "screen" },
    { "id": "calendar", "title": "Release calendar", "route": "calendar" },
    { "id": "release", "title": "Release", "route": "release", "menu": false }
  ]
}
```

- The route returns [blocks](extension-blocks.md).
- From the menu or the home page, a screen gets no context. A
  [screen link](extension-navigation.md#screen) can give it a resource or a namespace as context,
  and view parameters. The route gets them in the query, and can name `{namespace}` in its path.
- The side menu has a group for each extension that has a screen, with the extension `name` as its
  label and a link to each screen. The home page card of the extension has the same links.
- A screen with `"menu": false` is a record page, such as one release: the menu and the home page
  card leave it out, and a [screen link](extension-navigation.md#screen) opens it. An extension
  whose screens all have `"menu": false` has no menu group, and no card unless it has a
  `landing-card`. The reply can name the page with a [`heading`](extension-blocks.md#the-reply).
- A screen with `"menu": "caller"` shows in the menu and on the card only for the users that the
  service picks. See [Menu entries for each caller](#menu-entries-for-each-caller).
- The menu and the home page show the extensions in the order of `calm.extensions."<id>".order`, and
  the screens in the order of the manifest. Two extensions can use the same screen `title`: each
  link is in the group of its extension.
- The page address keeps the filters of its tables, so Back, a reload and a link show the same rows
  (see [Filters in the page address](extension-blocks.md#filters-in-the-page-address)).

### Menu entries for each caller

The service can decide for each user which screens, and whether the [chat](#chat), show in the menu
and on the home page card, for example admin pages for admins only. Mark those entries
`"menu": "caller"`, and name a menu route in `menuRoute`:

```json
"menuRoute": "menu",
"routes": [
  { "id": "menu", "method": "GET", "path": "/menu", "scope": "authenticated", "readOnly": true }
],
"contributes": {
  "screen": [
    { "id": "releases", "title": "Releases", "route": "screen" },
    { "id": "admin", "title": "Release admin", "route": "admin", "menu": "caller" }
  ]
}
```

CALM Hub UI calls the menu route one time when it loads, with the identity assertion of the user.
The reply lists the `"caller"` screens and chat entries that show for that user. Each list is
optional:

```json
{ "screens": ["admin"], "chats": ["assistant"] }
```

- While the reply loads, and when the call fails, the `"caller"` entries do not show. The other
  entries always show.
- An id that is not a `"caller"` entry of the extension in that list has no effect. A screen and a
  chat entry can have the same id, so `screens` never shows a chat.
- This hides a link only. A link to the screen still opens it, search and the inspector still open
  the chat, and the route `scope` still controls access. Check each call in the service.
- The menu route must be a `GET` `readOnly` route with no path parameters. A manifest with a
  `"caller"` screen or chat entry needs `menuRoute`, and a `menuRoute` needs one of them.
- The service must get the identity assertion, so `send-identity=false` is not allowed with a
  `menuRoute`.

#### Chat for each caller

`"menu": "caller"` hides only the chat links. To give the chat to some users only, for example a
pilot group, give the chat entry `"availability": "caller"`:

```json
{ "id": "assistant", "title": "Ask Atlas", "route": "chat", "availability": "caller" }
```

- The UI then shows the chat in the menu, on the card, in the inspector, in search and at `/chat`
  only when the `chats` list of the menu route reply names the entry.
- While the reply loads, and when the call fails, the chat does not show. `/chat` tells the user
  that the chat is loading, could not be loaded, or is not available to them.
- A chat entry with `availability` needs a `menuRoute`. It can also have `menu`: then the menu and
  the card follow both.
- This hides the chat only. The route `scope` still controls access, and the service must still
  check each message.

## The inspector

Actions, designer tabs and detail panels show in the **inspector** beside the diagram of an
architecture or a pattern. Open it with the **Details & extensions** handle on the right edge of the
diagram. The handle has its own rail and does not cover view controls. On a wide screen, a click on a node also opens it, and the close button closes it. On a narrow screen, it fills the screen, and **Back to diagram** or Escape closes it.
The diagram, its viewport and the selection stay when the inspector opens and closes.

The inspector has one view menu, with **Details** first. Each extension name groups its resource
views (`designer-tab`), then its node views (`detail-panel`), in manifest order within each kind.
The menu has a filter when there are more than five extension views. Select one view at a time;
the extension's actions stay above it. An extension with only actions has an **Actions** entry.
The open tab and the chosen view of each extension are not in the URL, so a copied link does not
carry them. A reload, Back and Forward open the inspector again on the tab and view of that page: CALM Hub keeps them for each
browser history entry in session storage, as it keeps the selected node. The chosen views and the state of each view
also stay when the screen changes between the wide and the narrow layout, for example when you turn a tablet. An open
confirmation stays open on top, with focus on **Cancel**.

- With no selection, the inspector shows the whole resource. **Clear selection** goes back to it.
- A view sends no request until it shows. A view that you leave, and a closed inspector,
  keep their state and send no request. They load again when they show, if the context changed or an
  action changed their data.
- When the selection changes, the visible view loads again. It shows "Loading" until the new reply, not
  the data of the element that you selected before.
- A view that fails shows its error and **Try again** in its own section. The other views stay.
- The inspector shows no extension for a document that you drop on the page, because it has no
  resource.
- A link opens the inspector on an extension with `?extension=<extension id>`, or on the first
  extension with `?extension=`. A link that the browser has not shown before shows its first view. Hub changes an old `?tab=extensions` link to `?extension=`, and keeps
  the other parameters, such as `node`.
- The inspector opens at 384 pixels, and the user can drag its left edge. An extension can ask for
  another width with `inspectorWidth`, an integer from 320 to 1600, at the top level of its manifest.
  The inspector then opens at that width while it shows the extension's views, or the chat when the
  extension is the chat provider. Each extension keeps its own resize for the session, also one
  without `inspectorWidth`. CALM Hub keeps the inspector within 60% of the window.
- On a wide screen, each link that names the selected node with `node`, and Back or Forward to one,
  opens the inspector again, also a link to the page that shows. Closing the inspector and selecting
  another node keep the open extension and its chosen view.

## designer-tab

A view of the resource in the [inspector](#the-inspector).

```json
"contributes": { "designer-tab": [{ "id": "releases", "title": "Releases", "route": "tab" }] }
```

- The route returns blocks. It gets the selected node or relationship, if there is one.
- The route can be a `GET`, or a `POST` with [`hubData`](extension-access.md#let-calm-hub-send-the-data):
  CALM Hub then reads the data, such as the resource version or the patterns of the namespace, with
  the scope of the user and sends it as the body.
- The UI hides a designer tab whose route path needs a placeholder other than `namespace`,
  `resourceType`, `resourceId`, `version` and `selectedElement`, such as `{resource}`. CALM Hub logs a
  warning for such a tab at start up.

## landing-card

A compact card in the **Extensions** section of the home page.

```json
"contributes": { "landing-card": [{ "id": "health", "title": "Release health", "route": "card" }] }
```

- Hub calls only the first `landing-card` of an extension whose route path has no placeholder.
- The card shows the extension `name` and `provider`, and a headline from the reply: the first
  three valid items of the first `stats` block. A valid item has a string `label` and a string or number
  `value`. Hub ignores other items. If a card cannot render, it shows an error and the other cards stay.
  With no valid item in the first `stats` block, it shows the text of the first
  `alert` block, on one line. Hub does not show other blocks on the card.
- A card gets no context. If the call fails, the card shows no headline.
- Under the headline, the card has a link to each [screen](#screen) of the extension. A card with
  no screen has no link.
- An extension with a `screen` and no `landing-card` also gets a card, with no headline.

## detail-panel

A view of the selected node in the [inspector](#the-inspector). With no node selected, the panel
shows its title and a hint to select a node.

```json
"contributes": { "detail-panel": [{ "id": "release", "title": "Release info", "route": "element" }] }
```

- The route returns blocks. `selectedElement` is the `unique-id` of the node.
- The route can be a `GET`, or a `POST` with [`hubData`](extension-access.md#let-calm-hub-send-the-data),
  as for a [designer tab](#designer-tab). `selectedElement` stays in the query.
- Hub calls the route again when you select another node.

## action

A button in the extension's section of the [inspector](#the-inspector). Actions show only there, not on the home page, so each call has a resource context.

```json
"routes": [{ "id": "request-review", "method": "POST", "path": "/reviews", "scope": "authenticated" }],
"contributes": { "action": [{ "id": "request-review", "title": "Request release review", "route": "request-review" }] }
```

- The route can use any method. For a method other than `GET` and `DELETE`, the context also goes
  in the JSON body.
- Hub asks the user to confirm when the route is not `readOnly`. The dialog shows the namespace,
  resource, version and element that the call will send. These are the values at the time of the
  click, also when the page changes before the user confirms. Cancel has the focus when the dialog
  opens, so Enter does not run the call.
- Hub does not cancel a confirmed call when the user changes the selection or leaves the page. The
  button stays disabled until the call ends, also when its section closes and opens again.
- The action shows only when the context gives a value for each placeholder in the route path.
  An action that needs only `{selectedElement}` shows disabled, with a hint, until you select a node. It also shows disabled when Hub refuses the node id in a path, for example an id with `/`, `@` or `%`.
- An action does not accept user input, and Hub does not show its reply. For user input, use a
  [form](#form). A call in flight
  shows `<title>: running…`. A call that succeeds
  shows `<title>: done.`, and a failed call shows "Extension request failed." The message stays
  when the section closes and opens again. For a `readOnly` route, it goes when the context changes.
  For a write, it stays until the action runs again, and names its target when the context has
  changed, for example `Request release review: done (demo architectures/1 1.0.0).`
- A read-only Hub leaves out an action whose route changes data and is not `readOnly`.

## form

A form that Hub draws from the manifest. A `screen`, `designer-tab` or `detail-panel` reply places
it with a [`form` block](extension-blocks.md#form). No extension code runs in the browser.

```json
"routes": [{ "id": "review-node", "method": "POST", "path": "/forms/reviews", "scope": "authenticated" }],
"contributes": {
  "form": [{
    "id": "review-node",
    "title": "Request a node review",
    "route": "review-node",
    "target": "element",
    "submitLabel": "Request review",
    "fields": [
      { "id": "reviewType", "type": "choice", "label": "Review type", "required": true,
        "options": [{ "value": "security", "label": "Security" }, { "value": "cost", "label": "Cost" }] },
      { "id": "note", "type": "multiline", "label": "What to check", "required": true, "minLength": 10, "maxLength": 500 },
      { "id": "days", "type": "number", "label": "Due in days", "integer": true, "minimum": 1, "maximum": 30, "default": 5 },
      { "id": "urgent", "type": "checkbox", "label": "Urgent" }
    ]
  }]
}
```

| Field | Required | Rule |
|---|---|---|
| `id`, `title`, `route` | Yes | As the [shared fields](#shared-fields). The route must be `POST`, `PUT` or `PATCH`, without `hubData`. Only this form can name it |
| `description` | No | Shows under the title |
| `target` | No | `none` (the default), `resource` or `element`. A route path can use only the [context](#context) names that the target gives: none, `namespace`, `resourceType`, `resourceId` and `version`, and also `selectedElement` for `element` |
| `submitLabel` | No | The label of the send button. The default is `Submit` |
| `fields` | Yes | 0 to 20 fields. A form with no fields shows its title, description, target and button, and sends `"input": {}`. Use it for a write that needs only a confirmation |

Each field has an `id` (a letter, then up to 63 letters, digits, `_` or `-`), a `type` and a
`label`. `help`, `required` and `default` are optional. The other rules depend on the type:

| Type | Control | Rules | Hub sends |
|---|---|---|---|
| `text` | One line | `minLength`, `maxLength`, at most 1000 | A string with no control character |
| `multiline` | A text area | `minLength`, `maxLength`, at most 10000 | A string. Tab and line breaks are allowed |
| `number` | A number box | `minimum`, `maximum`, `integer` | A JSON number. With `integer`, a whole number from -9007199254740991 to 9007199254740991, the range that JavaScript holds exactly. The limits and the `default` must be in this range too. Each limit and `default` must be the number that JavaScript writes for it, so that the UI and CALM Hub check one number: CALM Hub refuses `0.30000000000000001`, which JavaScript writes as `0.3`, and `4.9e-324`, which it writes as `5e-324` |
| `choice` | A list, or a search box with `optionsFrom` | Exactly one of `options`: 1 to 50 `{ value, label }`, each value once, or [`optionsFrom`](#options-from-a-route) | One of the option values. With `optionsFrom`, one line of text of at most 1000 characters |
| `checkbox` | A check box | None. `required` means the box must be ticked | `true` or `false` |
| `file` | A [file picker](#files) | `accept` (required), `maxBytes`, `multiple`. No `default` | `{ name, type, size, content }`, or a list of them with `multiple` |

CALM Hub does not start if a form breaks these rules, for example a rule that does not fit its
type, a `minimum` above the `maximum`, or a `default` that the field refuses.

### Files

```json
{ "id": "evidence", "type": "file", "label": "Evidence", "required": true,
  "accept": ["application/pdf", "image/png"], "maxBytes": 524288 }
```

| Rule | Meaning |
|---|---|
| `accept` | Required. 1 to 10 media types from the table below, with no wildcard. An operator can allow fewer with `calm.extensions.file-types` |
| `maxBytes` | Optional. The largest file. The files of a form, in base64, must fit in the extension's `max-request-bytes`, less a reserve for the rest of the body: 8 KiB, 3 bytes for each character that a `text`, `multiline` or `choice` field can hold, and 1 KiB for each file. CALM Hub does not start if they do not. With no `maxBytes`, CALM Hub sets the most that fits |
| `multiple` | Optional. The field takes up to 5 files. The default is one |

CALM Hub checks the type from the bytes, so it takes only the types it can detect:

| Type | Name in messages | CALM Hub checks |
|---|---|---|
| `application/pdf` | PDF | `%PDF-` at the start |
| `image/png`, `image/jpeg`, `image/gif`, `image/webp` | PNG, JPEG, GIF, WebP | The image signature |
| `text/plain`, `text/csv` | plain text, CSV | UTF-8 with no control character but a tab and line breaks. The two look the same in the bytes |
| `application/vnd.openxmlformats-officedocument.presentationml.presentation` | PowerPoint | A `.pptx` file: see below |
| `application/vnd.openxmlformats-officedocument.wordprocessingml.document` | Word | A `.docx` file: see below |
| `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` | Excel | A `.xlsx` file: see below |

An Office file is a ZIP archive. CALM Hub reads only the names in its directory and never unpacks it.
The archive must hold `[Content_Types].xml` and the main part: `ppt/presentation.xml`,
`word/document.xml` or `xl/workbook.xml`. CALM Hub also refuses:

- A ZIP64 or split archive, a comment, two entries with the same name, and bytes before, between or
  after the entries. A data descriptor must have the sizes that the directory gives. Each entry must be where the directory says, with the same name.
- A part named `vbaProject.bin` or an Excel macro sheet.
- A file name that does not end in the extension of its type: `.pptx`, `.docx` or `.xlsx`, in upper or
  lower case ASCII letters. So `report.xlsm` gets "Rename the file to end in .xlsx."

These checks are on part names only. They do not prove that the file has no macros or other active
content, such as a renamed VBA project, OLE objects, ActiveX controls or a remote template. CALM Hub
also does not limit the unpacked size. The backend must:

- Treat the content as untrusted, and limit the unpacked size if it unpacks the file.
- Save the file with the extension of its `type`, never the extension of its name. The name is
  untrusted display text, also after the check of its extension.

A PowerPoint show or template has the same parts, so it passes as PowerPoint once its name ends in
`.pptx`. The legacy binary
formats (`.ppt`, `.doc`, `.xls`) are not in the list.

The form endpoint stays JSON. The UI reads each file and sends it in the input, and Hub sends it on
in the same shape: `"evidence": { "name": "review.pdf", "type": "application/pdf", "size": 48213, "content": "<base64>" }`.

- Hub checks the base64, the size and the type from the bytes, not from the name or the browser.
  The name must be one line of at most 255 characters, with no folder, `:` or bidi control.
- The extension must use the file name only as untrusted display text, never as a path.
- Hub never stores a file or puts it in a log. The audit record names only the field, the type and
  the size of each file (`files`).
- The draft holds a file in memory only. After a reload the user picks it again.
- Base64 makes the body about a third larger, so the default `max-request-bytes` (1 MiB) takes a
  file of about 750 KB, less for a form with long text fields. An operator raises it for an
  extension that takes larger files.

### Options from a route

A `choice` can get its options from the extension, for a list that is too long for the manifest:

```json
"routes": [{ "id": "find-teams", "method": "GET", "path": "/teams/{namespace}", "scope": "read", "readOnly": true }],
"fields": [
  { "id": "team", "type": "choice", "label": "Owning team", "required": true,
    "optionsFrom": { "route": "find-teams", "query": "q" } }
]
```

- The route must be a `GET` with `readOnly`. Its path can use only the context names that the form
  target gives. A form route and other dedicated routes cannot be an `optionsFrom` route.
- As the user types, the UI calls the route through the proxy with the form target and the text in
  the `query` parameter. The route replies `{ "options": [{ "value": "...", "label": "...", "description": "..." }] }`,
  with at most 50 options. The UI shows the label and the description, and sends the value.
  Typed text does not change the value: only a pick does. When the user leaves the box or presses
  Escape, it shows the chosen value again.
- `query` must not be a context name: `namespace`, `resource`, `resourceType`, `resourceId`,
  `version` or `selectedElement`.
- CALM Hub does not hold the list, so it checks only that the value is one line of text. The
  backend must check it.

### What the backend gets

The UI sends the form to `POST /api/calm/extensions/<id>/forms/<form>`, not through the generic
proxy. Hub checks the target and the input with the rules of the manifest, then calls the form
route with this body:

```json
{
  "submission": "6f1c1d0e-3b0a-4c43-9d6c-2b0a8f8d1a10",
  "context": { "namespace": "demo", "resource": "architectures/1", "resourceType": "architectures", "resourceId": "1", "version": "1.0.0", "selectedElement": "database" },
  "input": { "reviewType": "security", "note": "Check the failover", "days": 5, "urgent": false }
}
```

- `input` holds only the declared fields that have a value, in field order. User input never goes
  in `context`, in the path or in the query.
- `context` is the target. Hub derives `resource`. A `none` form gets `{}`. The UI keeps the
  target that the user started to edit: when the selection changes, the form names both targets
  and asks before it sends to the new one. On a `screen`, the user chooses the target. A screen
  link with a resource context fills the choice. A namespace alone does not.
- The route `scope`, `readOnly`, the confirmation dialog, the audit record and the limit of calls in
  flight are the same as for an [action](#action). A read-only Hub refuses a form whose route is not
  `readOnly`.
- A command or another contribution cannot name a form route, and the generic proxy refuses it
  with `404`. Thus the CLI, MCP and other clients cannot skip these checks.

### Replies

Reply `2xx` only when the backend saved the input. The UI shows `message` from a JSON reply. For a
route that is not `readOnly`, it then loads the other contributions of the extension again.

| Reply | The UI shows | Input |
|---|---|---|
| `2xx` | "Sent", `message`, and the `next` link | Cleared |
| `4xx`, with `title` or `error`, and `detail` | "Not saved", and the message | Kept |
| `422` with `fields`, for example `{ "fields": { "note": "Name the release." } }` | Each message on its field | Kept |
| `5xx`, a timeout, or no reply | "It may have been saved". The button changes to **Send again** | Kept |

A `2xx` JSON reply can name the next page in `next`, a [link](extension-navigation.md) with a
`label`, for example `{ "message": "Review requested.", "next": { "label": "Open the review", "screen": { "extension": "reviews", "screen": "review", "params": { "id": "r-42" } } } }`.
CALM Hub checks it as it checks a search result, and leaves it out when it is not valid or names a
namespace that the user cannot read. The UI shows it as a link after "Sent" and does not open it
by itself.

A `2xx` JSON reply can also have a [`proposal`](#proposals): a CALM document for the user to review
and save. The UI shows a **Review** button after "Sent". A wizard step reply can have one too.

Hub sets the `Calm-Extension-Dispatch` header on each reply: `not-sent` when Hub refused the call,
`sent` for a backend reply, and `unknown` when the backend failed or did not reply in time. A
backend cannot set it. A **Send again** with the same input and target keeps the `submission`
id. Use it to find a duplicate, and reply as for the first submission. While the outcome is unknown,
the form does not send changed input or another target. The user can change the input back, or
check the backend and then forget the earlier submission. After that, the changed input gets a new
id. If Hub refuses a **Send again** before it sends it, for example because the extension is busy,
the outcome of the first send stays unknown and the id stays the same. Hub never sends a form again
by itself.

## wizard

A guided flow: an ordered list of steps, each a set of fields or forms. A `screen`, `designer-tab`
or `detail-panel` reply places it with a [`wizard` block](extension-blocks.md#wizard). The
extension keeps the data. Hub draws the steps and their progress, fills the saved values, saves a
step and moves the user to the next one.

```json
"routes": [
  { "id": "onboarding-state", "method": "GET", "path": "/onboarding/{namespace}/{resourceType}/{resourceId}", "scope": "read", "readOnly": true },
  { "id": "onboarding-save", "method": "PUT", "path": "/onboarding/{namespace}/{resourceType}/{resourceId}", "scope": "write" }
],
"contributes": {
  "wizard": [{
    "id": "onboard-service",
    "title": "Onboard a service",
    "target": "resource",
    "state": "onboarding-state",
    "route": "onboarding-save",
    "steps": [
      { "id": "owner", "title": "Owner", "fields": [{ "id": "team", "type": "text", "label": "Owning team", "required": true }] },
      { "id": "risk", "title": "Risk", "forms": ["risk-rating"] },
      { "id": "confirm", "title": "Confirm", "description": "Send the service for approval.", "fields": [] }
    ]
  }]
}
```

| Field | Required | Rule |
|---|---|---|
| `id`, `title`, `description`, `target` | `id` and `title` | As for a [form](#form). The `id` has at most 64 characters, so that a link can name the wizard |
| `state` | Yes | A `GET` `readOnly` route that returns the progress and the saved values |
| `route` | Yes | A `POST`, `PUT` or `PATCH` route, without `hubData`, that saves a step |
| `steps` | Yes | 1 to 20 steps, in order. Each has an `id` (at most 64 characters), a `title`, an optional `description`, and exactly one of `fields` (0 to 20 [form fields](#form), with the same rules) or `forms` (1 to 5 ids from `contributes.form`) |

- The paths of both routes can use only the [context](#context) names that the target gives.
- A wizard sends to the context of its slot, with no target chooser. On a `screen` with no context,
  or with a namespace alone, a `resource` or `element` wizard says that it needs a target.
- A step with `fields` cannot have a `file` field. To take files in a step, give it a form with
  `forms`.
- Both routes are dedicated: no command, other contribution, the generic proxy or MCP can call them.
- A read-only Hub leaves out a wizard whose save route is not `readOnly`.
- CALM Hub does not start if a wizard breaks these rules.

### Progress and saved values

The UI reads the state through `GET /api/calm/extensions/<id>/wizards/<wizard>/state`, with the
target in the query. Hub calls the `state` route with the target in its path and query, and
expects:

```json
{
  "steps": {
    "owner": { "status": "done", "values": { "team": "Payments" } },
    "risk": { "status": "blocked", "message": "Waiting for the owner" }
  },
  "current": "risk"
}
```

- `status` is `todo`, `done` or `blocked`, with an optional `message`. A step with no entry is `todo`.
- Hub drops the steps, `values` and `current` that the wizard does not have, and refuses a reply
  whose `steps` or `status` it cannot read (`502`). A value that its field refuses shows with its error.
- The UI opens `current`, or else the first step that is not `done`. The user can open any step
  that is not `blocked`.
- A step with `forms` shows each form, which saves through the form endpoint. The step status still
  comes from `state`.

### Saving a step

The UI sends a step with fields to `POST /api/calm/extensions/<id>/wizards/<wizard>/steps/<step>`.
Hub checks the target and the input with the step fields, then calls the save route with the rules,
confirmation, audit and [replies](#replies) of a form. The body has the step id:

```json
{ "submission": "6f1c...", "step": "owner", "context": { "namespace": "demo", "resource": "architectures/1", "resourceType": "architectures", "resourceId": "1", "version": "1.0.0" }, "input": { "team": "Payments" } }
```

- After a `2xx`, the UI loads `state` again and opens the next step that is not `done`. A step with
  no fields shows only its button.
- When every step is `done`, the UI shows the wizard as complete, with the `message` and the
  `next` link of the last save.
- Input that the user has not saved stays in memory for each step, as a form draft does. It never
  goes in the URL, history state or `localStorage`.
- On a `screen`, a link can open a step, and the address names the open step (see
  [Open a step from a link](extension-blocks.md#open-a-step-from-a-link)).

## decorator-views

Badges and legend rows on the diagram, drawn from decorators. A decorator view has no route and no
backend.

```json
"contributes": {
  "decorator-views": [{
    "id": "release-risk",
    "match": { "type": "release-risk" },
    "label": "Release risk",
    "overlay": { "status": "/risk", "map": { "low": "ok", "medium": "warn", "high": "error" }, "default": "info", "label": "/summary" }
  }]
}
```

See [Decorator views](decorator-views.md) for the fields and the built-in views.

## diagram-lens

Another picture of the architecture on the **Diagram** tab, such as a C4 or an
ArchiMate® view. The lens shows in the lens list of the tab, under
**Extensions**, with the extension name. Its route returns a graph, and CALM
Hub lays it out and draws it with the shapes of the lens **notation**. No
extension code runs in the browser. The
[C4 extension](https://github.com/finos/architecture-as-code/tree/main/calm-hub-extensions/c4)
is a full example, with its manifest, notation and service. The
[ea-layers extension](https://github.com/finos/architecture-as-code/tree/main/calm-hub-extensions/ea-layers)
is a smaller one, in the ArchiMate® notation.

```json
"diagram-lens": [{
  "id": "c4", "title": "C4", "route": "lens",
  "appliesTo": { "resourceTypes": ["architectures"] },
  "params": {
    "level": { "values": ["context", "container", "component", "deployment"], "default": "context" },
    "scope": { "pattern": "^[^\\p{Cc}]{1,128}$" }
  },
  "notation": "notation.json"
}]
```

| Field | Required | Rule |
|---|---|---|
| `id` | Yes | Lowercase letters, digits and `-`, starting with a letter. Unique in all enabled extensions, and not `calm` or `json`, which are the lenses of CALM Hub. The URL names the lens with `?lens=<id>` |
| `title` | Yes | The name in the lens list |
| `description` | No | The tooltip in the lens list |
| `route` | Yes | A `GET` route, or a `POST` route with [`hubData`](extension-access.md#let-calm-hub-send-the-data). Its path can use only the parameters that a designer tab can fill |
| `appliesTo` | No | `resourceTypes`: `architectures`, `patterns` or both. The default is both |
| `params` | No | The view parameters of the lens, each with `values` or a `pattern`, and an optional `default`. A `pattern` is a regular expression in Unicode mode, so a class such as `\p{Cc}` works. CALM Hub keeps them in the URL and sends them in the query. `tab`, `lens`, `node`, `extension`, `exact`, `type`, `schema`, `q` and the context names are reserved |
| `notation` | Yes | The name of a JSON file in the extension folder, next to `extension.json`, with the shapes, edge markers and styles. See below |

### Notation

The notation file ships with the extension. CALM Hub checks it against
`GET /api/calm/extensions/schema/0/notation.schema.json` when it starts, and
does not start if it is missing or not valid. The UI reads it from
`GET /api/calm/extensions/<id>/lenses/<lens>/notation` when the lens first
opens.

```json
{
  "shapes": { "Person": { "viewBox": [0, 0, 200, 220], "parts": [ … ], "slots": { … } } },
  "styles": { "elements": [{ "tag": "Person", "shape": "Person", "background": "#08427b", "color": "#ffffff" }] }
}
```

| Part | Content |
|---|---|
| `shapes` | Your shapes. A `viewBox`, and `parts`: `path`, `rect`, `circle`, `ellipse`, `line`, `polyline` or `polygon`. A part paints with `background`, `stroke`, `color`, `accent`, `none` or a hex colour, and can be `pin`ned to a corner so that it keeps its size. `resize` is `stretch`, `aspect` or `nine-slice` with `insets`. `slots` are boxes for the `label`, `metadata`, `description`, custom `fields`, or a `list` of `sections`. `ports` are `outline` or named points |
| `markers` | Your edge ends, drawn pointing right |
| `styles` | `elements`, `relationships` and `groups`, each keyed by `tag`. Styles apply in order, and a later style overrides what it sets. An element style sets `shape`, `background`, `color`, `stroke`, `accent`, `strokeWidth`, `border`, `opacity`, `icon`, `metadata`, `description`, a `label` for the diagram key, and `dark` colours. A relationship style sets `color`, `thickness`, `style`, `routing`, `start` and `end` markers |

Every notation can also name the shapes and markers of the **core notation** of
CALM Hub (`GET /api/calm/extensions/notations/core`): the shape `Box`, and the
markers `arrow`, `open-arrow`, `hollow-triangle`, `diamond`, `hollow-diamond`,
`dot` and `hollow-dot`. Use `core/<name>` when your notation has its own shape
or marker with that name. A shape has no text, image, link, style sheet or filter: text
goes in slots, and an `icon` is a `data:` PNG, JPEG or SVG image up to 32 KB.

### The reply

The route returns JSON that matches
`GET /api/calm/extensions/schema/0/lens.schema.json`:

```json
{
  "hubApi": 0, "kind": "graph", "layout": { "algorithm": "layered", "direction": "down" },
  "graph": {
    "groups": [{ "id": "shop", "label": "Shop", "tags": ["Boundary"] }],
    "nodes": [
      { "id": "customer", "label": "Customer", "tags": ["Person"], "calm": ["customer"] },
      { "id": "api", "label": "Orders API", "metadata": "[Container: Java]", "tags": ["Container"], "group": "shop",
        "calm": ["orders-api"], "link": { "params": { "level": "component", "scope": "api" } } }
    ],
    "edges": [{ "id": "e1", "source": "customer", "target": "api", "label": "Places orders" }]
  },
  "controls": [{ "type": "segmented", "param": "level", "items": [{ "value": "context", "label": "Context" }] }],
  "panels": [{ "title": "Notes", "blocks": [{ "type": "alert", "tone": "warning", "text": "…" }] }]
}
```

- `tags` choose the styles of a node, an edge or a group.
- `calm` names the CALM `unique-id`s that the element stands for: nodes, or
  relationships for an edge. A click selects the first one on the CALM
  diagram, and CALM Hub draws the [decorator views](decorator-views.md) of
  all of them on the element. Name only what the element draws: a decorator of
  an id in `calm` shows on that element. Leave out an id that is not in the
  open architecture. `calm` has at most 32 ids, so an element that stands for more cannot name them all.
  CALM Hub counts a decorated id that no element names as not shown, on the diagram.
- A `link` sets view parameters, opens a CALM Hub page or opens an `https` URL. A link to a CALM
  Hub page opens only with a `version`. It can also name an `element` and an `extension`, as a
  [Hub destination](extension-navigation.md#hub) does. A link to another page shows
  **Back to &lt;page&gt;** on that page.
- A control can name its `value`: the value that the reply was drawn with,
  when the request named none. For example, the C4 service draws the first
  system when the URL names no `scope`, and its list shows that system.
- `layout` is `layered`, `tree`, `radial`, `force`, `stress`, `rectpacking`,
  `box`, or `fixed` with a `position` on each node.
- A reply has at most 500 nodes, 2,000 edges and 200 groups.

CALM Hub checks the reply before it lays it out. A reply that is not valid, or
that has a control for a parameter that the lens does not declare, shows the
first fault in the lens. A `4xx` reply with `application/problem+json` shows
its `title` and `detail`. When CALM Hub draws the graph:

- A part with no `fill` is not filled. A part with no `stroke` uses the
  `stroke` of the style.
- A `grow` slot and each `list` slot take the height of their text, and the
  shape grows inside the band of that slot. An `aspect` shape does not grow.
- A shape with a slot named `icon` shows the `icon` of the style there. Other
  shapes show it at the top left.
- An edge with no `end` in its style ends with `arrow`. Set `"end": "none"`
  for an edge with no end, such as an association. Its `technology` shows
  in brackets under the `label`.
- `fixed` positions are in pixels, and each group fits around its members.
  An edge to a group, and an edge with `direct` routing, is a straight line.
- A click on a node follows its `link` and selects its first `calm` id. A link
  can set only the parameters that the lens declares, with allowed values.
- A click on an entry of the diagram key dims the elements with that tag.

## search-provider

Adds a group of results from the extension to the CALM Hub search page. The page shows the
catalogue results first, then one group for each provider, with the entry `title` as its heading.

```json
"routes": [{ "id": "search", "method": "POST", "path": "/search", "scope": "authenticated", "readOnly": true }],
"contributes": { "search-provider": [{ "id": "releases", "title": "Releases", "route": "search" }] }
```

The route must be a `readOnly` `POST` with no path parameters and no `hubData`. Only CALM Hub calls
it, through `GET /api/calm/extensions/<id>/search/<provider>?q=<query>&cursor=<cursor>`. The generic
proxy and MCP get `404` for this route, and CALM Hub does not start if a command or another entry
also names it. Thus a caller cannot skip the checks below. The search endpoint is a `GET`, so it
also works on a read-only Hub.

CALM Hub sends this body:

| Field | Value |
|---|---|
| `hubApi` | The `hubApi` of the manifest |
| `query` | The search text: 1 to 200 characters, with no control characters |
| `limit` | `10`. A reply with more results is not valid |
| `cursor` | The `next` value of the page before. Not sent for the first page. It comes from the browser, so check it |

The provider replies `200` with this body:

```json
{
  "hubApi": 0,
  "results": [{
    "id": "2.4.0",
    "title": "Release 2.4.0",
    "summary": "order-service at 40%",
    "namespace": "demo",
    "link": { "hub": { "namespace": "demo", "type": "architectures", "id": "1", "version": "1.0.0" } }
  }],
  "next": "10"
}
```

| Field | Required | Rule |
|---|---|---|
| `hubApi` | Yes | The `hubApi` of the manifest |
| `results` | Yes | At most 10 results |
| `next` | No | The cursor of the next page. It must fit in the request for the next page (see below). Leave it out on the last page |
| `id` | Yes | A string of at most 256 code points, unique in the results. CALM Hub leaves out the result when the `id` is missing, not a string, blank (empty or white space only), longer, or has an ASCII control character (U+0000–U+001F or U+007F) |
| `title` | Yes | A string of at most 300 code points. It is the text of the link. CALM Hub leaves out the result when the `title` is missing, not a string, blank (empty or white space only), longer, or has an ASCII control character (U+0000–U+001F or U+007F) |
| `summary` | No | A string of at most 1000 code points. When the `summary` is missing, null, not a string, blank (empty or white space only), longer, or has an ASCII control character (U+0000–U+001F or U+007F), CALM Hub keeps the result without a summary. It does not shorten a long summary |
| `namespace` | No | The CALM Hub namespace of the record |
| `link` | No | A [destination](extension-navigation.md#destinations) without a label: an `href`, a `hub` page or an extension `screen`. The `title` is its text |

A length counts Unicode code points, as JSON Schema `maxLength` does, so an emoji is one character.

The UI sends `next` back in the URL of the request for the next page,
`GET /api/calm/extensions/<id>/search/<provider>?q=<query>&cursor=<next>`. That request line can
have at most 3584 bytes. CALM Hub counts the path, the query and the cursor. Each UTF-8 byte other
than `A`–`Z`, `a`–`z`, `0`–`9`, `-`, `.` and `_` counts as three, because it can be
percent-encoded, so '𝄞' counts as 12. A `next` that does not fit, or that has a lone surrogate, makes
the reply not valid: CALM Hub does not drop `next` and show part of the results. A cursor of at most
512 characters from that set, such as base64url without padding, fits with any query when the
extension id and the provider id together have at most 600 characters. A request that is too long
gets `400`.

CALM Hub checks each result, and leaves out a result:

- that is not valid, or has the same `id` as a result before it. A `link` must pass the
  [destination checks](extension-navigation.md#links-that-hub-passes-on), the same as the UI;
- whose `namespace`, `hub.namespace` or `screen.context.namespace` is not a namespace that the
  caller can read.

It copies only the fields above. If it leaves out all the results of a page, it also leaves out
`next`, so that the page does not show that hidden results exist. A record with no namespace gets
no check from CALM Hub: the provider must return only the records that `sub` may see (see
[What Hub checks](extension-access.md#what-hub-checks)).

Each provider loads on its own, so a slow or failed provider does not hold back the catalogue or
the other providers:

| Reply | The search page shows |
|---|---|
| Not `200` | "… search failed", with **Try again**. The endpoint returns `502` |
| A body that is not valid, or a `next` that does not fit | The same. The endpoint returns `502` |
| No reply in the extension `request-timeout-seconds` | "… did not reply in time", with **Try again**. The endpoint returns `504` |
| No results | "No results from …" |
| `next` | **Show more**, which gets the next page. The page shows at most 50 results from one provider |

The heading of a group gives the number of results that it shows, with `+` when there are more.
It gives no total, because only the provider knows its records, and CALM Hub can leave some out.
A reply for an earlier query is dropped. A provider result and a catalogue result both record the
search page as the [return point](extension-navigation.md#return-to-the-page), so the page that
opens shows **Back to search results**. A catalogue result for the resource that is open, at any
version, keeps the return points and adds none, as a change of version does.

## chat

A `chat` entry adds a chat page to the Hub UI, at `/chat`, and a chat view to the inspector beside an
architecture or a pattern. The operator chooses one chat for the
CALM Hub with `calm.extensions.chat-provider`: `<extension-id>`, or `<extension-id>/<entry-id>`
when the extension has more than one `chat` entry. With no setting, the UI shows no chat. CALM Hub
does not start if the setting does not name a `chat` entry of an enabled extension.

Several enabled extensions can declare chat entries, but the UI exposes only the one entry that
the operator selects. Users cannot switch assistants, and the UI does not send a question to
multiple chat providers. This differs from search, which queries all enabled `search-provider`
entries independently.

Submitting a search starts a fresh conversation with the selected assistant in parallel with catalogue
and extension search. Typing and empty searches send no chat request. A nonempty search URL also asks
the assistant, but only in a tab that has started no conversation since it loaded and has no draft,
such as a new tab or a reloaded page. The answer appears above ordinary results; a slow or failed reply
does not block them. **Show more / Show less** expands a long answer without another request.
Follow-ups keep the same conversation. Returning from a citation keeps the current answer and draft;
submitting another search, even the same query, starts fresh. Back and Forward do not resend a query
or discard the current conversation or draft. If that conversation belongs elsewhere, the search page
offers **Ask &lt;provider&gt;** to start a new one. A change of the configured chat provider also requires an explicit
submission before it receives the query. Only the current conversation stays in memory, and a reload
clears it. Search queries are in the URL; follow-up drafts are not.

Search sends only the query, never a previous conversation or an architecture. The UI names the
recipient before submission and warns that provider charges and retention policies apply. The menu,
extension card, Details pane and namespace page also link to `/chat`, where the user can choose to
share the offered architecture or namespace. The entry `menu` controls the menu and card links as it does for a
[screen](#screen): `false` leaves them out, and `"caller"` shows them only when the `chats` list of
the [menu route](#menu-entries-for-each-caller) names the entry. The entry `availability` hides
the whole chat for the users that the menu route does not list (see
[Chat for each caller](#chat-for-each-caller)). The extension keeps its model and credentials. CALM Hub and the UI send it no user token.

### Chat beside a resource

The inspector lists the chat after **Details**, with the entry `title`. The chat view shares the
version on show and the selected node. It names them and the provider before the first message, and
the user can turn **Share** off. Each version has its own conversation, in memory only, as on the
chat page. When the user selects another node, the next message names it as `selectedElement`, in
the same conversation. A citation to the version on show keeps the open lens (see
[links that keep the lens](extension-navigation.md#links-that-keep-the-lens)).

### Companion view

```json
"designer-tab": [{ "id": "review", "title": "Review", "route": "review" }],
"chat": [{ "id": "assistant", "title": "Ask the reviewer", "route": "chat", "companion": "review" }]
```

`companion` names the route of a `designer-tab` of the same extension. The chat beside a resource
then shows the blocks of that designer tab above the conversation, for the version on show and the
selected element, so the user can read them while they chat. CALM Hub refuses a manifest whose
`companion` is not the route of one of its designer tabs.

- The companion has its own space above the conversation, at most 35% of the chat, with its own
  scroll bar. The conversation scrolls under it and is never covered. Drag the grip bar under the
  companion, or use the arrow keys on it, to give it from 10% to 80% of the chat. The companion always
  keeps room for **Hide** and the bar, so in a short chat its least share is more than 10%. Home and
  End go to the least and the largest share, and a double click goes back to the default. **Hide** gives the conversation all the space. The companion keeps its state, such as table filters and Hide, while the user looks at
  another view.
- When the designer tab needs a selected node, the companion asks for one, as the tab does. When the
  tab cannot show for the resource, the chat shows without it.
- The designer tab also stays in the inspector views. The chat page (`/chat`) has no companion.

By default the companion loads when the chat shows and when the version or the selected node
changes. Set `refreshCompanion` to `"after-reply"` when a reply can change what the companion
shows, for example when the assistant fixes a finding:

```json
"chat": [{ "id": "assistant", "title": "Ask the reviewer", "route": "chat", "companion": "review",
  "refreshCompanion": "after-reply" }]
```

| Value | When the companion loads again |
|---|---|
| `"never"` (default) | Only when the chat shows and when the context changes |
| `"after-reply"` | Also after each reply that ends with `done`. Not after an `error` event or **Stop** |

A reply refreshes the extension as a confirmed write does. The companion keeps its blocks and its
state, such as table filters, while it loads again. The other views of the extension, such as the
same designer tab in the inspector views, load again when they next show. A hidden view or companion
sends no request until the user shows it again. CALM Hub refuses `refreshCompanion` on an entry with
no `companion`.

### Opening and suggestions

```json
"chat": [{ "id": "assistant", "title": "Ask the architecture", "route": "chat",
  "opening": "I can explain this architecture and check it against your standards.",
  "suggestions": ["What does this architecture do?", "Which nodes have no owner?"] }]
```

| Field | Rule | UI |
|---|---|---|
| `opening` | Optional. 1 to 500 characters | Shows as the first assistant message. CALM Hub does not send it to the route as history |
| `suggestions` | Optional. At most 4, each of 1 to 200 characters | Show as buttons under the opening until the first message. A click sends the text as the user's message |

Only a `chat` entry can have these fields. A CALM Hub that does not know them refuses the manifest.

### Opening from the route

```json
"chat": [{ "id": "assistant", "title": "Ask the architecture", "route": "chat",
  "opensConversation": true,
  "opening": "I can explain this architecture and check it against your standards." }]
```

With `opensConversation: true`, the route writes the opening of each new conversation that shares a
resource. When a conversation starts while **Share** is on, the UI sends the route a
[chat request](#chat-request) with an empty `messages` list and the shared `context`. In the chat
beside a resource this happens when the chat opens, only for the version on show then. A version
that the user moves to while the chat is open shows the entry `opening` and sends nothing until the
user asks. On the chat page it happens when the user shares
the offered architecture. The route replies with the usual [events](#chat-reply), so the opening can
have citations and `suggestions`.

- The UI shows the reply as the first assistant message, and sends it back to the route as the first
  `assistant` message of the conversation.
- While **Share** is off, the UI sends no opening request and shows the entry `opening` and
  `suggestions`.
- When the opening request fails with no text, or ends with nothing to show, the UI shows the entry
  `opening` and `suggestions` in its place. An opening that fails after some text keeps that text,
  with the error and **Retry**.
- CALM Hub accepts an empty `messages` list only for an entry with `opensConversation` and only with a
  `context`. It audits the request as any other chat message.

The route must be a `readOnly` `POST` with no path parameters. It can have
[`hubData`](#data-from-calm-hub), but not `document`. No other entry
and no command can name it. The UI sends each message to
`POST /api/calm/extensions/<id>/chat/<entry>`. The proxy and MCP refuse the route with `404`, so
CALM Hub always checks what goes to the route and what comes back. Because the route is
`readOnly`, the chat works on a read-only CALM Hub. CALM Hub audits each message of a signed-in user as a `READ`
of the extension, with the chat route and the assertion `jti`. When the message shares a
resource, the entry also names its namespace, type, id and version. When it shares a namespace, the
entry names the namespace. The entry never holds the
message text. A shared resource that the user cannot read gives a `DENIED` entry. A read-only
CALM Hub writes only the audit log line, not a stored entry.

### Attachments

```json
"chat": [{ "id": "assistant", "title": "Ask", "route": "chat",
  "attachments": { "accept": ["image/png", "application/pdf"], "maxBytes": 524288, "max": 3 } }]
```

With `attachments`, the chat shows an **Attach** button, and the user can attach files to a
message, for example an exported diagram or a slide.

| Field | Rule |
|---|---|
| `accept` | Required. As for a form [file field](#files): the same types, the same checks of the bytes, the name and the size, and `calm.extensions.file-types` |
| `maxBytes` | Optional. The largest file. The files of one message, in base64, must fit in the extension's `max-request-bytes`, less a reserve of 8 KiB, 96000 bytes for the message text and 1 KiB for each file. CALM Hub does not start if they do not. With no `maxBytes`, CALM Hub sets the most that fits |
| `max` | Optional. 1 to 5 files for each message. The default is 1 |

- A user message sends each file as a form sends it: `{ name, type, size, content }`, in an
  `attachments` list.
- A file goes only with the message that it is attached to. When the UI sends the conversation
  again, an earlier message names each file with `{ name, type, size }` and no content. Keep what
  you need of a file for the rest of the conversation.
- CALM Hub refuses with `400` an attachment that breaks these rules, an attachment on an
  `assistant` message, and any attachment for an entry with no `attachments`.
- The audit entry names only the type and size of each file of the message (`files`), never its
  name or content. The UI keeps the files of a draft in memory only.
- The history, a shared document and the files together must still fit in `max-request-bytes`, or
  the UI gets `413`. [`hubData`](#data-from-calm-hub) gets only the bytes that they leave. The UI then puts the files back in the draft, so the user can stop sharing or
  choose a smaller file and send again. A file that the browser cannot read shows "The file cannot
  be read" with **Remove**.

### Chat request

CALM Hub checks the message and builds the body that the route gets. It drops other fields.

```json
{
  "hubApi": 0,
  "conversationId": "c7k2m9",
  "messageId": "m4",
  "messages": [
    { "role": "user", "content": "Which services does this architecture use?" }
  ],
  "context": {
    "namespace": "finos",
    "resourceType": "architectures",
    "resourceId": "1",
    "version": "1.0.0",
    "selectedElement": "api-gateway",
    "document": { "nodes": [] }
  }
}
```

| Field | Rule |
|---|---|
| `conversationId`, `messageId` | 1 to 64 letters, digits, `_` or `-`. A retry sends the same `messageId` again |
| `messages` | 1 to 100 messages, oldest first. Each has the `role` `user` or `assistant`, and `content` of 1 to 16000 characters. A user message of an entry with [attachments](#attachments) can have `attachments`. The last message is from the user. An opening request of an entry with `opensConversation` has no messages and a `context` |
| `context` | Only when the user selects **Share** for the resource or the namespace that they came from. A namespace alone is `{ "namespace": "demo" }`. CALM Hub gives `403` if the user cannot read the namespace, and `404` if the version does not exist. For a resource it adds the document of that version as `document`. `selectedElement` is the node that was selected, if any |
| `hubData` | Only with a `context`, when the route has [`hubData`](#data-from-calm-hub) |

The body must not be larger than `max-request-bytes`, or the UI gets `413`. The UI keeps the
conversation in the browser tab only, and sends all of it with each message. A reload or
**New conversation** starts again. CALM Hub and the UI store no history. A failed reply is not
sent again as history.

### Data from CALM Hub

```json
"routes": [{ "id": "chat", "method": "POST", "path": "/chat", "scope": "authenticated", "readOnly": true,
  "hubData": ["patterns", "standards"] }],
"contributes": { "chat": [{ "id": "assistant", "title": "Ask", "route": "chat" }] }
```

A chat route can have [`hubData`](extension-access.md#let-calm-hub-send-the-data). When a message
shares a context, CALM Hub reads the data for the namespace of the context, with the scope of the
user, and adds it to the chat request as `hubData`:

```json
"hubData": {
  "patterns": [{ "namespace": "demo", "id": "3", "name": "Web app", "version": "1.2.0", "document": { … } }],
  "standards": []
}
```

- `document` is not allowed: `context.document` already holds the shared resource.
- `detailed-architectures` needs a shared resource. With a namespace alone it gives nothing.
- A message that shares no context gets no `hubData`.
- The lists fit in `max-request-bytes` after the conversation, its attachments and the context. When CALM Hub cuts
  a list, `hubData.truncated` names it (see [the limits](extension-access.md#let-calm-hub-send-the-data)).
- A request that is still over `max-request-bytes`, for example a long conversation, gets `413`.
  Start a new conversation, attach smaller files, share no context, or ask the operator to raise the limit.
- When CALM Hub cannot read the data, the message gets `503` and goes nowhere.

### Chat reply

The route replies `200` with `text/event-stream`. CALM Hub gives `502` for any other `2xx` reply.
A `4xx` JSON reply goes to the UI, which shows its `message` or `error`.

| Event | Data | UI |
|---|---|---|
| `delta` | `{"text": "..."}` | Adds the text to the reply |
| `citation` | A [link](extension-navigation.md): a `label` of at most 200 characters and exactly one destination, `href`, `hub` or `screen` | Shows a link under the reply. A Hub or screen link opens in Hub, with **Back to** the chat |
| `suggestions` | `{"suggestions": ["..."]}`: 1 to 4 replies, each of 1 to 200 characters with no control character | Shows buttons under the reply until the user sends the next message. A later event replaces them |
| `proposal` | A [proposal](#proposals) | Shows a **Review** button under the reply, or CALM Hub [applies it](#apply-without-a-review). At most 5 for each reply |
| `status` | `{"text": "..."}`: 1 to 200 characters with no control character, such as `Reading the payments pattern` | Shows the text in the reply in a muted style while the reply has no text, in place of the earlier status. It goes at the first `delta` with text or when the reply ends. It is not part of the reply and is not sent again as history. A screen reader hears it |
| `done` | `{}` | Ends the reply |
| `error` | `{"message": "..."}` | Ends the reply as failed, with **Retry**. A failed [opening](#opening-from-the-route) shows the entry `opening` in its place |

- CALM Hub sends each event on when it arrives, with only its `event` and `data` lines. It drops
  `id` and `retry`, so the browser never connects to the extension again by itself.
- CALM Hub drops a `citation` that is not valid, or that names a namespace that the user cannot
  read: the `hub` namespace, or the namespace of the `screen` context. It uses the same check as
  for a [link that Hub passes on](extension-navigation.md#links-that-hub-passes-on).
- CALM Hub drops a `suggestions` or `status` event that breaks its limits, and a `proposal` event that is
  not a proposal.
- CALM Hub ends the stream with an `error` event when the backend is silent for
  `stream-idle-timeout-seconds`, when the stream is open for `max-stream-seconds`, or when the
  reply is larger than `max-response-bytes`. It sends a comment line every 5 seconds while the
  backend is silent. Any event resets the idle time, so send a `status` event during a slow step.
  `max-stream-seconds` still applies.
- **Stop** keeps the partial reply and closes the stream. CALM Hub then closes the connection to
  the backend. **Retry** sends the same question again with the same `messageId`.

The [example backend](https://github.com/finos/architecture-as-code/blob/main/calm-hub/local-dev/extensions/example-services/server.mjs)
has a chat route with no model.

## Proposals

An extension that makes an architecture, such as an importer or a scaffolder, does not write it to
CALM Hub. It proposes the document, and the user reviews it and saves it with their own
permissions. The extension needs no write grant and no CALM Hub account, and the version names the
user as its author.

An extension can propose a document in three places:

| Where | How |
|---|---|
| A [form](#replies) or wizard step `2xx` reply | A `proposal` field beside `message` and `next` |
| A [chat reply](#chat-reply) | A `proposal` event |
| A blocks reply | A [`proposal` block](extension-blocks.md#proposal) |

```json
"proposal": {
  "label": "Payments platform from the imported diagram",
  "resourceType": "architectures",
  "target": { "namespace": "demo", "id": "payments", "baseVersion": "1.0.0" },
  "document": { "$schema": "https://calm.finos.org/release/1.2/meta/calm.json", "nodes": [], "relationships": [] }
}
```

| Field | Required | Rules |
|---|---|---|
| `label` | Yes | 1 to 200 characters, with no control character. The UI shows it on the **Review** button |
| `resourceType` | Yes | `architectures`. Other types are not supported yet |
| `document` | Yes | The CALM document, as a JSON object. Its `$schema` must name a CALM release that the Hub bundles |
| `target` | No | A suggestion. `namespace`, and an optional `id`: a number or the name of an architecture. With an `id`, it proposes a new version of that architecture. `baseVersion` names the version it was made from, such as `1.2.0` or `1.2.0-SNAPSHOT` (at most 64 characters), and needs an `id` |

CALM Hub drops a proposal of another shape from a form, wizard or chat reply.

**Review.** The proposal stays in the browser only, until the user saves it or leaves the page. It
is limited by the `max-response-bytes` of the extension, and CALM Hub refuses a check or a save
that is larger (`413`). When the user opens **Review**, CALM Hub checks the document against the
CALM schema of the release that its `$schema` names. The review shows the diagram, the result of the
check and, when the target has a `baseVersion`, the changes from that version. A document that does
not match the schema shows its errors and cannot be saved. For a document of more than 5,000 JSON
values, the check says only that it does not match.

**Save.** The user picks a namespace, a name and a version, and saves. Nothing goes to CALM Hub
before that. The review offers the target namespace when the user can write it, and otherwise
their personal namespace first, then the namespaces that their grants let them write. A global
admin, and each user when authentication is off, gets all namespaces. It suggests a
snapshot version: `1.0.0-SNAPSHOT` for a new architecture, and the next minor version of
`baseVersion` for a new version. A save writes the title and description to the architecture, so
for an architecture that exists, also an archived one, the review starts with its own title and
description, and the review cannot save when it cannot read that architecture. The review warns
when the snapshot that the user picks exists already, because a save replaces it, and it cannot
save over a release that exists.
When CALM Hub does not reply, the review says that the proposal may have been saved, and the user
can save again.

CALM Hub saves through its name-based write path with the user's grant, so these rules apply:

- The user needs `WRITE` on the namespace. A refusal is `403` and is in the audit log.
- A new name makes a new architecture, and its first version must be `1.0.0` or `1.0.0-SNAPSHOT`.
- A numeric `id`, such as `"1"`, names an architecture that exists. When it has a name, CALM Hub
  saves on the name. When it has no name, for example an architecture made through the numeric
  API, CALM Hub adds the version to the number, with the version rules below. A number that names
  no architecture is refused (`404`).
- The version has a separator between its parts, such as `1.1.0`, and at most 64 characters.
- A [snapshot](mcp-and-api.md#snapshot-versions) can be saved again, also with a later proposal. A
  release version cannot be overwritten (`409`).
- A read-only Hub refuses the save (`405`). GitHub mode refuses it (`501`).
- The version names the user in `createdBy`, and its metadata names the extension in
  [`calm.proposal`](mcp-and-api.md#metadata-and-archive).
- CALM Hub removes the `$id` of the document. The name-based routes make it again on read.

The UI calls `POST /api/calm/extensions/{id}/proposals/check` (a `proposal`; it saves nothing, also
on a read-only Hub) and `POST /api/calm/extensions/{id}/proposals/save` (`namespace`, `name`,
`version`, `title`, `description`, `document` and `proposedTarget`). CALM Hub does not call the
extension for either one.

### Apply without a review

An admin can let the chat extension apply its proposals at once, with the user's grant:

```properties
calm.extensions."<id>".apply-proposals=snapshot
```

It is off by default, and `snapshot` is the only value. It has an effect only for the extension of
`chat-provider`, and not on a read-only Hub. The chat beside a resource then shows **Apply changes**
beside **Share**. It is on for each new conversation, and the user can turn it off.

The UI asks CALM Hub to apply a chat `proposal` when all of these are true. Otherwise it shows
**Review** as the main action of the reply, with the reason.

| Check | Refusal |
|---|---|
| **Apply changes** is on, and the `target` names the version that the user shares: its `namespace`, `id` and `baseVersion` | The UI does not ask |
| The `target` has an `id` and a `baseVersion` that exists | `409` |
| The user has `READ` and `WRITE` on the namespace | `403`, in the audit log |
| The document matches the CALM schema | `422` |

CALM Hub never writes a release version, and never saves over a snapshot that someone else wrote:

- A change whose `baseVersion` is a snapshot that this conversation saved, and that nothing has
  written since, saves over it.
- Any other change saves the next minor snapshot of `baseVersion` whose release and snapshot do
  not exist, such as `1.1.0-SNAPSHOT` from `1.0.0`. When another write takes that snapshot first,
  CALM Hub takes the next one.
- The version keeps the title and description of the architecture, and names the user in
  `createdBy`. [`calm.proposal`](mcp-and-api.md#metadata-and-archive) has the `conversation` and
  `applied: true`.

The page then opens the saved version, and **Share** follows it, so the next message shares the
change. Under the reply, the UI shows the version with **Show changes**, which compares it with the
document from before the change. **Undo**, on the last change only, saves the document from before
the change over the snapshot again. When another write changed the snapshot since, Undo is refused
with `409`. When CALM Hub does not reply, the UI says that the change may have been saved.

The UI applies only the first proposal of a reply, and none of the opening, and holds the next
message until the save ends, so that it shares the saved version. The chat page does not apply
proposals, because it shows no version.

The UI calls `POST /api/calm/extensions/{id}/proposals/apply` with `proposal` and `conversation`.
The reply is `version`, `base` and `before`, the document of `base` before the write. Undo sends the
same call with `undo: true`, with `baseVersion` set to the snapshot and `before` as the document.
Undo skips the schema check and the extension's size limit, because `before` is a document that Hub
returned, not one that the extension sent.

## commands

Commands that the CLI and MCP can run, keyed by name. The name uses lowercase letters, digits and
`-`, starting with a letter.

```json
"commands": {
  "list-services": {
    "route": "namespace-services",
    "description": "List the services that a namespace owns",
    "input": { "type": "object", "properties": { "namespace": { "type": "string" } }, "required": ["namespace"] },
    "output": { "type": "object", "properties": { "services": { "type": "array", "items": { "type": "string" } } } },
    "destructive": false,
    "idempotent": true
  }
}
```

| Field | Required | Rule |
|---|---|---|
| `route` | Yes | The `id` of a declared route |
| `description` | Yes | The help text in the CLI and the MCP tool description |
| `input` | Yes | A JSON Schema of `type: object`. Each placeholder in the route path must be a required property |
| `output` | No | A JSON Schema of the reply. MCP returns it as structured content |
| `destructive`, `idempotent` | No | MCP hints. With no hint, a write is destructive and not idempotent |

- The CLI runs a command with `calm hub ext <id> <command>`. List and describe commands with
  `calm hub extensions list` and `calm hub extensions describe <id> [command]`. See
  [Running extension commands](../calm-cli/hub.md#running-extension-commands).
- With `calm.mcp.enabled=true`, each command is the MCP tool `ext_<id>_<command>`. CALM Hub does
  not start if the name has more than 64 characters, also with MCP off. The schemas must use the subset in
  [Extension tools](mcp-and-api.md#extension-tools), or the command gets no tool.
- Input properties that match a placeholder fill the path. The others go to the query for `GET` and
  `DELETE`, and to the JSON body for other methods.
- For an MCP tool, CALM Hub first maps the input to a request. It refuses a path value that it does
  not accept, a path that matches another route, and a query or path that is too long. Then it
  checks the scope, and then the input against `input`, before it calls the backend. The CLI calls the route through the REST proxy, and CALM Hub does not check the input
  there. Thus the backend must check its input.
- A read-only Hub leaves out a command whose route changes data and is not `readOnly`.

---

ArchiMate is a registered trademark of The Open Group in the United States and other countries.
