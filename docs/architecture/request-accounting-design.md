# Request accounting: one request, one history row, bounded statistics

Status: proposal, not implemented. Needs a decision on the storage change in section 4 before code changes.

## 1. Evidence (reproduced on a fresh instance, release build)

Setup: one healthy provider, one provider on a closed port, gateway requests with and without a stream.

| Client request | Request-log rows | Distinct `request_id` values |
|---|---|---|
| Success (JSON, 20 requests) | 20 | 20 |
| Failure, closed port (JSON, 20 requests) | 125 rows for 40 client requests (streams and JSON) | 120 |
| Failure, same client request sent with `x-request-id` | 5 rows for 1 client request | 1 |

Statistics for the same run: `total_requests` 80, `failures` 40, `logged_requests` 165.

Causes, from the code:

1. **Retry rounds logged per round.** `execute_with_server_retries_policy` (`src/gateway/flow.rs`) calls the handler once per round, and each round writes its own rows (`final_failure_response` in `src/gateway/execution/respond.rs` writes a provider-less row per round).
2. **Attempts logged per attempt.** Each provider attempt writes a `provider_failure` row (`src/gateway/execution/outcome.rs`, `dispatch.rs`, `classify.rs`).
3. **`request_id` minted per round.** `request_preparation.rs` generates a UUID when the client sends no usable `x-request-id`, and each round prepares a new request. Rows of one client request therefore share no id. Fixed in this change for all requests (section 3).
4. Statistics are emitted once per client request (`AnalyticsCompletionGuard` / `RequestAnalytics::finish`), so the KPI counts client requests while the history counts rounds and attempts.

The dashboard shows both as "requests", which is why the same traffic reads as 3 in one place and 9 in another.

## 2. Target semantics

- One history row per client request, describing its final outcome: status, final provider, final error, and an `attempts` count.
- Per-attempt usage remains in the provider usage meters (already per attempt), so provider spend and rate-limit accounting are unchanged.
- KPI, traffic chart and request list then count the same unit.

## 3. Done in this change

- `ensure_request_id` (`src/gateway/routes.rs`) assigns one id per client request at the gateway entry point, so every round and attempt logs the same `request_id`. Client-supplied ids are kept when usable (1 to 128 characters).
- Budget enforcement now fails closed: a storage error while reading the 30-day spend returns the storage error response (503 when busy) instead of treating spend as zero. Dashboard and export helpers keep the zero fallback for display.

## 4. One row per client request (implemented)

Option A (implemented): the client request's history row id is generated once, when the request's analytics object is created, and shared by every round and attempt of that request.

- `RequestAnalytics` owns `row_id` (a UUID). The gateway passes it to every attempt's log payload and to the streaming log, so attempts write the same `RequestLogs` key.
- `persist_batch` upserts: the first write creates the row, indexes it and increments `request_log_count`; a later write replaces the outcome fields, keeps `created_at` and the index entries, and raises `attempts` without incrementing the counter.
- No mapping table is needed: the id lives in memory for the life of the client request, and rows are removed by the existing retention sweep.
- A client header is never used as the key; clients reuse ids, so overwriting by header would merge unrelated requests.

Option B: keep per-attempt rows and change the dashboard to group by `request_id`. Rejected: the history scan and statistics would still disagree with the KPI for every query that does not group, and client-supplied ids can repeat.

A client header is not a safe key: clients reuse ids, so overwriting by header would lose other requests' history.

## 5. Statistics cost (rollups, implemented)

Before the change, measured on 50,000 request-log rows, 4 cores, release build, N=50 at concurrency 4:

| Endpoint | p95 before | p95 after releasing the drop lock |
|---|---|---|
| statistics?range=1d | 3,048 ms | 2,192 ms |
| statistics?range=7d | 3,263 ms | 2,214 ms |
| statistics?range=30d | 3,726 ms | 2,399 ms |
| api-keys/{id}/statistics | 2,810 ms | 2,199 ms |
| api-keys (list) | 1,641 ms (subagent run, not reproduced) | about 2,100 ms |

After the change, same sandbox class, release build, 50,000 requests sent through the gateway, N=50 at concurrency 4:

| Endpoint | p95 after |
|---|---|
| statistics?range=1d | 4.1 ms |
| statistics?range=7d | 3.1 ms |
| statistics?range=30d | 3.0 ms |
| api-keys/{id}/statistics | 2.8 ms |
| api-keys (list, 10 keys) | 3.5 ms |

The "before" figures come from an earlier build; they were not re-measured side by side on the same data. The "after" run finished with zero dropped telemetry events (`complete: true`, 50,001 rows including one smoke request).

What the change does:

- Each request-history row adds its contribution to rolling aggregates in the same transaction that stores it: row totals, provider, status, latency bucket, model×provider, route, and for API keys the same dimensions plus totals. Statistics and API-key statistics read them with bounded prefix scans, not by decoding request logs.
- A rewritten row (a later attempt of the same client request) removes its earlier contribution from the minute it was attributed to, so each client request counts once with its final outcome.
- Contributions are merged per write batch and each aggregate is written once per batch. The first version wrote per row and fell behind the telemetry queue: it dropped 10,436 of 50,000 events at this load, where the previous build dropped none. The merged version drops none.
- API-key spend (budget checks and the key list) and the key list's per-key metrics read one rollup point per key.
- Expiry subtracts contributions with the same cursor as the request counters. Series rows are removed with their minute records once the 30-day window passes them.
- Existing data is attributed by a resumable rebuild: 16 write transactions of 256 rows per maintenance tick, newest first, stopping at the 30-day horizon. Until `history_rollups_ready` is true, statistics and budget checks use the previous bounded scan, so responses stay exact but slow during the rebuild.

## 6. Limits

- Measured on one sandbox, 4 cores, 50,000 rows, N=50 at concurrency 4. These are latency numbers for those reads, not throughput claims. Write cost was measured only as dropped events at one load (50,000 requests at concurrency 32).
- Rollups survive request-log pruning. Statistics keep counting requests whose rows were pruned, and `logged_requests` now counts rollup rows rather than retained rows.
- Route breakdown names come from the current route record; the stored route ID stays the grouping key.
- Latency percentiles remain histogram-bucket estimates with the existing floor flags.
- The traffic endpoint still scans request logs and is not converted.
- Option A keeps only the final attempt's outcome in the request list; `attempts` counts how many attempts the request made.
- Option A loses per-attempt error detail in the request list. Per-attempt detail stays in the process log (`tracing`) and in provider usage.

## Full-population re-measurement

The p95 figures above were taken without recording each request's status. This section repeats the read paths and counts every attempt.

- Run: 2026-12-31, commit `a67ff71` (code identical to `6f6ec97`), release build.
- Machine: sandbox container, 4 vCPU, 16 GB RAM. The server, a Node load client and a Node mock upstream share those CPUs, so latencies include client and mock cost.
- Data: a fresh database with 52,480 request-log rows in the 30-day window: 50,000 gateway requests seeded through the gateway, plus 2,480 from this run's gateway probes.
- Workload: per endpoint, 10 warmup attempts (excluded from the sample, statuses reported separately), then 300 attempts at concurrency 4. Gateway attempts rotate over 50 gateway keys, so no key approaches its 5,000-token bucket.
- Admin limit: raised for this run with `ADMIN_API_RATE_LIMIT_REQUESTS=1000000`. At the default of 300 requests per 60 seconds, the first probe recorded 289 successes and 11 `429`s for `statistics?range=1d`, and every later admin request got `429`.

Latencies in ms for successful attempts. Every row below had 300 of 300 attempts return 200.

| Endpoint | p50 | p95 | p99 | attempts/s |
|---|---|---|---|---|
| GET statistics?range=1d | 2.0 | 3.6 | 6.3 | 1,843 |
| GET statistics?range=7d | 1.7 | 3.3 | 4.0 | 2,098 |
| GET statistics?range=30d | 1.7 | 3.0 | 5.8 | 2,114 |
| GET api-keys/{id}/statistics?range=7d | 1.5 | 4.5 | 6.6 | 2,192 |
| GET api-keys/statistics | 0.6 | 1.2 | 3.2 | 5,784 |
| GET api-keys (50 keys) | 2.0 | 3.1 | 4.4 | 1,902 |
| GET overview?range=7d | 1.2 | 2.7 | 3.9 | 2,950 |
| GET statistics/traffic?range=7D | 891.8 | 2,385 | 2,525.9 | 4.1 |
| GET requests?page=1 | 2.7 | 5.4 | 8.2 | 1,273 |
| GET requests?page=500 | 173.2 | 194.3 | 203.6 | 22.9 |
| POST /v1/chat/completions | 2.4 | 6.9 | 15.8 | 1,282 |
| POST /v1/chat/completions (stream, first chunk) | 2.2 | 7.0 | 8.3 | 1,362 |
| POST /v1/responses | 2.1 | 5.6 | 7.0 | 1,562 |
| POST /v1/messages | 2.1 | 6.2 | 7.3 | 1,536 |
| GET /v1/models | 0.4 | 1.5 | 3.0 | 6,812 |

Findings:

- Four of the five earlier p95 values reproduce within 0.5 ms. `api-keys/{id}/statistics` measured 4.5 ms here against 2.8 ms earlier, and this run did not explain the gap.
- `statistics/traffic` was not measured in the earlier record. Its request used lowercase `7d`, which the endpoint rejects with `400`, so that rejection would have looked like a fast response. With the correct `7D` range, p95 is 2.4 s. `traffic_series` reads request-log rows one at a time from `RequestLogIndex`, so its cost grows with the rows in the window. The scan cap is 100,000 rows (`MAX_HISTORY_SCAN_ROWS`); this run stayed below it (`truncated: false`), and latency at the cap was not measured.
- `requests?page=500` costs 194 ms at p95 because deep offset pagination reads past the earlier pages.
- Three of 52,480 logged requests failed, all with status `499` and the message `client disconnected before the stream completed`. The probe reads the first stream chunk and then cancels, so these three are client-side disconnects that the statistics count as failures.
- Telemetry: `exoroute_dropped_request_logs_total 0` and `exoroute_dropped_api_key_usage_total 0`. The counters cover the process lifetime, which includes this run.

No change to the statistics code was made from this measurement. The rollup reads sit about 1 ms above the cheapest route (`GET /v1/models`, p50 0.4 ms), and run-to-run variation is of the same size. A change there needs a profile first.
