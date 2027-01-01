# Request accounting: one request, one history row, bounded statistics

Status: implemented, with the limits in section 6. Section 4 (one history row per client request) and section 5 (statistics from minute rollups, `a1c4695`) describe what shipped. Traffic reads windows inside the 31-day minute retention from the same rollups; its 90D window, and any older window, still scans request logs up to the cap, and the response's `coverage` field says whether those logs reach back to the window start.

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
- The traffic endpoint reads windows inside the 31-day minute retention from the rollups. Its 90-day window, and any window that starts before the retention, still scans request logs, which are pruned to 30 days and 100,000 rows by default, so a 90-day window can show less than 90 days. The response's `coverage` field reports this: `complete` is false, and `covered_from` gives the oldest request-log entry kept. "Traffic from rollups" below has the measurement and the details.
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

## Traffic from rollups

`statistics/traffic` answers a window inside the 31-day minute retention with one reverse range read over `usage_minutes`. The read decodes only each minute's totals row (kind 05) and model-provider rows (kind 09), and it filters by key before decoding. Its cost follows the rows the window holds, so a minute without traffic costs nothing. An earlier version read two key prefixes per minute, about 170 µs per minute of window, and was slower than the request-log scan at 7D and 30D on the spread database, so it was not kept. This section supersedes the `statistics/traffic` finding in the re-measurement above for windows inside the retention.

Windows that start before the retention, including 90D, keep the request-log scan. Its totals come from the rows that pruning kept.

Every response carries `coverage`. `source` names the path. `covered_from` is the second from which every request is counted: the window start for rollups, and one second after the oldest request-log entry kept for logs (null when the logs are empty). `complete` is true only when every request in the window is known to be counted. Pruning removes the oldest entries first, so a scan window is complete when its start is at or after `covered_from`. Logs that do not reach back to the window start report `complete: false` even when nothing was pruned, for example on a server younger than the window. Storing the pruning boundary would make the flag exact. That is a storage change and is not part of this change.

Measurement, run 2026-12-31 UTC, release builds of `b883428` ("before") and of the working tree on top of it ("after"):

- Machine: sandbox container, 4 vCPU, 16 GB RAM. The server and the Node client share the CPUs, and this machine's speed varied by about ±20% between runs.
- Workload: per range, 5 warmup attempts, then 60 attempts at concurrency 4. Every attempt returned 200. Before and after ran in one session, interleaved per database.
- Databases: each has about 24-field request records with UUID-length IDs, 4 providers and 6 models, and rollups built from its request logs.
  - spread: 52,480 rows over 30 days.
  - burst: 52,480 rows within 600 seconds.
  - dense: 150,000 rows over 7 days. Starting the server prunes the request log to 100,000 rows (`prune_request_logs_batch` clamps `max_rows` to 100,000), so the scan sees 100,000 rows while the rollups keep all 150,000.

Latency in ms, p50 / p95 over successful attempts. The requests column is the total the response reports. The data does not move, but each window is relative to the time of the request, so the dense counts drift during a run.

| Database | Range | Scan (before) | Rollup read (after) | Requests, before → after |
|---|---|---|---|---|
| spread | 1H | 2.9 / 5.1 | 1.6 / 3.5 | 21 → 20 |
| spread | 24H | 57.8 / 103.4 | 29.7 / 35.9 | 1,698 → 1,696 |
| spread | 7D | 347.7 / 709.9 | 214.6 / 244.3 | 12,193 → 12,192 |
| spread | 30D | 1,405.6 / 1,456.7 | 919.3 / 972.3 | 52,428 → 52,427 |
| burst | 1H | 1,726 / 3,152.4 | 6.2 / 9.4 | 52,480 → 52,480 |
| burst | 24H | 1,715.7 / 3,190.3 | 6.5 / 8.2 | 52,480 → 52,480 |
| burst | 7D | 1,738.6 / 3,229.3 | 5.9 / 8.9 | 52,480 → 52,480 |
| burst | 30D | 1,684 / 3,126.2 | 6.6 / 9.6 | 52,480 → 52,480 |
| dense | 1H | 7.8 / 14.3 | 3.5 / 6.7 | 183 → 149 |
| dense | 24H | 542.9 / 563.5 | 253.4 / 332.7 | 20,718 → 20,685 |
| dense | 7D | 2,584.8 / 2,674.9 | 1,638 / 1,720.4 | 100,000 → 149,256 |
| dense | 30D | 2,640.3 / 2,724 | 1,645.2 / 1,710.5 | 100,000 → 150,000 |

90D is the scan on both sides. Two interleaved runs per side show no difference beyond the noise: spread p50 1,629 and 1,587 ms before, 1,510 and 1,600 ms after; dense p50 3,153 and 2,633 ms before, 3,271 and 2,586 ms after.

What the numbers show:

- Burst data is the case the scan handles worst, about 1.7 s p50 at every range before. The rollup read answers 1H to 30D in 6 to 7 ms, because it touches only the minutes that hold rows.
- Spread data is faster at every range from 1H to 30D, by about 1.6 to 1.9 times at p50.
- Dense data: the rollup totals are complete. The scan saw 100,000 of the 150,000 rows, and its `truncated` flag stayed `false`.

Limits:

- A rollup read stops at 2,097,152 rows of any kind, or at 262,144 decoded totals and model-provider rows. It keeps the newest minutes and sets `truncated`. The measured databases stay below both limits. A unit test covers the truncation path with small budgets; no load test reached the limits.
- A minute counts whole, so a window that starts or ends inside a minute counts that minute in full. The request-log scan counts each row.
- The first 256 model-provider groups in newest-first order are admitted, and the rest go to `other`. The scan and the rollups can admit different groups when more than 256 groups exist in one window.
- Rollup model names are truncated to 200 characters, so a longer name can group differently from the scan.
- Request logs are pruned to `REQUEST_LOG_RETENTION_DAYS` (default 30) and to 100,000 rows. A window served by the scan sees only the rows that survived, and its response reports `truncated: false` while they stay under the cap. With default settings, the 90-day window shows at most the last 30 days of requests. This gap was already present before this change. The response's `coverage` field now reports it. Closing it fully needs rollups that live longer than 31 days, which is a storage change and is not part of this change. The decided path is in [ADR 0002](../design/adr-0002-statistics-coverage-and-admin-mcp.md): record the pruning boundary so `complete` becomes exact, and chart 90D on the dashboard. Neither is implemented yet.
- Each range has a sample of 60 attempts on one sandbox. These are latency figures for these reads, not throughput claims.
