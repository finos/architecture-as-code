# ADR 0024: A decorator for the whole target has no `applies-to`

**Status**: Accepted. Supersedes the `applies-to` sentinel section of
[ADR 0015](0015-architecture-validation-is-a-hub-feature-behind-an-spi.md). The
rest of ADR 0015 stands. Hub UI support is
[#4074](https://github.com/finos/architecture-as-code/issues/4074).

## Context

ADR 0015 said that a result with no element id puts the version URL from `target`
in `applies-to`, "until calm-schema allows an empty or missing `applies-to`". The
reason was that `decorators.json` in calm-schema 1.3.0 required at least one
`applies-to` item. All reserved types were to use the convention, and so was
control-evaluation.

calm-schema 1.4 allows a decorator with a missing or empty `applies-to`. It
means that the decorator applies to the whole target. The condition in ADR 0015
is now met.

Facts in the code:

- Hub already accepts a decorator with no `applies-to`. It checks only that the
  field, when present, is an array of strings.
- ADR 0015 is not built. Hub writes no `validation` decorator yet, so Hub has
  not written the version URL as `applies-to`.
- Other writers can have used the convention for control evaluations. Those
  decorators are in stores now.
- Reserved decorator types are append-only
  ([ADR 0017](0017-reserved-decorator-types-and-decorator-history.md)), so a
  stored decorator is not edited.

## Decision

**A whole-target decorator has no `applies-to`.** Hub's own writers, including
the `validation` writer of ADR 0015, omit the field when the subject is the whole
target. `target` already names the version.

**Hub reads three forms as the whole target.** A missing `applies-to`, an empty
one, and an `applies-to` whose only items are the version URL in `target`. The
third form is the old convention. Readers do not need to know it.

**Hub does not rewrite stored decorators.** A migration would have to supersede
each decorator. The old form is harmless when a reader accepts it.

**Findings are not changed.** The `subject` of a finding can still be the version
URL (ADR 0015). It names the place of one issue, not the target of the decorator.

## Consequences

- A reader that places decorators by element id must handle the whole target.
  Hub UI shows these decorators at architecture level, and shows "Whole
  architecture" in the Evaluations panel (#4074).
- A reader outside Hub that does not know the old form shows the version URL as an
  element id. This is the same as before.
- Each reader needs one rule for the old form. Hub UI and the Hub API share it
  if the API ever filters on `applies-to`.
- ADR 0015 needs its status line to point here, and the index in `README.md`
  needs a new row.
