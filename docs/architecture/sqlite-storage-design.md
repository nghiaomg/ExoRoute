# ExoRoute storage: LMDB → SQLite

Status: implemented in this release. The original design follows; the deviations below were
decided during implementation.

- The import restarts from the beginning when interrupted. It does not resume, because the source
  is read-only and the copy is cheap to repeat. The text below that says "resumable" is superseded.
- The request-log separate file (`requests.sqlite`) is deferred. This release keeps one database
  file, since cross-file atomicity with the counters and indexes is not yet verified.
- 0.3.0 removed `heed` and the LMDB importer. Upgrades from an LMDB store go through 0.2.9, and
  startup refuses to create a database beside a store that was never imported.
- The SQLite binding is `rusqlite 0.40` with bundled SQLite. Newer releases require Rust 1.89, and
  the project's MSRV is 1.88.

## 1. Current state (from the code)

- Storage is `heed` (LMDB), opened only in `src/infra/storage/` (environment.rs, read_txn.rs, write_txn.rs). Domain operations live in `src/infra/db/`.
- 32 named tables (`Table` enum in `records.rs`): providers, API keys, routes, usage minutes/windows, request logs and indexes, admin auth, streams, output styles, limits, and more.
- Records are bincode-encoded. Request logs are already compressed with zstd and a trained dictionary (`codec.rs`, `dictionary.rs`).
- Large request-log payloads go to append-only pack files (`request_packs.rs`, 8 MiB target), and LMDB holds the pointers. Map size is resized with a marker file.
- Telemetry already batches up to 256 messages per write (`TELEMETRY_BATCH_SIZE`, 15 ms flush). This matters for the write design below.

## 2. Conflict to resolve first

`AGENTS.md` says old SQLite files are intentionally ignored and must never be migrated, inspected, deleted or repurposed as part of an LMDB change. This request is the reverse direction (LMDB → SQLite, and importing SQLite). The rule has to be updated by you, or the design must explicitly exempt the new migration module. I will not change `AGENTS.md` without your go-ahead.

## 3. Goals and what can and cannot be promised

Goals from the request:
- Replace LMDB with SQLite as the primary store.
- Add compression for stored data.
- Import legacy LMDB, so provider data is not lost when upgrading.
- Import SQLite.
- Serve high parallel request volume with minimal resources, and not be a bottleneck compared with 9router or omniroute.

What I can promise: a design with bounded memory, one writer with batched commits, a bounded read pool, and a benchmark plan.

What I cannot promise yet: "millions of requests" or "no bottleneck vs 9router/omniroute". Neither claim has evidence. The benchmark in section 9 is required before any throughput claim. I have not measured those products.

## 4. Target architecture

Engine: SQLite in WAL mode, via `rusqlite` with the `bundled` feature. This adds a C dependency. It needs a license review (MIT), feature and lockfile review, and a check that `build.bat` and the Windows release still build.

Connections:
- One dedicated writer connection, owned by a single writer task. All writes go through a bounded channel (no unbounded channels), so backpressure is explicit.
- A small fixed read pool (for example 4 to 8 read-only connections, sized by config). Reads never block the writer in WAL mode.
- `journal_mode=WAL`, `synchronous=NORMAL` (durable on process crash; a power loss can lose the last commits, which must be stated to the user), `busy_timeout`, `cache_size` capped, `mmap_size` capped, `journal_size_limit` set, periodic `wal_checkpoint(TRUNCATE)` during idle.
- Every write is batched into one transaction. Telemetry keeps its 256-message batches. Request logs and usage counters are the hot path.

Schema, two options:
- Option A (phase 1, lower risk): a generic key/value table per logical table, `(key TEXT PRIMARY KEY, value BLOB)`, plus the existing secondary-index tables. The `Table` enum and the `Database` API stay the same, so callers do not change.
- Option B (phase 2): typed tables for the hot and queried data (request logs, usage minutes/windows, API keys). This gives real SQL indexes and pagination, which are the reasons to switch.
- Recommendation: Option A first, then move request logs and usage to typed tables with measured benefit.

Request logs: keep them in a separate SQLite file (`requests.sqlite`) so the config database stays small and its backups stay fast. Keep the existing zstd dictionary as the value codec.

## 5. Compression

- Keep app-level zstd. SQLite has no built-in transparent compression (a loadable extension would add a dependency and a runtime risk).
- Apply zstd to values over a size threshold (for example 512 bytes), with a one-byte format prefix (the existing `COMPRESSED_RECORD_PREFIX` pattern). Uncompressed rows stay readable.
- Use the existing dictionary for request-log values. Dictionaries are versioned and stored in the table, so old rows stay decodable.
- Bound decompressed size before allocating (the existing `MAX_SNAPSHOT_RECORD_BYTES` pattern) to prevent decompression bombs.
- Provider API keys stay encrypted at rest (existing `EXOROUTE_MASTER_KEY` scheme). Compression happens before encryption, never after.

## 6. Import of legacy LMDB and SQLite

Import sources:
1. Legacy LMDB directory (`~/.exoroute/...`), opened read-only, using a separate migration module that still uses `heed`. This is the only code that keeps LMDB as a dependency, and it can be removed later.
2. An existing SQLite file of ours (from a backup or a previous version).

Process:
- Explicit command or first-start prompt. Never silent. The admin UI shows progress and any failure.
- Read the source in bounded pages (no full-table load). Copy into the target in batches, each batch in one transaction.
- Verify after import: row counts per table, plus a checksum (BLAKE3 or SHA-256) over the sorted keys and value hashes, comparing source and target. The import fails loudly on any mismatch.
- Resumable: a `migration_state` table records the last committed table and key. A crash resumes from there.
- The legacy LMDB is never modified or deleted by the import. Deleting it is a separate, explicit action after the user confirms.
- Credentials: the import never logs secret values, and the source is opened with the same strict permission and symlink checks used today.
- Backup validation: a backup is validated (integrity check, schema version, row checksum) before it replaces live data.

Provider data protection: before any import writes, the legacy LMDB is copied (not moved) to a timestamped backup directory with strict permissions, and the copy is verified.

## 7. Failure, cancellation, concurrency

- Writer task owns the connection. Cancelling a request drops only its reply channel; the queued write still commits or is rejected atomically.
- Shutdown flushes the writer queue with a timeout (existing `FLUSH_TIMEOUT` pattern), then checkpoints the WAL.
- A single process owns the database file. The lock and symlink checks stay. Network filesystems are rejected, as with LMDB today.
- Secondary indexes are written in the same transaction as the primary record.
- No `unwrap`/`expect` on runtime data. Every SQLite error is mapped to a typed `StorageError` with non-secret diagnostics.

## 8. Phases

1. Design review and AGENTS.md decision (this document).
2. Storage trait and SQLite engine behind the existing `Database` API, with the generic KV schema. Tests for parity with the current LMDB tests (`src/infra/storage/tests.rs` has about 1,400 lines to port).
3. Legacy LMDB import module (read-only), plus SQLite import/export, with checksum verification and resume.
4. Compression codec for values and request logs, with dictionary versioning.
5. Typed request-log and usage tables, and a separate request database file.
6. Benchmark harness and results. Then decide whether to remove the `heed` dependency entirely (only after the legacy import is no longer needed, or never, if it stays a supported import source).
7. Windows and release checks (`build.bat`, `.github/workflows/release.yml`).

Estimated size: phases 2 and 3 are the bulk. Each phase is a separate reviewable change. Each change must pass the full Rust gate in AGENTS.md.

## 9. Verification and benchmark plan (required before performance claims)

Correctness:
- Parity tests: same operations on LMDB and SQLite produce identical reads.
- Import round-trip: LMDB → SQLite → compare checksums for every table, including empty tables, large values and compressed values.
- Crash-resume test: kill the import mid-table, restart, and confirm the final checksum matches.
- Corrupt-source test: truncated or tampered source fails with a typed error and writes nothing.
- Concurrency test: many concurrent readers and writers, with cancellation in the middle, and no lost or duplicated log rows.

Benchmark (to be defined with you before running):
- Machine: CPU, RAM, disk type, OS. Recorded with the results.
- Workload: request mix (chat/completions/streaming), concurrency levels, payload sizes, duration, warm-up.
- Metrics: writes/sec, p50/p95/p99 request latency, peak RSS, disk bytes per 1M logs before and after compression, WAL size.
- Baseline: current LMDB build on the same machine and workload. 9router and omniroute can only be compared if they are run locally on the same workload. I will not compare against published numbers.
- Sample size: at least 3 runs per configuration, with variance reported.

## 10. Decisions I need from you

1. Approve the SQLite choice and the separate request-log database file (section 4), or prefer one file?
2. Approve Option A first (generic KV), with typed tables only after measurement (section 4)?
3. Keep LMDB as a read-only legacy import source permanently, or remove `heed` after a successful import window?
4. Update `AGENTS.md` for the new migration direction (section 2)?
5. Is `synchronous=NORMAL` acceptable (possible loss of the last commits on power loss), or must it be `FULL`?
6. For the benchmark: which workload do you consider representative, and should I run 9router and omniroute locally for comparison?

## 11. Risks

- A bundled C SQLite increases build time and binary size, and needs a Windows build check.
- SQLite single-writer throughput is bounded by commit rate. Batching mitigates this but must be measured.
- Compression costs CPU on write and read paths. The threshold and level need the benchmark.
- Migration risk is the main one: a bad import could lose provider data. The backup and checksum steps in section 6 exist for this reason.

## 12. Data safety (implemented)

- **Identity marker.** Opening a populated database writes `<database>.identity` beside it. While the marker exists, a missing or zero-byte database file is reported as `Corrupt` and is never recreated, and the legacy LMDB import does not run.
- **Integrity check at open.** `PRAGMA quick_check` runs before any write. A failure stops startup and leaves the files untouched.
- **Row checksums.** Each row carries `checksum`, the first eight bytes of SHA-256 over the key, encoding tag and stored bytes. Reads verify it and return `Corrupt` on a mismatch, so a changed byte that `quick_check` cannot see is still reported. The column is added with `ALTER TABLE` on existing databases, so no storage format bump is needed; rows without a checksum are filled in at open in bounded transactions.
- **Network filesystems.** On Linux the database directory is checked with `statfs`; NFS, SMB/CIFS, Ceph and AFS are refused. Windows and macOS are not checked yet.
- **File identity at runtime.** Every five seconds the process checks that the database path still names the file it opened (device and inode on Unix). A removed, emptied or replaced file marks the database failed: reads and writes return `Corrupt` and readiness reports not ready.
- **Snapshots.** `VACUUM INTO` through a read-only connection writes `<backup dir>/<kind>-<millis>.sqlite3`, integrity-checked before it is renamed into place. Three kinds exist:
  - `exoroute-` daily: taken at startup when the newest is older than 24 hours, then daily; the newest seven are kept.
  - `config-` after a committed non-telemetry write has been quiet for 60 seconds, at most every five minutes; the newest twenty are kept. Telemetry and request-log writes use `write_untracked` and do not trigger them.
  - `manual-` from `exoroute db backup`; never pruned.
  A snapshot is also taken before a database import replaces data.
- **Backup directory.** `EXOROUTE_BACKUP_DIR` moves snapshots to another disk. The default is `backups/` beside the database.
- **Recovery commands.** `exoroute db check` runs the integrity check and counts rows per table. `exoroute db list` shows snapshots and whether each verifies. `exoroute db restore <snapshot> --yes` and `exoroute db recover --yes` replace the database files while holding the database lock; the replaced files are moved to `<backup dir>/quarantine/<millis>/`, never deleted. `recover` first salvages the readable rows of the damaged file into `salvaged.sqlite3` in that quarantine directory, then restores the newest snapshot that verifies. `exoroute db salvage <src> <dst>` copies readable rows of any file into a new database, reporting the first unreadable point per table.
- **Dashboard.** The overview endpoint returns `storage_healthy`; the overview page shows an alert when it is false.
- **Durability.** The writer uses `synchronous=FULL`, and `fullfsync` on macOS. Measured on one machine: single-row commit p50 0.09 ms, versus 0.03 ms with `NORMAL`.
- **Master key.** A missing `EXOROUTE_MASTER_KEY` is generated only when no provider credential is stored.

Request logs in a separate file (implemented):

- `request_logs` and `request_log_index` live in `<database stem>.requests.sqlite3` beside the main file. Routing is by table in `ReadTxn` and `WriteTxn`, so callers are unchanged.
- Each read takes one reader from each file. Each write takes the single writer gate, then begins an immediate transaction on both files and commits main first, requests second. If the second commit fails after the first succeeded, the two files can disagree about that one operation; request logs are derived telemetry and the rollups are rebuilt from them.
- Snapshots (`VACUUM INTO`) copy only the main file. The export archive still includes request logs when the operator asks for them, because it reads through the same routing. A snapshot restore does not roll back request logs, which stay in the request-log file. A damaged request-log file is moved to quarantine by `exoroute db recover`, and the next open starts an empty one.
- Databases written before the split are moved at open, in batches of 256 rows: each batch is committed to the request-log file, then deleted from the main file. A crash between the two steps leaves a duplicate that reads never see; the next open finishes the move.
- Opening a database now opens two files; `exoroute db check` reports both.

Windows: `GetDriveTypeW` refuses `DRIVE_REMOTE` (network drives and UNC shares). `cargo check` passes for `x86_64-pc-windows-gnu`; the code has not run on Windows.

Measured: backfilling checksums on 200,000 small rows took 2.0 s on this machine (debug test build, 4 CPUs, one run). Larger or bigger values will take longer.

Verified by compilation only, not by running:
- macOS: `cargo check` and `cargo clippy -D warnings` pass for `aarch64-apple-darwin`, using zig as the C compiler for the `ring` and `zstd-sys` build scripts (`pip install ziglang`, wrapper that drops Apple-only flags). The `fullfsync` path is compiled but has not run on macOS.
- Windows: `cargo check` passes for `x86_64-pc-windows-gnu`, including the `GetDriveTypeW` check. It has not run on Windows.

Measured on one development machine (4 CPUs, not a production benchmark):
- Checksum backfill: 200,000 small rows, 2.0 s (debug test build).
- Request-log move at open: 100,000 rows of 1 KiB payloads, 2.1 s (release test build). The payload pattern compresses well; the main file was 32.8 MiB before the move. Real request logs may compress less.

Checkpoints: after each scheduled snapshot the writer runs `PRAGMA wal_checkpoint(TRUNCATE)`. Right after that, the main file alone is a complete copy. Telemetry writes refill the log quickly, so a file-only copy taken later still misses recent commits. Use `exoroute db backup` for a consistent copy. `db check` warns when a `-wal` with data is present.

Known limits:
- Copying only the main file without its `-wal` loses recent commits silently. Removing that risk would need `journal_mode=DELETE`, which blocks readers during each commit; it was not adopted.
- SQLite discards corrupt WAL frames without an error, and row checksums do not cover the `-wal`.
- A checksum failure stops all writes in the process until a restore. Isolating a single bad row would need a design change.
