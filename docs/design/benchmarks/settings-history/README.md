# Settings change history: latency measurement

Measured on 2026-12-31 against a release build of commit `7ec1774`.

## Environment

- Machine: 4 vCPU, 15 GB RAM, Linux (cloud container), loopback networking.
- Server: `cargo build --release`, isolated data directory, random admin key, default settings except the row limit used by the workload.
- Client: `bench.mjs` (Node 22), one sequential connection, 260 ms pause between requests so the default admin API limit (300 requests per 60 s) is not reached. The pause is outside each timed request.

## Workload

- 600 operational saves that change `request_log_max_rows` (each writes one audit entry).
- 300 operational saves with unchanged values (no audit entry).
- 300 reads of the first audit page (limit 100), 300 reads of the operational settings.
- Full audit walk with limit 100 after the run.

## Results

See `results.json`. Summary (milliseconds, client-observed):

| Operation | n | p50 | p95 | p99 |
|---|---|---|---|---|
| PUT with audit entry | 600 | 2.29 | 3.08 | 3.80 |
| PUT without audit entry | 300 | 1.96 | 2.38 | 2.96 |
| GET audit page, limit 100 | 300 | 2.16 | 2.54 | 2.79 |
| GET operational settings | 300 | 1.33 | 1.60 | 1.87 |

After the run the table held exactly 500 entries; the full walk took 6 requests and about 14 ms in total.

## Limits of this measurement

- One sequential client on loopback, one run. No concurrency, no remote network, no load test.
- The difference between the two PUT rows includes the audit write and the retention delete; it is an estimate from a single run, not a benchmarked cost of the feature.
- No throughput claim is made. The admin API rate limit was not changed for the run.
