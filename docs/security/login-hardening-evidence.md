# Login hardening: bằng chứng

Tài liệu này ghi kết quả cho 18 lỗi đăng nhập. Không chứa mật khẩu, khoá, token hay nội dung `.env`.

Quy tắc: một lỗi chỉ được ĐẠT khi có test **đỏ trên code trước khi sửa** và **xanh sau khi sửa**. Mục nào thiếu minh chứng đỏ được ghi KHÔNG ĐẠT với lý do cụ thể.

Ghi chú về commit: `develop` chứa các thay đổi chưa commit ở thời điểm viết. Các file dùng chung giữa nhiều phase (`src/admin/auth.rs`, `src/gateway/auth.rs`, `src/app/router.rs`, `src/admin/tests.rs`, `src/admin/key_portal/*`) được gộp vào commit của phase có thay đổi đầu tiên, nên commit theo phase không tách riêng từng mục.

## Bảng kết quả

| # | Lỗi | Test (file::tên) | Trước khi sửa | Sau khi sửa | Kết quả trên binary release | Commit | Trạng thái |
|---|---|---|---|---|---|---|---|
| 1 | Đổi `base_url`/proxy của provider không cần xác nhận lại mật khẩu | `src/admin/providers/tests.rs::provider_origin_change_requires_a_single_use_step_up` | REPRO: `Ok("ok")`, đổi origin không step-up | 403 không proof, 403 sai scope, DB không đổi; 200 với proof; replay bị 403 | Chưa kiểm (cần phiên admin, chỉ có test) | phase 1 | ĐẠT (test + UI test) |
| 2 | RPM của API key không được thực thi | `src/gateway/tests/key_rpm.rs::key_rpm_limit_rejects_the_second_request_with_retry_after` | Request thứ 2 trả 200 | 429 kèm `Retry-After` | Chưa kiểm (cần API key thật) | phase 1 | ĐẠT |
| 3 | Restore khôi phục thông tin đăng nhập và phiên cũ | `src/infra/storage/tests.rs::restore_keeps_current_credentials_and_ends_every_session` | Khôi phục `old-hash` | Giữ `new-hash`; mọi phiên bị kết thúc | Chưa kiểm (chỉ có `db restore` CLI trên DB tạm) | phase 1 | ĐẠT |
| 4 | Sai mật khẩu giữ khoá làm chặn đăng nhập đúng | `src/admin/tests.rs::concurrent_wrong_guesses_do_not_block_correct_logins` | `[401, 503, 503, 503, 503, 503]` | 20/20 đăng nhập đúng trả 200 | Chưa kiểm | phase 2 | ĐẠT |
| 5 | IPv6 đếm theo từng địa chỉ; bộ nhớ đầy thì từ chối mọi IP mới | `src/security/client_ip.rs::ipv6_clients_are_counted_by_their_slash_64`; `src/security/rate_limit/engine.rs::full_map_shares_one_overflow_quota_without_evicting_existing_quota` | Không có test đỏ trên code cũ. Probe trước đó: 30 địa chỉ IPv6 trong cùng /64 không bị giới hạn | Đếm theo /64; khi đầy dùng một bucket chung | Chưa kiểm | phase 2 | KHÔNG ĐẠT: thiếu minh chứng đỏ |
| 6 | Đoán mật khẩu qua đổi mật khẩu không bị giới hạn; mật khẩu dài không giới hạn | `src/admin/tests.rs::password_change_guesses_share_the_admin_login_limit`; `...::password_change_refuses_oversized_current_password_and_accepts_a_valid_change` | 40 lần 401, không 429; mật khẩu 129 ký tự được xử lý | 429 ở lần thứ 6; mật khẩu >128 ký tự bị 400 | Chưa kiểm | phase 2 | ĐẠT |
| 7 | Đăng nhập admin chấp nhận yêu cầu cross-site và `text/plain` | `src/admin/tests.rs::cross_site_admin_logins_are_refused_without_spending_the_login_limit` | Probe trước: `text/plain` đăng nhập thành công kèm Set-Cookie; không có test đỏ | 403 khi cross-site, 415 khi không phải JSON; không tiêu lượt giới hạn | Script: `text/plain` 415, cross-site 403 (PASS) | phase 2 | KHÔNG ĐẠT: thiếu minh chứng đỏ trên code cũ (đã có xanh trên binary) |
| 8 | Portal key chấp nhận trường JSON không xác định | `src/admin/key_portal/tests.rs::key_portal_login_refuses_cross_site_posts_and_unknown_fields` | Không có test đỏ | `deny_unknown_fields` và kiểm tra origin | Chưa kiểm | phase 2 | KHÔNG ĐẠT: thiếu minh chứng đỏ |
| 9 | Đăng nhập bị từ chối không được ghi log/đếm; lỗi không nhất quán | `src/admin/tests.rs::refused_admin_logins_are_counted_and_logged_without_secrets` | Probe trước: cross-site được xử lý, không có log | Một dòng log cho mỗi khoảng 5 giây; metric `exoroute_admin_auth_refusals_total`; không có mật khẩu trong log | Script: 1 dòng log cho đợt 6 lần; mật khẩu đoán không có trong log (PASS) | phase 2 | KHÔNG ĐẠT: thiếu test đỏ trên code cũ |
| 10 | Dashboard không có CSP, chống framing và sniffing | `src/static_assets.rs::dashboard_pages_send_csp_framing_and_sniffing_headers`; `...::the_inline_script_hash_matches_the_embedded_bootstrap_script` | Không có header | CSP với hash của script nội tuyến; `X-Frame-Options: DENY`; `nosniff` | Script: có header CSP (PASS). Chưa chạy Chromium để kiểm console | phase 3 | KHÔNG ĐẠT: thiếu đỏ; chưa kiểm console trình duyệt |
| 11 | Origin HTTPS qua HTTP nhận cookie không `Secure`; proxy đúng không được nhận ra | `src/admin/tests.rs::https_origin_over_plain_http_gets_no_cookie_and_correct_proxy_gets_secure` | Probe trước: không có `Secure` với origin https khi không có header proxy | Cấu hình sai → 403 kèm hướng dẫn; proxy tin cậy + https → `Secure` | Chưa kiểm | phase 2 | KHÔNG ĐẠT: thiếu minh chứng đỏ trên code cũ |
| 12 | OAuth Cline không có `state`: callback lạ tạo credential | — | — | — | — | — | BỊ CHẶN: chưa thực hiện. Cần thêm bước xác nhận danh tính trên dashboard (endpoint mới + UI + 12 locale). Chưa làm trong phiên này |
| 13 | Lỗi đọc thu hồi phiên bị bỏ qua; logout báo thành công khi ghi thất bại | `src/admin/key_portal/tests.rs::unreadable_revocation_state_refuses_the_session`; `...::a_logout_that_cannot_persist_the_revocation_does_not_report_success` | Không có test đỏ (code cũ bỏ qua lỗi) | Phiên bị từ chối khi không đọc được; logout trả 503 và giữ cookie | Chưa kiểm | phase 3 | KHÔNG ĐẠT: thiếu minh chứng đỏ |
| 14 | Bảng thu hồi không được dọn | `src/admin/key_portal/tests.rs::logout_revokes_the_session_durably_and_sweep_removes_only_expired_rows` | Không có dọn (hàng hết hạn còn mãi) | 300 hàng hết hạn bị xoá qua 2 lô ≤256; 5 hàng còn hạn giữ lại | Chưa kiểm | phase 3 | KHÔNG ĐẠT: thiếu minh chứng đỏ |
| 15 | Cookie portal ký bằng master key thô | `src/admin/key_portal/tests.rs::cookies_signed_with_the_raw_master_key_are_no_longer_accepted` | Không có test đỏ | Ký bằng khoá HKDF-SHA256 dẫn xuất; cookie ký bằng master key cũ bị từ chối | Chưa kiểm | phase 3 | KHÔNG ĐẠT: thiếu minh chứng đỏ |
| 16 | Key gateway không đúng định dạng vẫn vào DB; kiểm tra IP trước DB chưa làm | `src/gateway/auth.rs::token_format_tests::only_visible_ascii_within_the_length_bound_reaches_the_database` | Không có test đỏ | Token rỗng/quá dài/có ký tự không in được bị từ chối trước DB | Chưa kiểm | phase 3 | KHÔNG ĐẠT: chỉ làm một phần (định dạng). Kiểm tra IP trước DB chưa làm; không siết tiền tố `exo_` vì nhiều fixture và key cũ không có tiền tố |
| 17 | Ngân sách không giữ chỗ khi request song song | — | — | — | — | — | BỊ CHẶN: chưa thực hiện. Cần quyết định chính sách ước lượng chi phí trước request và thiết kế RAII cho stream bị huỷ |
| 18 | Không kiểm tra `Host` (DNS rebinding) | `src/app/tests.rs::host_allowlist_refuses_unknown_hosts_and_names_the_setting`; `src/security/host_allowlist.rs` (unit) | Không có allowlist | 421 cho host lạ, thông báo nêu `EXOROUTE_ALLOWED_HOSTS`, không phản chiếu host | Script: host lạ 421, loopback 200 (PASS) | phase 3 | KHÔNG ĐẠT: thiếu test đỏ; tài liệu `.env.example`/README chưa cập nhật |

## Bảng lệnh kiểm tra

| Lệnh | Exit code | Kết quả |
|---|---|---|
| `cargo fmt --all -- --check` | 0 | Sạch |
| `cargo clippy --workspace --all-targets --all-features -- -D warnings` | 0 | Sạch |
| `cargo test --workspace --all-features` | 0 | 1064 passed, 0 failed, 2 ignored |
| `node scripts/check_source_boundaries.mjs` | 0 | Sạch |
| `cd web && npm run lint` | 0 | Sạch |
| `cd web && npm run check` | 0 | Sạch |
| `cd web && npm run build` | 0 | Sạch |
| `node --import tsx --test tests/*.test.ts` | 0 | 271 passed, 0 failed |
| `npx vitest run` (101 file, 4 nhóm) | 0 (mỗi nhóm) | 384 tests passed, 0 failed |
| `cargo build --release` | 0 | Sạch |
| `scripts/security/login_hardening_http.sh` (binary release, HOME tạm, cổng riêng) | 0 | 10 passed, 0 failed |

Lưu ý về vitest: kết quả tổng được ghép từ 4 lần chạy theo nhóm (20 + 35 + 35 + 11 file). Exit code được ghi là 0 cho mỗi nhóm đã xác nhận bằng số pass.

## Tổng kết

- ĐẠT (có test đỏ và xanh): 1, 2, 3, 4, 6.
- KHÔNG ĐẠT: 5, 7, 8, 9, 10, 11, 13, 14, 15, 16 (một phần), 18. Lý do: chưa có test đỏ trên code trước khi sửa, hoặc chỉ làm một phần (16, 18 chưa có test đỏ và tài liệu).
- BỊ CHẶN: 12, 17 (chưa thực hiện).
- Script HTTP (`scripts/security/login_hardening_http.sh`) kiểm tra trên binary release các mục 6, 7, 9, 10, 18 và luồng đăng nhập hợp lệ.
