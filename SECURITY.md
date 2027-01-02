# Security policy

ExoRoute stores provider API keys and account tokens, so please report security problems privately.

## Reporting a vulnerability

Use [Report a vulnerability](https://github.com/nghiaomg/ExoRoute/security/advisories/new) on the repository's Security tab. Do not open a public issue.

Include the version (`exoroute --version`), your operating system, the steps to reproduce the problem and what an attacker gains. Remove API keys, tokens, passwords and `.env` contents from logs and screenshots.

## Supported versions

Fixes are made for the latest release. Upgrade to it before reporting a problem that may already be fixed.

## What to know when you deploy

- ExoRoute has no TLS and refuses to listen on a non-loopback address. Put a TLS reverse proxy in front of it for remote access.
- Provider credentials are encrypted with `EXOROUTE_MASTER_KEY`. Anyone who has both that key and the database can read them. Keep `~/.exoroute` private.
- Release archives come with `SHA256SUMS` and a Cosign signature bundle, so you can verify a download before running it.
