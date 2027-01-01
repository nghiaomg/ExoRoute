# Login hardening: bằng chứng

Tài liệu ghi kết quả cho 18 lỗi đăng nhập. Không chứa mật khẩu, khoá, token hay nội dung `.env`.

Quy tắc: một lỗi ĐẠT khi có test **đỏ trên code trước khi sửa** (đảo đúng đoạn fix rồi chạy test) và **xanh sau khi sửa**. Các dòng "đỏ" dưới đây là kết quả chạy thật, không phải suy đoán.

## Bảng kết quả

| # | Lỗi | Test (file::tên) | Trước khi sửa | Sau khi sửa | Kết quả trên binary release | Commit | Trạng thái |
|---|---|---|---|---|---|---|---|
| 1 | Đổi `base_url`/proxy provider không cần xác nhận lại | `src/admin/providers/tests.rs::provider_origin_change_requires_a_single_use_step_up` | REPRO: `Ok("ok")` không step-up | 403 không proof, 403 sai scope, DB không đổi; 200 với proof; replay 403 | Chưa kiểm (cần phiên admin) | ff1ba6c | ĐẠT |
| 2 | RPM của key không thực thi | `src/gateway/tests/key_rpm.rs::key_rpm_limit_rejects_the_second_request_with_retry_after` | Request 2 trả 200 | 429 kèm `Retry-After` | Chưa kiểm (cần API key) | ff1ba6c | ĐẠT |
| 3 | Restore khôi phục credential và phiên cũ | `src/infra/storage/tests.rs::restore_keeps_current_credentials_and_ends_every_session` | Khôi phục `old-hash` | Giữ `new-hash`; phiên bị kết thúc | Chưa kiểm | ff1ba6c | ĐẠT |
| 4 | Sai mật khẩu giữ khoá chặn đăng nhập đúng | `src/admin/tests.rs::concurrent_wrong_guesses_do_not_block_correct_logins` | `[401, 503, 503, 503, 503, 503]` | 20/20 đăng nhập đúng trả 200 | Chưa kiểm | bdd94c3 | ĐẠT |
| 5 | IPv6 đếm theo từng địa chỉ; bảng đầy thì từ chối mọi IP mới | `src/security/client_ip.rs::ipv6_clients_are_counted_by_their_slash_64`; `src/security/rate_limit/engine.rs::full_map_shares_one_overflow_quota_without_evicting_existing_quota` | Đảo khoá /64: `ipv6_clients_are_counted_by_their_slash_64` FAILED. Đảo overflow: `full_map_shares_one_overflow...` FAILED | Cả hai xanh | Chưa kiểm | bdd94c3 | ĐẠT |
| 6 | Đoán mật khẩu qua đổi mật khẩu không bị giới hạn; mật khẩu dài không giới hạn | `src/admin/tests.rs::password_change_guesses_share_the_admin_login_limit`; `...::password_change_refuses_oversized_current_password_and_accepts_a_valid_change` | 40 lần 401, không 429; mật khẩu 129 ký tự được xử lý | 429 ở lần 6; >128 ký tự bị 400 | Chưa kiểm | bdd94c3 | ĐẠT |
| 7 | Đăng nhập admin nhận cross-site và không phải JSON | `src/admin/tests.rs::cross_site_admin_logins_are_refused_without_spending_the_login_limit` | Đảo `require_login_origin`: FAILED | 403 cross-site, 415 không phải JSON, không tiêu lượt | Script: 415 và 403 PASS | bdd94c3 | ĐẠT |
| 8 | Portal nhận trường JSON không xác định | `src/admin/tests.rs::key_portal_login_refuses_cross_site_posts_and_unknown_fields` | Bỏ `deny_unknown_fields`: FAILED | Từ chối trường lạ và cross-site | Chưa kiểm (test) | bdd94c3 | ĐẠT |
| 9 | Đăng nhập bị từ chối không được log/đếm đúng; log lộ secret | `src/admin/tests.rs::refused_admin_logins_are_counted_and_logged_without_secrets` | Đảo điều kiện log: FAILED | Một dòng log mỗi 5 giây; metric tăng; không có mật khẩu đoán trong log | Script: 1 dòng log cho đợt; mật khẩu đoán không có trong log PASS | bdd94c3 | ĐẠT |
| 10 | Dashboard không có CSP, chống framing, sniffing | `src/static_assets.rs::dashboard_pages_send_csp_framing_and_sniffing_headers`; `...::the_inline_script_hash_matches_the_embedded_bootstrap_script` | Đảo header CSP: FAILED | Có CSP với hash script nội tuyến, `X-Frame-Options: DENY`, `nosniff` | Script: header CSP PASS. Chromium: dashboard mount không có vi phạm CSP hay lỗi trang (PASS). Đối chứng âm: trang có CSP chặn script nội tuyến bị báo FAIL | ff1ba6c, 41fe013 | ĐẠT |
| 11 | Origin HTTPS qua HTTP nhận cookie không `Secure`; proxy đúng chưa được nhận | `src/admin/tests.rs::https_origin_over_plain_http_gets_no_cookie_and_correct_proxy_gets_secure` | Bỏ qua gate scheme: FAILED | Cấu hình sai → 403 kèm hướng dẫn, không cookie; proxy tin cậy + https → `Secure` | Chưa kiểm (không có proxy TLS thật) | bdd94c3 | ĐẠT (chưa kiểm proxy TLS thật) |
| 12 | OAuth Cline không có `state`: callback lạ tạo credential ngay | `src/admin/provider_auth/confirmation.rs::a_callback_without_state_stores_nothing_until_confirmed`; `...::a_held_account_is_stored_once_when_the_operator_accepts_it`; `...::a_held_account_is_discarded_when_the_operator_rejects_it`; `...::confirmation_for_another_provider_changes_nothing`; `...::a_callback_with_state_is_stored_as_before`; `...::the_status_names_the_held_account_for_the_operator` | Đảo (lưu luôn account không state): `a_callback_without_state...` FAILED, `left: 1, right: 0` | Account không state được giữ trong bộ nhớ, trạng thái `awaiting_confirmation`; chỉ lưu sau `POST .../auth/{flow}/confirm` với `accept=true`, đúng một lần; từ chối hoặc đóng hộp thoại là không lưu; sai provider bị 404; callback có `state` không đổi | Chưa kiểm (cần mạng tới Cline để đổi mã thật) | commit này | ĐẠT (logic và UI test; luồng OAuth thật chưa kiểm) |
| 13 | Lỗi đọc thu hồi bị bỏ qua; logout báo thành công khi ghi lỗi | `src/admin/key_portal/tests.rs::unreadable_revocation_state_refuses_the_session`; `...::a_logout_that_cannot_persist_the_revocation_does_not_report_success` | Đảo nhánh lỗi đọc: `unreadable_revocation_state...` FAILED. Đảo trả 503: `a_logout_that_cannot...` FAILED | Phiên bị từ chối khi không đọc được; logout trả 503, giữ cookie | Chưa kiểm | 41fe013 | ĐẠT |
| 14 | Bảng thu hồi không được dọn | `src/admin/key_portal/tests.rs::logout_revokes_the_session_durably_and_sweep_removes_only_expired_rows` | Bỏ điều kiện xoá: FAILED | 300 hàng hết hạn xoá qua 2 lô ≤256; 5 hàng còn hạn giữ | Chưa kiểm | 41fe013 | ĐẠT |
| 15 | Cookie portal ký bằng master key thô | `src/admin/key_portal/tests.rs::cookies_signed_with_the_raw_master_key_are_no_longer_accepted` | Trả về master key trực tiếp: FAILED | Cookie ký bằng khoá HKDF được nhận; cookie ký bằng master key bị từ chối | Chưa kiểm | 41fe013 | ĐẠT |
| 16 | Key gateway sai định dạng vào DB; gateway không kiểm tra IP trước DB | `src/gateway/tests/auth_failure_budget.rs::exhausted_failure_budget_refuses_a_valid_key_before_lookup`; `src/gateway/auth.rs::token_format_tests::...`; `src/security/rate_limit/engine.rs::peek_reports_the_next_decision_without_consuming_quota` | Test IP: 200 với key hợp lệ từ IP đã hết ngân sách lỗi (đỏ). Đảo định dạng: FAILED | IP hết ngân sách nhận 429 trước khi tra DB; `peek` không tiêu quota; định dạng sai bị từ chối | Chưa kiểm | commit này | ĐẠT |
| 17 | Ngân sách không giữ chỗ cho request song song (tất cả đều qua kiểm tra rồi cùng vượt trần) | `src/gateway/tests/budget_reservation.rs::capped_key_admits_one_request_until_the_previous_one_ends`; `...::uncapped_key_is_not_limited_by_reservations` | Đảo (chưa có giữ chỗ): request song song thứ hai nhận 200 thay vì 429 | Key có trần chỉ cho một request tại một thời điểm; request khác nhận 429 kèm `Retry-After`; giải phóng khi response kết thúc hoặc client ngắt (guard RAII trong stream); key không trần không đổi | Chưa kiểm | commit này | ĐẠT (đánh đổi: key có trần xử lý tuần tự) |
| 18 | Không kiểm tra `Host` (DNS rebinding) | `src/security/host_allowlist.rs::loopback_and_configured_hosts_pass_and_everything_else_is_refused`; `src/app/tests.rs::host_allowlist_refuses_unknown_hosts_and_names_the_setting` | Đảo `check_host`: 2 test FAILED | Host lạ 421 kèm tên biến; loopback và host khai báo 200 | Script: host lạ 421, loopback 200 PASS | 41fe013 + commit này | ĐẠT (tài liệu `.env.example`, README đã cập nhật) |

## Lệnh đã chạy

| Lệnh | Exit | Kết quả |
|---|---|---|
| `cargo fmt --all -- --check` | 0 | Sạch |
| `cargo clippy --workspace --all-targets --all-features -- -D warnings` | 0 | Sạch |
| `cargo test --workspace --all-features` | 0 | 1066 passed, 0 failed, 2 ignored |
| `node scripts/check_source_boundaries.mjs` | 0 | Sạch |
| `cargo build --release` | 0 | Sạch |
| `scripts/security/login_hardening_http.sh` (binary release, HOME tạm, cổng riêng) | 0 | 10 passed, 0 failed |
| `node scripts/security/csp_console_check.js http://127.0.0.1:18687` (Chromium, binary release) | 0 | Dashboard mount, không vi phạm CSP |
| Đối chứng âm của `csp_console_check.js` (trang có CSP chặn script nội tuyến) | 1 | FAIL như mong đợi |
| Đảo từng fix (13 case) qua `red.py` | 101 (đỏ) | Mỗi fix có test FAILED khi bị đảo; cây làm việc được khôi phục từ git |

Web không đổi trong đợt này nên các gate web ở phase trước vẫn là kết quả gần nhất (lint, check, build, node test 271, vitest 384).

Lưu ý: một lệnh dọn thư mục tạm bị kiểm tra an toàn chặn; thư mục tạm `/tmp/tmp.0MEAIDVQtd` (HOME giả cho kiểm tra Chromium) được để lại và không chứa secret thật. Cần xoá thủ công.

## Tổng kết

- ĐẠT: 1–18 (12 và 17 nằm trong commit này).
- Mục 12 và 17 đã làm trong đợt này (xem bảng). Đánh đổi của 17: key có trần ngân sách xử lý tuần tự, vì chi phí chỉ biết sau khi upstream trả lời và chưa có ước lượng trước request đủ chặt.
- Hạn chế còn lại: chưa kiểm proxy TLS thật, chưa kiểm macOS/Windows, chưa đo trên DB lớn.
