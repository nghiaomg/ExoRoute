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

## 5. Statistics cost (p95 evidence)

Measured on 50,000 request-log rows, 4 cores, release build, N=50 at concurrency 4:

| Endpoint | p95 before | p95 after releasing the drop lock |
|---|---|---|
| statistics?range=1d | 3,048 ms | 2,192 ms |
| statistics?range=7d | 3,263 ms | 2,214 ms |
| statistics?range=30d | 3,726 ms | 2,399 ms |
| api-keys/{id}/statistics | 2,810 ms | 2,199 ms |
| api-keys (list) | 1,641 ms (subagent run, not reproduced) | about 2,100 ms |

Single request at concurrency 1 is about 0.9 s for every statistics endpoint. The remaining cost is the history scan: up to 100,000 request-log rows, each decoded in full, with per-row string allocation.

The structural fix is to store per-window aggregates for provider, status, latency buckets and cost, updated in the persist path like `UsageWindows`, and read them with bounded point reads. Required pieces:

- new dimension kinds in `UsageWindows` / `UsageMinutes` for provider, status and cost;
- expiry for them in the existing retention sweep;
- a rebuild for existing data: the history rows are still present, so a one-time rebuild from `RequestLogs` can fill the aggregates. Until it finishes, the response must carry `history_incomplete`, as it does for truncation today;
- budget enforcement reads the 30-day cost aggregate with one point read per key, which removes the per-request scan on budgeted keys.

Decision needed: approve the rollup change and the rebuild, or keep the scan and accept about 0.9 s per statistics request.

## 6. Limits of this proposal

- Nothing here is measured after implementation; the numbers above are from the current build only.
- Option A keeps only the final attempt's outcome in the request list; `attempts` counts how many attempts the request made.
- Option A loses per-attempt error detail in the request list. Per-attempt detail stays in the process log (`tracing`) and in provider usage.
