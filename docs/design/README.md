# Design records

This directory is version-controlled on purpose. Other directories under `docs/`
are vendored or local copies of other projects and are ignored by Git, so they
do not survive a fresh clone.

A design record explains the reasoning behind an integration: what was verified,
what was inferred, which reference was trusted where references disagreed, and
what remains open. Losing that turns a solved investigation into an open one.

## Records

| Record | Covers |
|---|---|
| [`muse-integration-report.md`](muse-integration-report.md) | The Meta Muse (`muse-code`) integration: implemented behavior, inferred upstream contract, and the reasons `muse-spark-web` was not built. |
| [`adr-0001-shared-api-layer.md`](adr-0001-shared-api-layer.md) | Why `web/src/lib/api/` remains the shared dashboard API layer. |

## Reference copies

The Muse integration was researched from vendored gateway reference copies.
Only one copy is present in this workspace and it is ignored by Git:

| Reference | Path | Status |
|---|---|---|
| OmniRoute | `docs/omniroute/` | Ignored vendored copy, local to this workspace |

The former `docs/9router` copy is not present. Claims that depend on it are
recorded as inferred in the integration report, not as verified evidence. Do
not cite a revision that is not present in the workspace.

## Outstanding verification: Muse

The adapter is implemented and tested locally, but Meta publishes no third-party
contract for Muse. The exact request shape therefore remains partially inferred.
A local test can prove the gateway keeps sending what it implements; it cannot
prove the upstream contract is correct. See the integration report for the
items that need one manual run with a real account.
