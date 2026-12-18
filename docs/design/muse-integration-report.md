# Muse integration report

Scope: Meta Muse (`muse-code`) adapter in ExoRoute. Earlier drafts were written
in Vietnamese and mixed verified reference facts with inferred upstream behavior.
This version keeps the design decisions that are visible in the repository and
marks what remains unverified.

## Source of truth

- Current implementation: `src/provider_adapters/muse/`, `src/provider_adapters/auth/muse/`,
  `data/provider-presets.yaml`, and their tests.
- Design record: [`../design/README.md`](../design/README.md).
- Vendored reference copies under `docs/` may contain other languages; they are not
  part of this project and are ignored by Git.

## Decision

ExoRoute integrates `muse-code`, the Meta Model API reached with an OAuth device
flow or a user-supported API key. ExoRoute does not implement `muse-spark-web`,
the reverse-engineered meta.ai web protocol: the reference material marks it as
a terms-of-service risk and it is outside the supported provider contract.

## Implemented behavior

- OAuth device authorization and token polling use the public Meta OIDC host.
- A minted inference key is stored with the account record rather than reusing
  the OAuth access token for inference requests.
- The adapter registers a bounded set of Muse models and falls back to the
  preset catalog when discovery fails.
- Remint attempts use a rolling window and a single throttle so request paths,
  catalog discovery and rejected-key repair cannot bypass the budget.
- A rejected inference key is repaired in place where possible; a failed mint
  reports an explicit typed error instead of silently invalidating an account.
- A Muse Spark output budget below the configured floor is raised because the
  model spends tokens on hidden reasoning. The rewrite is logged at debug level.

## Unverified upstream contract

The following were inferred from reference implementations and cannot be proven
by local tests. They are the first items to check against a real account:

- the mint endpoint body shape;
- the `x-api-version` header requirement;
- the OAuth client id, which may rotate;
- user-agent requirements;
- whether the OAuth flow uses PKCE or a scope parameter.

A passing unit test only proves the adapter keeps sending the request shape it
implements; it does not prove the upstream contract is correct.

## Verification

```bash
cargo test --workspace --all-features --locked
cargo clippy --workspace --all-targets --all-features -- -D warnings
```

No production credentials, session cookies or mint secrets belong in this report
or in test snapshots.
