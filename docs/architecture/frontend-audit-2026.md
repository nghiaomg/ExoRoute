# Kiểm toán SOLID triệt để — ExoRoute

> **Lịch sử.** Báo cáo này viết khi ExoRoute còn dùng LMDB (`heed`). Hiện dữ liệu nằm trong SQLite; xem [`sqlite-storage-design.md`](sqlite-storage-design.md). Các nhận xét về LMDB ở dưới mô tả engine cũ, giữ để tham khảo.

## Kết luận

Hệ thống **chưa đạt SOLID triệt để**. Tầng thư mục và ngân sách 800 dòng được kỷ luật tốt.

Nợ lớn nhất gồm `ProviderAdapter` 43 method, `AppState` trong 338 chữ ký, và `Table::` phân tán khắp các tầng.

Báo cáo liệt kê **110 finding** `S-01…S-24`, `O-01…O-18`, `L-01…L-16`, `I-01…I-24`, `D-01…D-28`.

Mỗi finding có bằng chứng file:dòng trên snapshot hiện tại và hướng sửa triệt để.

Không sửa code production trong đợt này. File mới này tách riêng khỏi `docs/architecture/frontend-migration-report.md` đang untracked.

## Điểm số

| Nguyên tắc | Điểm/10 | Nhận định |
| --- | ---: | --- |
| S — Single Responsibility | 6,5 | Thư mục tốt, còn god-file và hàm 150–469 dòng |
| O — Open/Closed | 6,0 | Thêm provider rẻ, thêm protocol rất đắt |
| L — Liskov Substitution | 5,5 | Mặc định trait che lỗi, thiếu contract test chung |
| I — Interface Segregation | 5,0 | Hai interface béo chi phối toàn hệ thống |
| D — Dependency Inversion | 5,5 | Handler và adapter phụ thuộc kiểu cụ thể |
| **Trung bình** | **5,8** | Cần đợt refactor interface có thứ tự |

Ba việc nâng điểm nhanh nhất: contract test 44 adapter; tách trait năng lực; thu hẹp `AppState`.

## Phạm vi và phương pháp

Snapshot gồm HEAD `979a56f` cộng working tree đang dirty tại thời điểm đọc.

Đọc tay các điểm nóng cộng quét lượng toàn bộ `src/**/*.rs` và `web/src/**/*` bằng script tự viết.

"Production" theo `scripts/check_source_boundaries.mjs:38`: cắt tại `mod tests` đầu tiên, loại file `tests.rs`/`tests/`.

Lệnh `node scripts/check_source_boundaries.mjs` đã chạy và **đạt**: 4 file allowlist, 127 file miễn trừ.

Chưa chạy `cargo test`, `cargo clippy` hay `npm run check` trong đợt này. Đây là kiểm toán tĩnh.

| Chỉ số đo được | Giá trị |
| --- | ---: |
| File Rust production / test-only | 345 / 115 |
| Dòng Rust production | 84.451 |
| Hàm ≥80 dòng (≥120 / ≥150) | 137 (60 / 30) |
| Hàm ≥7 tham số | 28 |
| File production >400 dòng (>600) | 58 (23) |
| `match` / `.clone()` production | 861 / 825 |
| Tham chiếu / tham số `AppState` | 507 / 338 |
| Vị trí `State<AppState>` | 115 trong 45 file |
| Tham chiếu / tham số `Database` | 135 / 57 |
| `Table::` production | 986 lần |
| `.text("…")` trên `Record` | 355 lần |
| `serde_json::Value` | 1.451 lần |
| `use super::*` | 191 lần, 176 file |
| Trait tự định nghĩa | 10 (1 trait 43 method, 9 trait còn lại 1–2 method) |
| Adapter trong bảng `ADAPTERS` | 44 tại `registry.rs:215` |
| Component Svelte | 91; feature có `onMount`: 21 file |

`unwrap()` trong phần production theo định nghĩa trên: 4 lần. `expect(`: 85 lần, phần lớn ở test helper và limiter tĩnh. Dấu `panic!`/`todo!`: 0.

## S — Single Responsibility

**S-01 [P1] `src/admin/request_logs.rs` ôm bốn việc — `request_logs.rs:29,342,367,403,458,477,720`**

File production 741 dòng chứa list, lookup tên API key/proxy, live SSE và delete. Sửa live stream phải chạm file truy vấn. Tách thành `query.rs`, `live.rs`, `lookup.rs`, `delete.rs` trong thư mục `request_logs/`; barrel cũ chỉ re-export.

**S-02 [P1] `validate_backup_payload` dài 469 dòng — `src/admin/database/validate.rs:3`**

Một hàm duyệt mọi bảng, giữ 8 cấu trúc tích luỹ. Thêm bảng phải sửa hàm khổng lồ. Mỗi bảng một hàm `validate_*` nhận `&mut ValidationState`; hàm gốc chỉ còn dispatch theo bảng tĩnh.

**S-03 [P1] CRUD provider là hai hàm khổng lồ trùng khuôn — `crud_update.rs:30` (300 dòng), `crud_create.rs:25` (245 dòng)**

Hai hàm tự validate, đọc/ghi DB, mã hoá, ghi index, notify.Logic trùng sẽ lệch theo thời gian. Trích `ProviderWriteService` thuần; handler chỉ map HTTP. Thay `expect` ở `crud_create.rs:99` và `crud_update.rs:94` bằng lỗi tường minh.

**S-04 [P1] 12 cloud adapter trong một file 761 dòng — `cloud_api/mod.rs:47,106,195,252,307,362,417,490,545,600,655,710`**

76 hàm, 12 struct trong cùng `mod.rs`. Sửa một provider chạm file của 11 provider còn lại. Mỗi adapter một thư mục con, hoặc gộp mẫu thuần suffix vào `CompatAdapter` như `compat/mod.rs` đã làm.

**S-05 [P2] `registry.rs` 780 dòng trộn bốn vai — `registry.rs:27,215,296,725`**

Chứa kiểu, bảng `ADAPTERS`, bảng descriptor và dispatch local transport. Mọi thay đổi catalogue đụng cùng file nóng. Tách `types.rs`, `catalog.rs`; dispatch local đi qua trait theo O-03.

**S-06 [P1] `runtime.rs` sao chép bề mặt trait thành khoảng 25 free function — `runtime.rs:108-422`**

Mỗi hàm chỉ lookup rồi gọi một method: `resolve_oauth_request_auth`, `fetch_*_usage`, `test_*`, `discover_oauth_models`. Thêm method phải thêm wrapper. Xoá wrapper; caller giữ `&'static dyn ProviderAdapter` trực tiếp.

**S-07 [P2] `provider_adapters/mod.rs` vừa là trait vừa là barrel vừa chứa relay — `mod.rs:147,529,580,602`**

Trait 43 method, `pub use runtime::*`, re-export dispatch và hai hàm relay workspace ở cuối file. Bề mặt công khai không đọc được trong một chỗ. `mod.rs` chỉ khai module và re-export có chọn lọc.

**S-08 [P1] `state/mod.rs` 772 dòng chứa 4 struct và constructor 216 dòng — `state/mod.rs:69,102,128,228,314`**

`AdminRuntime` ~24 trường, `GatewayGates` ~17 trường, kèm 8 khối `RateLimiter::new(...).expect(...)` lặp tại `:346-405`. Mỗi slice về file sở hữu kèm constructor; limiter sinh từ bảng cấu hình tĩnh.

**S-09 [P2] `request_preparation.rs` trộn tải route, flatten và thuật toán — `request_preparation.rs:258,404,442,453,553,642`**

Load route (`&Database` tại :404,442,453,517), flatten combo và sắp xếp target cùng file. Tách `route_store.rs` khỏi phần chuẩn bị thuần trên danh sách target.

**S-10 [P2] `gateway/streaming/extract.rs` làm ba việc — `extract.rs:12,89,378,425,501,538`**

Trích text, tích luỹ tool-call và tính usage/cost, mỗi việc lặp `match protocol` riêng. Tách accumulator tool-call thành file riêng; trích xuất đi qua trait theo O-05.

**S-11 [P1] Hai bộ trích xuất delta song song — `gateway/streaming/extract.rs:12` gặp `admin/workspace/delta.rs:33,59,88,151,215`**

Gateway dùng hàm rời; workspace dùng `extract_upstream_delta` tại `stream.rs:339`. Cùng frame SSE được hiểu bởi hai bộ code. Một module trích xuất ở tầng protocol dùng chung cho cả hai đường.

**S-12 [P1] Ba god-module codec — `protocol/request_encode.rs:85` (220 dòng), `request_metadata.rs:53` (172 dòng), `parse.rs` mật độ `Value` cao nhất (79 lần)**

Encode phủ cả ba họ trong một hàm; metadata trộn effort với responses metadata. Tách encoder theo protocol sau trait O-02; tách `effort` khỏi `responses_metadata`; tách `parse` thành content/usage/tools.

**S-13 [P2] `protocol/thinking.rs` trộn parse và rewrite theo protocol — `thinking.rs:5,25,81,142,176`**

`finalize_thinking_payload` match bốn protocol ngay trong module parse. Tách `thinking/parse.rs` khỏi `thinking/rewrite.rs`; rewrite đi theo codec của protocol.

**S-14 [P2] Telemetry ôm nhiều vai — `infra/telemetry/history.rs:185`, `mod.rs:66-150`, `queries.rs:199,203`**

`scan_history` 229 dòng; `mod.rs` chứa kiểu, hàng đợi và re-export; faults phụ như `unix_time_millis` nằm trong `queries.rs`. Tách bước đọc hàng khỏi gộp số liệu; kiểu về `types.rs`; clock về module thời gian dùng chung.

**S-15 [P2] `key_portal.rs` 751 dòng trộn MAC, cookie, stats, export — `key_portal.rs:224,241,265,317,363,456,605,706`**

Logic tiền mật nằm chung file với handler thống kê và xuất dữ liệu. Tách `session.rs` (MAC/expiry), `cookie.rs`, `handlers.rs`, `stats.rs`.

**S-16 [P2] `admin/database.rs` rebuild index của mọi miền — `database.rs:283,343,387,407,424,460,502,531,570,615,670`**

Mười một hàm `index_*` của provider, route, proxy, request-log cùng một file trung tâm. Mỗi miền sở hữu `rebuild_indexes` của nó; `database.rs` chỉ điều phối danh sách đã đăng ký.

**S-17 [P2] `admin/webhooks.rs` 574 dòng ôm settings, validate, dispatch và gửi HTTP — `webhooks.rs:1-60`, 10 tham số `AppState`**

Gửi cảnh báo và kiểm tra cấu hình không tách được. Tách `settings.rs`/`validate.rs` khỏi `dispatch.rs` sau trait `AlertSink` theo D-10.

**S-18 [P2] `admin/api_keys.rs` 733 dòng ôm scope, phân trang và handler — `api_keys.rs` nhận `&Database` tại `validated_scope`**

Thêm trang danh sách tương tự phải chép lại khuôn. Tách `scope.rs`; helper phân trang/cursor dùng chung cho admin list.

**S-19 [P2] `provider_adapters/keys.rs` 566 dòng tự quyết thứ tự và cooldown — `keys.rs:33-63,75-126`**

Cursor đọc chuỗi `"invalid"`/`"invalidated_at"` rồi tự tính cửa sổ mở lại key. Tách duyệt cursor khỏi chính sách đủ điều kiện; cursor nhận predicate.

**S-20 [P1] `gateway/continuity/records.rs` 731 dòng trộn run, journal và replay — `records.rs:81,216,257,368,472,558,646`**

Mười tham số `&Database`, cao nhất codebase. Tách `runs.rs`, `journal.rs`, `replay.rs`; journal writer thành struct sở hữu kho ghi.

**S-21 [P2] Cặp codec settings gương nhau 245/196 dòng — `infra/db/settings_records/operational.rs:8,253`**

Encode và decode viết tay từng trường bằng chuỗi, phải sửa đúng thứ tự ở cả hai chiều. Một bảng khai báo trường sinh cả hai chiều; mỗi chiều dưới 60 dòng.

**S-22 [P2] `model_probes.rs` 715 dòng điều phối ba đường probe trùng bước — `model_probes.rs:75,282,417,518,625`**

`test_models`, `test_one_model`, `test_mixed_credentials` cùng lặp nạp credential và gọi adapter. Một `ProbeService` dùng chung; ba entry point chỉ khác nguồn credential.

**S-23 [P1] Hai trang Svelte allowlist ôm toàn bộ vòng đời — `DashboardCombosPage.svelte` 1.200 dòng (56 `let`, 30 `$state`), `DashboardProvidersPage.svelte` 835 dòng (41 `let`, 18 `window.`)**

Sửa dialog phải đọc cả trung tâm trạng thái. Mỗi trang tách store `.svelte.ts` sở hữu fetch/mutation/pagination, component con sở hữu dialog; page còn lại là composition mỏng. Gỡ khỏi `oversizedAllowlist` trong `check_source_boundaries.mjs:18-20` sau khi tách.

**S-24 [P1] Ba trang lớn chưa allowlist cộng shell ôm router/auth/theme — `DashboardChatPage.svelte` 800 dòng, `[REDACTED CREDENTIAL]` 795 dòng, `DashboardRequestsPage.svelte` 703 dòng, `App.svelte` 578 dòng với 46 tham chiếu `window.`**

Chat tự đọc/ghi 7 khoá `localStorage`; RequestsPage 25 import, 5 `$effect`. Tách session/composer store cho chat, bảng/filter store cho requests; tách `App.svelte` thành router, auth-bootstrap và composition dưới 250 dòng.

## O — Open/Closed

**O-01 [P1] Thêm protocol buộc sửa ít nhất 28 file — `src/protocol/model.rs:7,40`**

`Protocol` 3 variant, `UpstreamProtocol` 4 variant. Tham chiếu dày nhất: `streaming/extract.rs` 24, `thinking.rs` 14, `preflight.rs` 12. Chuỗi protocol thô xuất hiện 135 lần. Định nghĩa trait codec theo protocol và một bảng đăng ký tĩnh; phần còn lại không chứa `match protocol`.

**O-02 [P1] `encode_openai_family_request` là điểm đóng — `request_encode.rs:85` (220 dòng)**

Một hàm cho cả ba họ; `protocol/mod.rs:106` lại match để rẽ Google. Mỗi họ một encoder sau trait `RequestEncoder`; hàm cũ thành dispatcher một dòng.

**O-03 [P1] Dispatch local transport đóng theo chuỗi — `registry.rs:725-736`**

`match adapter_id` cho Devin CLI, Devin Desktop, Kiro, kèm `allow(clippy::too_many_arguments)` và 9 tham số. Thêm transport thứ tư phải sửa registry. Method mặc định `local_transport()` trên trait trả `None` mặc định; registry chỉ tra bảng.

**O-04 [P1] Đặc thù provider nằm ngoài adapter bằng `adapter_id ==` — 20 vị trí, 16 file**

Ví dụ: `models_import.rs:136` (Antigravity prune), `admin/providers/keys.rs:225` và `provider_adapters/keys.rs:238` (Codex), `cline/mod.rs:69-80` (ClinePass), `qoder/catalog.rs:26`, `app/provider_model_sync.rs:63` (OpenCode). Mỗi đặc thù thành method trait hoặc capability có kiểu.

**O-05 [P1] Streaming trích xuất đóng theo protocol ở năm hàm — `extract.rs:12,378,425,501,538`; `translate_driver.rs:141`; `messages.rs:125`**

Thêm upstream protocol phải thêm nhánh ở nhiều file. Trait `StreamFrameExtractor` theo protocol trả `UpstreamDelta` chuẩn hoá; driver không còn `match` protocol.

**O-06 [P2] Hai bảng capability song song phải khớp bằng kỷ luật — `presets.rs:204` gặp `registry.rs:27,276`**

`AdapterCapabilities` khoảng 14 cờ từ preset YAML và `ProviderCapabilities` từ descriptor tĩnh chồng lấn nhau. Một nguồn sự thật duy nhất; thêm kiểm tra đối chiếu đủ 44 adapter bằng khung `registry_catalog.rs:7`.

**O-07 [P2] Mười hai endpoint cloud lặp cùng khuôn — `cloud_api/mod.rs:55,114,203,260,315,370,425,498,553,608,663,718`**

Mỗi adapter tự match suffix rồi gọi helper chung; `compat/mod.rs:23` đã chứng minh một impl dùng cho 11 provider. Một struct cấu hình hoá `suffixes` dùng chung.

**O-08 [P2] Bảng model→protocol viết cứng theo tên model — `opencode/routing.rs:88,128`, `antigravity/catalog.rs:215`, `antigravity/probes.rs:17`**

Hàng chục tên model trong `match`; `qoder/probe.rs:35-37` nhận diện upstream bằng `base_url.contains`. Chuyển bảng vào preset YAML có validate ở `build.rs`; suy upstream từ `adapter_id` sẵn có.

**O-09 [P1] Thêm provider chạm bốn bảng đăng ký — `ids.rs`, `registry.rs:215`, `registry.rs:296`, preset YAML qua `build.rs`**

Quên một bảng cho `capabilities() == None` ở runtime thay vì lỗi biên dịch. Một khai báo duy nhất sinh cả ba bảng; script ranh giới đối chiếu số adapter với số descriptor.

**O-10 [P1] Lưu OAuth chép bảy bản gần giống hệt — `auth/muse/store.rs:24`, `kiro/store.rs:16`, `qoder/store.rs:20`, `kilocode/store.rs:16`, `antigravity/account_store/save.rs:6`, `cline/account.rs:8`, `codex/account.rs:4`**

Cùng khuôn: đọc provider, kiểm tra adapter, serialize, `uuid`, mã hoá, ghi record và index. Một hàm mẫu `save_oauth_account_record` dùng chung; adapter chỉ còn codec và identity.

**O-11 [P1] Probe OAuth chép sáu bản và đã lệch tham số — `cline/probe.rs:6`, `codex/probe.rs:3`, `kilocode/probe.rs:14`, `muse/probe.rs:19`, `qoder/probe.rs:16`, `antigravity/probes.rs:81`**

Cùng khuôn auth→endpoint→egress client, nhưng `allow_local` lúc `false` (cline:33, codex:31) lúc lấy config (kilocode:41, muse:59). Một pipeline probe dùng chung nhận resolver, protocol và body.

**O-12 [P2] `prepare_body` bắt buộc nhưng đa số là bản rỗng — khai báo `mod.rs:171`**

Mười hai bản rỗng trong `cloud_api/mod.rs:71,126,217,272,327,382,437,510,565,620,675,730` cộng compat/openrouter/devin/kilo/kiro/freebuff/generic/muse. Chỉ codex/command_code/opencode biến đổi thật. Cấp mặc định rỗng cho trait và xoá các bản rỗng.

**O-13 [P2] Rewrite thinking đóng theo protocol — `thinking.rs:81`**

Bốn nhánh chọn key messages/content khác nhau bằng tay. Bảng `(messages_key, content_key, preserve_empty)` theo protocol trong trait codec O-01.

**O-14 [P2] Thêm trang frontend chạm ba nơi — `feature-registry.ts`, `App.svelte` (dashboardShellPages, pageTitles), `navigation.ts`**

Bộ ba dễ lệch nhau; route `api-keys/*` xử lý bằng `startsWith` riêng. Một bảng khai báo trang duy nhất `{route, title, loader, shell}`; các nơi còn lại đọc từ bảng.

**O-15 [P3] Thêm locale chạm ba điểm — file ~3.090 dòng, loader `i18n.ts:33-44`, `localeOptions`**

Sinh loader từ một danh sách locale; kiểm tra parity khoá trong đường kiểm tra của frontend.

**O-16 [P2] Bản sao capability owned lặp 14 trường — `presets.rs:10-43` `RuntimeAdapterCapabilities`/`RuntimeProviderPreset`**

Thêm một cờ phải sửa struct tĩnh, struct runtime, `From` thủ công và YAML. Runtime chỉ giữ phần overlay thật; còn lại tham chiếu `&'static ProviderPreset`.

**O-17 [P2] Hai đường tự dựng HTTP client ngoài egress — `vertex/mod.rs:362`, `admin/proxies/check.rs:297`**

Chính sách DNS pinning và redirect của egress không bao phủ hai luồng này. Đưa cả hai qua `egress::provider_client_with_proxy`.

**O-18 [P3] `oversizedAllowlist` trong `check_source_boundaries.mjs:16-22` là danh sách đóng bằng tay**

Entry chỉ có lý do, không có hạn xử lý. Thêm hạn và nhắc khi quá hạn; mục tiêu xoá hai entry Svelte bằng S-23 thay vì gia hạn.

## L — Liskov Substitution

**L-01 [P1] Mặc định "không hỗ trợ" dạng dữ liệu che lỗi thay thế — `mod.rs:351,368,395`**

`read_event_stream` mặc định lỗi, `discover_api_key_models` trả `Unsupported`, `test_oauth_model` trả outcome `test_passed: false`. Override thật rất ít: read 3 adapter, discover 1, test-oauth 1. Adapter quên cài đặt vẫn biên dịch và hỏng muộn. Trait năng lực I-01 để method không tồn tại khi không hỗ trợ.

**L-02 [P2] `prepare_body` là method bắt buộc duy nhất không mặc định — `mod.rs:171`**

Hợp đồng thay thế bất đối xứng với phần còn lại của trait. Xem O-12: cấp mặc định rỗng.

**L-03 [P2] Outcome test không phân biệt "không hỗ trợ" với "upstream hỏng" — `mod.rs:371-395`**

Mọi lỗi đều thành `test_passed: false` kèm chuỗi. Đổi thành enum `Passed | Failed | Unsupported`, ép caller match tường minh như `ModelDiscoveryResult` đã làm ở `registry.rs:84`.

**L-04 [P2] Mặc định auth từ chối OAuth, các probe lệch chính sách `allow_local` — `mod.rs` (apply_request_auth), `cline/probe.rs:33`, `codex/probe.rs:31` gặp kilocode/muse nêu ở O-11**

Adapter thừa hưởng mặc định sẽ từ chối credential hợp lệ muộn ở request đầu. Kiểm tra sớm ở `validate_config`: khai OAuth mà không hỗ trợ thì fail lúc cấu hình.

**L-05 [P2] `repair_rejected_credential` mặc định `false`, gần như không adapter nào ghi đè — `mod.rs` (mặc định), facade `dispatch.rs:76`**

Không phân biệt được "không cần sửa" với "chưa cài đặt". Khai năng lực bắt buộc trong descriptor hoặc trait riêng; contract test L-12 ép khai rõ.

**L-06 [P2] `wants_event_stream` suy từ cờ chứ không từ hành vi thật — `mod.rs:254`, `runtime.rs:218`**

Chỉ 4 file ghi đè, trong khi `read_event_stream` thật chỉ có 3. Tổ hợp cờ bật mà đọc stream không được tạo lỗi runtime. Gộp vào trait `EventStreamAdapter` với một method bắt buộc.

**L-07 [P2] Retry OpenCode nằm ngoài trait, ngủ cứng 500ms — `gateway/execution/send.rs:167-185`**

Gateway tự quyết retry 401/403 bằng session mới cho OpenCode Go/Zen. Adapter khác có nhu cầu tương tự không tái dụng được. Method `on_auth_rejection -> RetryAction` mặc định `Failover`; độ trễ đưa vào `UpstreamSettings`.

**L-08 [P2] Quota Antigravity nằm ở ba file gateway — `gateway/execution.rs:88-94`, `execution/outcome.rs:98`, `execution/classify.rs:163`**

`is_quota_rejection` đặc biệt hoá Antigravity+409; breaker set/clear đều so chuỗi. Ba điểm phải đồng bộ tay. Method trait `is_quota_rejection`, `on_quota_rejection`, `on_success_clear_breaker` mặc định no-op.

**L-09 [P3] `should_mark_api_key_invalid` mặc định chỉ 401 — `mod.rs` (mặc định), 4 file ghi đè**

Upstream trả 403 cho credential hỏng thật có thể không bị vô hiệu đúng lúc. Mặc định giữ an toàn (không tự vô hiệu), adapter ghi đè kèm fixture contract test 401/403.

**L-10 [P2] Lỗi OAuth mặc định là chuỗi đồng dạng — `mod.rs` vùng OAuth: authorization_url, pkce_challenge, start/poll_device, exchange_oauth_code**

Override rất thưa: start-device 2 file, poll 1, exchange 1. Caller không phân biệt bằng code được. Biến thể lỗi có kiểu `Unsupported(&'static str)` thay cho `String`.

**L-11 [P2] `validate_config` mặc định chỉ kiểm tra auth type, 20 file ghi đè lệch nhau — `mod.rs` (mặc định), `cloud_api/mod.rs:24`, `compat/mod.rs:43`**

Cloud và compat tự viết kiểm tra protocol khác nhau cho cùng tập protocol. Nâng kiểm tra protocol lên mặc định của trait bằng `supported_upstream_protocols` ở `presets.rs:209`.

**L-12 [P1] Chưa có contract test chạy chung cho cả 44 adapter**

Có khung lặp ở `tests/registry_catalog.rs:7` và `compat/tests.rs:19`, nhưng test adapter còn lại viết rời. Bộ test tham số hoá theo `ADAPTERS`: endpoint đủ 4 protocol, auth đủ auth type trong preset, prepare_body không panic. Đây là điều kiện tiên quyết cho I-01.

**L-13 [P2] `upstream_endpoint` mặc định loại Google thành lỗi chuỗi — `mod.rs:150-162`, 9 file ghi đè**

Hành vi "không hỗ trợ protocol" không nhất quán giữa các adapter. Lỗi có kiểu như L-10 cộng contract test adapter×protocol theo L-12.

**L-14 [P2] Hai hợp đồng trích xuất stream song song — `streaming/extract.rs:12` gặp `workspace/delta.rs:33`**

Xem S-11: một bộ trích xuất chuẩn hoá duy nhất, tránh lệch hành vi giữa gateway và dashboard chat.

**L-15 [P3] `ProviderKeyList.svelte` dùng 15 `export let` thế hệ cũ — `ProviderKeyList.svelte:10-24`**

Phần còn lại đã sang `$props()`; hai kiểu khai báo cùng tồn tại làm kiểm tra kiểu không nhất quán. Chuyển sang `$props()`, gom 5 callback thành `actions` và `pagination`.

**L-16 [P3] `normalize_response` mặc định identity, chỉ 3 file ghi đè — `mod.rs` (mặc định), `cline/mod.rs`, facade `runtime.rs:240`**

Caller không biết response đã chuẩn hoá hay chưa; hai đường gateway và workspace relay đi qua hai điểm khác nhau. Gom về một điểm chuẩn hoá duy nhất trong pipeline.

## I — Interface Segregation

**I-01 [P1] `ProviderAdapter` 43 method thuộc ít nhất 7 nhóm — `provider_adapters/mod.rs:147`**

Nhóm endpoint, body/header, auth/credential, event stream, discovery/probe, OAuth/device, usage/save-account, sign-in assist, workspace relay. Đếm override: endpoint 21 file, validate 20, prepare_body 21, nhưng wants_event_stream 4, read_event_stream 3, discover_api_key 1, fetch_usage 1, repair 1. Adapter chỉ cần endpoint vẫn phải biết 42 method còn lại.

Sửa triệt để từng đợt, facade cũ giữ trong lúc chuyển: `EndpointAdapter` (định tuyến/validate), `BodyAdapter` (prepare/normalize/headers), `RequestAuthAdapter`, `DiscoveryAdapter`, `ProbeAdapter`, `EventStreamAdapter`, `OAuthAdapter`, `UsageAdapter`. Caller nhận đúng trait object hẹp qua registry.

**I-02 [P1] 338 chữ ký nhận `AppState` dù đã có ba slice — `state/mod.rs:69,102,128`**

507 tham chiếu, 115 vị trí `State<AppState>` trong 45 file. Nóng nhất: `provider_adapters/mod.rs` 12 tham số, `qoder/mod.rs` 12, `admin/webhooks.rs` 10. Handler chỉ cần `db` vẫn nhận telemetry, journal, catalog. Đổi sang slice bằng Axum `FromRef`: admin dùng `AdminRuntime`, gateway admission dùng `GatewayGates`, chỉ composition root giữ `AppState`.

**I-03 [P1] Chín method của trait nhận `&AppState` — `mod.rs`: prepare_images, repair_rejected_credential, finish_upstream_request, discover/test_oauth, start/poll device, resolve_oauth_request_auth, fetch_oauth_usage, save_oauth_account**

Adapter không test độc lập được. Định nghĩa `AdapterServices { db, config, providers }` và thay mọi tham số `&AppState` trong trait.

**I-04 [P2] `AppState` phơi khoảng 23 trường, không accessor thu hẹp — `state/mod.rs:228+`**

`pub config`, `pub db`, `pub telemetry`, `pub admin_key` cùng ba slice `pub(crate)`. Không `Deref` tới slice nào. Trường chỉ một module dùng chuyển vào module đó; mục tiêu cuối không còn `pub` field ngoài ba slice.

**I-05 [P2] `Database::read/write` là bề mặt sống còn duy nhất — `infra/storage/environment.rs:203,232`**

Mọi miền dùng closure `ReadTxn`/`WriteTxn` thô; 986 lần `Table::`. Thêm trait theo miền trong `infra/db` như `ComboStore` đã làm; `Database::read/write` thu về `pub(crate)` trong `infra/`.

**I-06 [P2] `ReadTxn`/`WriteTxn` cho mọi caller quyền chạm 44 bảng — `read_txn.rs:57,82`, `write_txn.rs`, `records.rs:100`**

`get::⟨T⟩(Table, key)` và `scan_prefix` tổng quát vô hiệu hoá bảo vệ kiểu của transaction view. `Table` thu về phạm vi `infra/` kèm trait miền theo I-05.

**I-07 [P2] `Record` là túi chuỗi — `records.rs:263,280,292,302,324`; 355 lần `.text("…")`**

Sai một chữ tên trường chỉ lộ ở runtime. Hằng số trường tập trung theo miền; accessor có kiểu theo miền như mẫu `stored_key_strategy` ở `validation.rs:52` nhân ra toàn bộ.

**I-08 [P2] `Value` và túi mở xuyên canonical model — `protocol/model.rs:145,150,231,243,255`; usage trả cặp thô ở `extract.rs:425,501`**

`extra`, `parameters`, `metadata` đều `Value` mở; usage/cost trả `(Option, Option)`. Đóng băng ranh giới: newtype `ExtraFields` với API hẹp, struct `StreamUsage`/`FinishReason` có kiểu. Giữ `Value` chỉ ở rìa parse/encode để passthrough provider lạ.

**I-09 [P2] `UpstreamSettings` 15+ trường truyền nguyên vẹn cho nơi cần 2–3 trường — `config/operational.rs:4`**

Dấu hiệu:`continuity/records.rs:34` phải tự chiết `ReplayLimits` để khỏi chép cả struct vào queue. Tách `Timeouts`, `RetrySettings`, `ContinuitySettings`, `ClientCacheSettings`; mỗi caller nhận đúng phần.

**I-10 [P2] Wrapper 7 tham số tồn tại song song options struct tốt — `egress/client.rs:45,65`; 42 điểm gọi `egress::provider_client(`**

Người viết mới copy cách 7 tham số và dễ truyền nhầm `allow_local`/timeout. Xoá wrapper cũ; mọi caller dùng `ProviderClientOptions` kèm factory mặc định `for_provider` gom user-agent lặp ở các probe.

**I-11 [P2] Ba hàm gateway 8–9 tham số dù đã có context — `execution/send.rs:51 send_request` (8), `execution/respond.rs:7 stream_response` (9), `:149 decode_response` (8), `execution/orchestrator.rs:167 respond` (8)**

Mở rộng `AttemptContext` chứa mọi thứ send/respond/decode cần; ba hàm thành method trên context, tối đa một tham số phụ.

**I-12 [P2] Chữ ký probe lặp ở sáu file, kiểu adapter còn lệch nhau — `cline/probe.rs:6` `&ClineAdapter`, `kilocode/probe.rs:14`, `codex/probe.rs:3` `&dyn`**

Thêm một input phải sửa sáu chữ ký. Một `ProbeRequest` struct duy nhất theo O-11.

**I-13 [P2] `send_local_upstream_request` 9 tham số — `registry.rs:725`**

Xem O-03: một `LocalSendRequest` struct hoặc method trên trait.

**I-14 [P2] `import_credential_probed_models` 10 tham số — `admin/providers/models_import.rs:183`**

Đóng gói `ModelImportTarget`; giảm nguy cơ truyền nhầm adapter/base_url/auth_header.

**I-15 [P2] Ba wrapper gần giống nhau ở flow — `gateway/flow.rs:277,304,324`; `gateway/execution.rs:83,100`**

`handle_request_inner_…` 7 tham số với tên theo cơ chế override. Một hàm theo ý định nhận context I-09; xoá wrapper.

**I-16 [P3] `pub use runtime::*` mở toàn bộ namespace — `provider_adapters/mod.rs:602` cộng `pub use ids::*` ở :90**

Liệt kê tường minh tên re-export như `dispatch` ở :529 đã làm tốt; phần còn lại để `pub(crate)`.

**I-17 [P3] `use super::*` 191 lần trong 176 file production**

Không đọc được phụ thuộc thật nếu không mở module cha; đổi tên ở cha phá hàng loạt file con. Import tường minh theo từng file, ưu tiên `gateway/` và `provider_adapters/auth/`.

**I-18 [P2] Trait hẹp mẫu mực chỉ tồn tại ở hai miền — `combos/references.rs:41,48`, `proxies/references.rs:23,27`, `storage/read_txn.rs:13,33`**

`ComboStore`/`ProxyStore` mỗi cái một method; trong khi provider, route, api-key, settings không có store trait tương ứng. Nhân mẫu này: `ProviderStore`, `RouteStore`, `ApiKeyStore` cài đặt trên cả read/write txn.

**I-19 [P2] Frontend: object `api` phẳng qua barrel — `web/src/lib/api/index.ts`, 137 lần gọi `api.` trong 32 file**

Component không khai báo được mình dùng endpoint nào; test phải mock toàn bộ object. Feature import module theo miền tường minh (`providerApi`, `comboApi`…), xoá `api` phẳng sau khi chuyển xong.

**I-20 [P2] Frontend: `lib/api/core.ts` 529 dòng ôm token, GET cache, refresh lock, SSE, error — `core.ts:186,250,331,339,346,459`**

Token nằm trong biến module `adminAccessToken`; cache và lock cùng file. Tách `transport.ts`, `session.ts`, `cache.ts`, `errors.ts`; giữ barrel mỏng tương thích.

**I-21 [P2] Frontend: prop interface béo ở bốn component — mục L-15 cộng `SettingsField.svelte:8-18` (11), `DashboardShell.svelte:33-44` (11), `LoginPage.svelte` (11)**

Gom cụm liên quan thành object có kiểu: `range{min,max,unit}`, `help{hint,text}`, `actions` điều hướng. Giảm prop identity boolean.

**I-22 [P2] Frontend: callback shell bị khoan xuyên mọi page — `onConnectionChange`, `onProviderCountChange`, `onNavigate` ở Providers/Combos/Requests/Chat**

Mỗi page nhận đủ bộ dù chỉ dùng một. Một `shell` object hoặc context theo feature, page chỉ khai báo phần mình dùng.

**I-23 [P2] Frontend: fetch và storage nằm trong component lá thay vì store**

21 file feature có `onMount`; `ProviderOAuthCallbackFlow.svelte` tự quản `window` (17 tham chiếu); `DashboardChatPage.svelte` tự ghi `localStorage` ở :87,93,118,164,251,389,525. Fetch về route/feature store (`.svelte.ts` theo S-23/S-24); component lá chỉ nhận props và phát event.

**I-24 [P2] Frontend: loader registry dùng `Partial<Record>` rồi ép bằng `!` — `feature-registry.ts`**

`featureComponentLoader` trả `featureLoaders[page]!`: thiếu một trang là crash runtime, không phải lỗi biên dịch. Bảng đủ mọi route có kiểu hoặc trả lỗi tường minh kèm fallback.

## D — Dependency Inversion

**D-01 [P1] Handler phụ thuộc `AppState` cụ thể — 115 vị trí `State<AppState>` trong 45 file**

`admin/combos/mod.rs` 12, `gateway/routes.rs` 8, `admin/proxies/mod.rs` 7. Không unit-test handler nếu không dựng cả hệ thống. Thu hẹp theo slice bằng `FromRef` như I-02; giữ ghi chú đây là đánh đổi có chủ đích một phần cho LMDB một tiến trình.

**D-02 [P1] `Database` cụ thể trong 57 tham số tầng nghiệp vụ — `continuity/records.rs` 10 tham số `&Database`**

Logic không thay bằng bản giả lập trong bộ nhớ được. Trait kho theo miền ở `infra/db` như I-18.

**D-03 [P1] Gateway import ngược lên admin — 55 tham chiếu `crate::admin::`**

`gateway/execution/provider.rs:74,143,202,219,244` gọi helper của `admin::providers`; `request_preparation.rs:412,468,622` đọc helper của admin combos. Phụ thuộc hai chiều (admin→gateway qua router, gateway→admin qua helper). Chuyển helper dùng chung xuống `infra/db` trung lập; gateway không import `admin` nữa.

**D-04 [P1] Adapter import ngược xuống persistence của admin — 40 tham chiếu `crate::admin::providers::` trong `provider_adapters/`**

`auth/kilocode/store.rs:54-100`, `auth/muse/store.rs:62-108`, `auth/kiro/store.rs:62-108`, `auth/qoder/store.rs:58-104` cùng gọi `provider_api_key_record`, `store_provider_api_key`, `ensure_provider_not_deleting`. Chuyển ba hàm này xuống `infra/db` (hoặc `provider_adapters/keys` sở hữu); adapter không chạm `admin`.

**D-05 [P1] Cache toàn cục không chủ sở hữu: `MODEL_SNAPSHOTS` `gateway/routes.rs:18`, `PROVIDER_CLIENTS` `egress/client.rs:57`, `COMBO_MODELS`+epoch `admin/combos/mod.rs:12,19`**

`LazyLock`/`static` nằm ngoài đồ thị; khởi tạo không tường minh, test không thay được, restore khó dọn. Đưa vào slice tương ứng của `AppState` với constructor và reset tường minh.

**D-06 [P2] Cache tĩnh còn lại:** :text: `API_KEY_LAST_USED_UPDATES`/`PROVIDER_KEY_LAST_USED_UPDATES` `gateway/mod.rs:87,97`; token cache `vertex/mod.rs:113`; `ACP_SESSION_PERMITS` `devin_cli/acp.rs:109`; `REQUEST_LOG_DICTIONARY` `infra/storage/dictionary.rs:40`; `DICT_*` thread-local `codec.rs:27-29`

Nhiều limiter và cache không khởi tạo lại được giữa các test. Chuyển vào `GatewayGates`/`ProviderRuntime`/`Database` kèm vòng đời rõ; giữ lại thread-local codec nếu có lý do hiệu năng ghi kèm bằng chứng.

**D-07 [P2] Thời gian hệ thống gọi trực tiếp 92 vị trí trong 30+ file, năm bản `unix_seconds` tự viết — `support/time.rs:12`, `infra/db/clock.rs:9`, `key_portal.rs:203`, `telemetry/mod.rs:326,330`, `admin/provider_auth/mod.rs` 14 vị trí**

Logic hết hạn và cooldown khó test bằng đồng hồ giả; bản saturating và fallible khác nhau. Một trait `Clock` tiêm vào `AppState` (mặc định `SystemTime`) như I-03.

**D-08 [P2] `env::var` trực tiếp trong mã nghiệp vụ ngoài `config/` — `auth/antigravity/mod.rs:336,379,387,399,407`, `auth/muse/device.rs:308`, `devin_cli/acp.rs:333,375`, `antigravity/cli_import.rs:41`**

Gom mọi đọc env vào `config/` theo tiền lệ tốt `config/mod.rs:65-97`; adapter nhận qua struct cấu hình, test ghi đè không cần biến môi trường thật.

**D-09 [P2] Dựng HTTP client trực tiếp bỏ qua egress và một client giả mạo — `vertex/mod.rs:362`, `admin/proxies/check.rs:297`, placeholder `registry.rs:716-717`**

Vertex tự dựng client cho token exchange (lỗi còn format kèm URL `:362` vùng); proxies/check tự dựng client proxy; placeholder `Client::new()` chỉ để giữ hình dạng attempt. Đưa qua egress (O-17); bỏ placeholder bằng cách tách `AttemptContext` khỏi `reqwest::Client` bắt buộc.

**D-10 [P1] Gateway gọi thẳng webhook của admin — `gateway/execution.rs:29`, `gateway/execution/outcome.rs:111,135`**

Phát cảnh báo gắn với tầng quản trị; đổi kênh cảnh báo sửa gateway. Trait `AlertSink` ở tầng `state`/`infra`; gateway phát sự kiện có kiểu, admin cài bằng webhook.

**D-11 [P2] Egress factory toàn cục không seam giả lập — 42 điểm gọi tĩnh**

Xem I-10: factory vào `AdapterServices` dạng trait một method (`provider_client_with_proxy` đã là hình mẫu). Test adapter dùng mock upstream thật như hiện tại vẫn giữ được.

**D-12 [P2] Helper OAuth client chép theo adapter — `antigravity/transport.rs:100`, `cline/oauth.rs:313`, `kiro/refresh.rs:40`**

Ba bản `oauth_client` độc lập kèm lệch tham số timeout/đối tác như O-11. Một helper egress dùng chung cho OAuth token/device/refresh.

**D-13 [P2] `Telemetry` concrete nhúng thẳng `AppState` — `state/mod.rs` trường `pub telemetry`; `infra/telemetry/mod.rs:159` nhận `Database` theo giá trị**

Handler chỉ cần ghi sự kiện vẫn phụ thuộc hàng đợi, writer và flush. Trait `TelemetrySink` một method `record`; bản thật là `Telemetry` hiện tại.

**D-14 [P2] `Config` concrete bị đọc trực tiếp khắp nơi và chép trường của operational — `config/mod.rs:90-108`**

`Config` sao chép connect/request/stream/circuit từ `OperationalSettings`; caller đọc `state.config.*` ở mọi nơi. Nguồn cấu hình đổi là chạm toàn bộ. Accessor theo miền đã resolve ở `state` như I-15; bỏ các trường chép trong `Config`, chỉ giữ phần khởi động (bind/path/key).

**D-15 [P2] Composition root rải rác — `app/bootstrap.rs:64` `async_main` 119 dòng, `admin/router.rs`, `admin/mod.rs:81`, `app/router.rs`**

Đồ thị phụ thuộc không thấy trong một chỗ. Một `build_app_state` duy nhất ở `app/bootstrap.rs`; router chỉ nhận kết quả.

**D-16 [P2] Hai đường khởi động DB lệch nhau — `infra/db/mod.rs` `connect` nạp dictionary trong khi `connect_for_test` bỏ qua**

Comment trong code tự thừa nhận test bỏ qua để tránh dictionary toàn cục của tiến trình, nên test không bao phủ đường dictionary thật. Sai lệch môi trường test/production. Một đường khởi động duy nhất, dictionary thành thuộc tính của `Database` theo D-06.

**D-17 [P2] Frontend: feature gọi thẳng object `api` cụ thể thay vì cổng theo miền — xem I-19**

137 lần gọi `api.`; store theo S-23 là cổng đúng (component nhận props, store gọi API), không cần thêm lớp trừu tượng mới.

**D-18 [P2] Frontend: `core.ts` giữ token trong biến module toàn cục — `core.ts:186-200`**

Không thay transport/session bằng bản giả trong test component được. Tách session store kiểu `.svelte.ts` như I-20; token vẫn chỉ ở bộ nhớ JS theo invariant bảo mật.

**D-19 [P2] Frontend: `window`/`localStorage` chạm trực tiếp trong component lá — `App.svelte` 46 `window.`, `DashboardOverviewPage.svelte:40-41`, guide toggle của api-keys, nhiều file `features/chat/chat.*.ts`**

Gom vào `lib/storage.ts` có kiểm tra môi trường và `lib/router.ts` cho location/history. Component lá không tự chạm storage (I-23).

**D-20 [P3] `build.rs` 488 dòng vừa validate preset vừa sinh mã — `valid_id`, `validate_provider_presets`, `rust_string`**

Lỗi validate chỉ lộ khi build, không test đơn vị trực tiếp được. Chuyển logic thuần vào `config/provider_catalog.rs` có test; `build.rs` chỉ gọi và sinh mã.

**D-21 [P2] Fixture test bắt buộc LMDB thật và `AppState` đầy đủ — `support/test_support.rs:34-58` `TestDatabase::open`, `config()`**

Hạ tầng mock upstream dùng chung đã tốt (`support/mock_upstream.rs`), nhưng logic thuần cũng phải trả chi phí dựng DB. Builder state tối thiểu theo D-24 cho phép dựng đúng slice cần thiết.

**D-22 [P3] `tokio::spawn`/`spawn_blocking` rải rác 38 vị trí không qua seam — cao nhất `infra/storage/environment.rs` (6), `app/bootstrap.rs` (5)**

Mỗi nơi tự quyết chính sách spawn (dù storage đã có semaphore `operation_slots`). Ghi chủ sở hữu của từng task nền trong doc module chứa nó; không đặt thêm lớp trừu tượng thừa.

**D-23 [P2] Vòng validate→transaction→publish settings nằm rải rác theo handler — `admin/settings/` và `state/settings.rs`**

Thiết kế output styles đã có CAS đúng mẫu, nhưng operational/limits/resource-limits tự phối hợp lặp. Một `SettingsService` sở hữu vòng CAS-commit-publish cho mọi miền settings, tránh một handler quên bước publish để runtime cũ chạy tiếp trên DB mới.

**D-24 [P2] Ba constructor `AppState` song song — `state/mod.rs:281,286,314`**

Một bản test-only cộng hai bản production chữ ký dài dần (6 tham số). Một `AppStateBuilder` với trường tuỳ chọn; test dùng mặc định như D-21.

**D-25 [P2] Mã preset sinh lúc build gắn với bản sao runtime — `presets.rs` vùng `include!(OUT_DIR)` gặp `RuntimeProviderPreset`**

Phụ thuộc vào đầu ra của `build.rs` ở hai nơi đọc khác nhau (xem O-16). Một nguồn: manifest đã validate ở `config/provider_catalog.rs`, runtime giữ tham chiếu nó.

**D-26 [P2] Cặp timeout rời đi song song với `UpstreamSettings` trong trait — `exchange_oauth_code` ở `mod.rs` nhận (`connect_timeout`, `request_timeout`, `upstream`)**

Mọi tầng OAuth phải truyền cả ba. Xoá tham số rời; mọi chữ ký nhận trọn `Timeouts` theo I-09.

**D-27 [P3] Bất biến đăng ký adapter chỉ ép bằng test và script, không bằng kiểu — `ADAPTERS` độ dài cứng 44 ở `registry.rs:215`**

`PROVIDER_DESCRIPTORS` là slice không ràng buộc độ dài với `ADAPTERS`. Thêm kiểm tra đối chiếu vào `registry_catalog` và `check_source_boundaries.mjs` như O-09; cân nhắc macro sinh cả hai từ một danh sách.

**D-28 [P3] Frontend: registry loader dựa vào quy ước tên rồi ép `!` — `feature-registry.ts`**

Cùng gốc với I-24 nhưng phía phụ thuộc: component page cụ thể được nạp bằng chuỗi route. Bảng có kiểu đủ mọi route hoặc trả `not-found` tường minh thay vì crash.

## Lộ trình triệt để theo thứ tự

1. Contract test 44 adapter (L-12) trước mọi refactor trait.
2. Tách trait năng lực từ `ProviderAdapter` (I-01), giữ facade cũ một đợt.
3. Chuyển đặc thù provider và local transport về trait (O-03, O-04, L-07, L-08).
4. Thu hẹp `AppState` bằng `FromRef` theo nhóm handler (I-02, D-01) và đưa cache tĩnh vào sở hữu state (D-05, D-06).
5. Trait kho theo miền và cắt phụ thuộc ngược (I-05, I-06, D-02, D-03, D-04, D-10).
6. Codec theo protocol thay các `match protocol` (O-01, O-02, O-05, S-11, L-14).
7. Tách god-file theo danh mục S, bắt đầu bằng P1 (S-01, S-02, S-03, S-04, S-08, S-20).
8. Frontend: store cho 5 trang lớn (S-23, S-24), đóng gói object `api` (I-19), chuẩn hoá `$props()` (L-15).

Thứ tự này đảm bảo mẫu kiểm chứng đi trước thay đổi bề mặt, tránh xáo trộn gateway và đồng thời.

## Điểm đã làm tốt

Chỉ `infra/storage/` chạm `heed` (13 vị trí, gồm define `Table` và map lỗi). Gateway không chứa `use heed`.

Ngân sách 800 dòng được kiểm tra tự động; bốn file vượt đều có lý do ghi trong allowlist thay vì lách bằng pass-through.

Tách slice `AdminRuntime`/`GatewayGates`/`ProviderRuntime` là đúng hướng; vấn đề chỉ là handler chưa dùng.

Trait nhỏ `ComboStore`/`ProxyStore`/`FoldPrefixResult` là mẫu ISP đúng mực để nhân rộng theo I-18.

Không `panic!`/`todo!`/`unimplemented!` trong production theo định nghĩa đã nêu; `expect` còn lại đa phần là limiter hằng số tĩnh và test helper.

## Giới hạn của đợt kiểm toán

Không chạy `cargo test`, `cargo clippy`, `npm run check`. Mọi khẳng định hành vi runtime suy ra từ chữ ký và đường xử lý đã đọc, không từ đo tải.

Một số file đang trong working tree sửa dở; số dòng có thể lệch vài đơn vị sau khi cây ổn định. Mã finding bám theo tên hàm và file để truy vết lại được.
