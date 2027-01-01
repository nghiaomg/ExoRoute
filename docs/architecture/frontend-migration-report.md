# Báo cáo tuân thủ SOLID — ExoRoute

> **Lịch sử.** Báo cáo này viết khi ExoRoute còn dùng LMDB (`heed`). Hiện dữ liệu nằm trong SQLite; xem [`sqlite-storage-design.md`](sqlite-storage-design.md). Các nhận xét về LMDB ở dưới mô tả engine cũ, giữ để tham khảo.

## Kết luận nhanh

Kiến trúc đạt mức **khá tốt** về SOLID. Điểm mạnh nhất là SRP và OCP ở tầng provider. Điểm yếu lớn nhất là trait adapter quá béo và phụ thuộc khắp nơi vào `AppState` cụ thể. Không nguyên tắc nào vi phạm nghiêm trọng, nhưng ISP và DIP chỉ ở mức trung bình.

| Nguyên tắc | Điểm /10 | Đánh giá một dòng |
| --- | ---: | --- |
| S — Single Responsibility | 7,5 | Tách module theo domain tốt, còn vài file ôm nhiều việc |
| O — Open/Closed | 8,0 | Thêm provider không sửa logic gateway, thêm protocol thì có sửa |
| L — Liskov Substitution | 7,0 | Adapter thay thế qua `dyn`, mặc định an toàn, thiếu contract test đồng đều |
| I — Interface Segregation | 6,5 | Storage/combo/proxy rất gọn, `ProviderAdapter` 38 method là ngoại lệ lớn |
| D — Dependency Inversion | 6,0 | Cách ly LMDB tốt, nhưng handler phụ thuộc `AppState`/`Database` cụ thể |
| **Trung bình SOLID** | **7,0** | **Khá — nợ tập trung ở ISP/DIP, không phải ở cấu trúc module** |

Ba điểm cần xử lý trước khi mở rộng thêm:

- Tách `src/admin/request_logs.rs` thành module query, live-events và delete riêng.
- Chia `ProviderAdapter` thành các trait năng lực nhỏ, giữ trait hiện tại làm facade tương thích.
- Thu hẹp tham số handler từ `&AppState` xuống slice `AdminRuntime`/`GatewayGates`/`ProviderRuntime` nơi khả thi.

## Phạm vi và phương pháp

Báo cáo đánh giá snapshot ở commit `979a56f`, gồm thay đổi chưa commit trong working tree. Phạm vi quét là `src/**/*.rs`, `web/src/**/*.svelte` và module TypeScript chia sẻ. Không code production nào bị sửa trong đợt này.

Phương pháp gồm bốn cách kiểm chứng độc lập. Thứ nhất, đo số dòng và đếm trait, impl, hàm theo file. Thứ hai, đọc trực tiếp các trait và điểm wiring chính. Thứ ba, chạy `node scripts/check_source_boundaries.mjs` để đối chiếu ngân sách 800 dòng. Thứ tư, quét tín hiệu vi phạm như `unwrap()`, `panic!()`, `static` dùng chung và tham chiếu `AppState`.

| Chỉ số | Giá trị |
| --- | --- |
| File Rust trong `src/` | 460 |
| File Rust production (loại `tests.rs` và `tests/`) | 345 |
| Dòng Rust production (định nghĩa của script ranh giới) | 79.434 |
| Dòng Rust gồm test inline | 122.851 |
| Component Svelte trong `web/src/` | 91 |
| Adapter đăng ký trong `ADAPTERS` | 44 |
| Impl `ProviderAdapter` trực tiếp ngoài test | 33 (+3 impl trong test) |
| Interface `ProviderAdapter` | 38 method |
| Tham chiếu `AppState` toàn bộ `src/` | 528 |
| Kiểm tra `check_source_boundaries.mjs` | Đạt, 4 file được allowlist |
| `unwrap()`/`panic!()` trong production | 0 theo phương pháp quét ở mục phát hiện |

Định nghĩa dòng production dùng cùng quy tắc với `scripts/check_source_boundaries.mjs`: cắt tại `mod tests` đầu tiên trong file. File test riêng và thư mục `tests/` bị loại hoàn toàn. Các file dịch ngoài `web/src/lib/locales/` không tính vào điểm SOLID của Rust.

## Chữ S — Single Responsibility

**Kết luận: mạnh, là điểm tốt nhất cùng OCP.** Codebase tách trách nhiệm theo domain rất rõ ngay từ cấu trúc thư mục. Mỗi thư mục con sở hữu một vòng đời và một tập phép biến đổi riêng.

Bằng chứng mạnh nhất nằm ở tầng lưu trữ. Chỉ `src/infra/storage/` được mở và thao tác LMDB trực tiếp. Quét toàn bộ `src/` không tìm thấy `use heed` nào ngoài thư mục này. Tầng `src/infra/db/` chỉ chứa phép biến đổi domain có kiểu trên các transaction đó.

Tầng gateway cũng tách theo giai đoạn xử lý. `src/gateway/execution/` chia dispatch, classify, credential rotation, orchestrator và respond thành file riêng. `src/gateway/streaming/` và `src/gateway/continuity/` tách riêng luồng SSE và khả năng nối lại stream.

Tầng protocol tách theo chiều biến đổi. `src/protocol/parse.rs`, `request_decoding.rs`, `request_encode.rs`, `response_encode.rs` và `response_decoding.rs` mỗi file làm một chiều. `src/protocol/google/` giữ định dạng riêng của Google khỏi ba API công khai.

Ở tầng admin, mỗi resource có thư mục hoặc module riêng. `combos/` tách `references.rs`, `storage.rs` và `validation.rs`. `database/` tách backup format, export, import, preflight, restore, validate và temp dir.

Ba ngoại lệ cần ghi nhận. Ngoại lệ rõ nhất về file vật lý là `src/admin/request_logs.rs` với 1.273 dòng tổng, trong đó 743 dòng production và phần còn lại là test inline. File này đồng thời làm truy vấn danh sách, tra cứu tên API key và proxy, phát sự kiện live qua SSE, và xóa log.

Ngoại lệ thứ hai là `src/provider_adapters/cloud_api/mod.rs` với 760 dòng chứa 12 struct adapter. OpenAI, Anthropic, Gemini và chín provider cloud khác dùng chung một file. Mỗi adapter nhỏ, nhưng sửa một provider vẫn chạm file của mười một provider còn lại.

Ngoại lệ thứ ba là `src/state/mod.rs` với 771 dòng, giữ định nghĩa facade lẫn ba slice runtime. Các slice đã tách logic riêng ra `auth.rs`, `runtime_gates.rs` và module con khác, nên đây là ngoại lệ nhẹ hơn hai ngoại lệ trên.

Ở frontend có hai page được allowlist có chủ đích trong `scripts/check_source_boundaries.mjs:16`. `DashboardCombosPage.svelte` có 1.199 dòng và `DashboardProvidersPage.svelte` có 834 dòng. Lý do đã ghi rõ: cả hai chia sẻ một máy trạng thái cấp page. Đây là quyết định có ghi chép, không phải vô tình phình to.

**Đánh giá: 7,5/10.** SRP được thực thi bằng c���u trúc thư mục và ngân sách 800 dòng tự động. Điểm trừ đến từ `request_logs.rs` và `cloud_api/mod.rs` ôm nhiều provider hoặc nhiều việc trong một file.

## Chữ O — Open/Closed

**Kết luận: mạnh đối với provider, yếu hơn đối với protocol.** Thêm một provider mới gần như không sửa logic gateway. Thêm một protocol mới buộc sửa nhiều điểm `match`.

Cơ chế mở rộng provider xoay quanh `ProviderAdapter` tại `src/provider_adapters/mod.rs:147`. Gateway chỉ làm việc với `&'static dyn ProviderAdapter`. Registry tra cứu adapter bằng `adapter_id()` tại `src/provider_adapters/registry.rs:262` mà không `match` theo tên provider.

Bảng `ADAPTERS` tại `src/provider_adapters/registry.rs:215` hiện có 44 phần tử. Thêm provider chỉ cần thêm một phần tử vào mảng tĩnh này. Mỗi adapter tự khai `static *_ADAPTER` trong module riêng của mình.

Bảng `PROVIDER_DESCRIPTORS` tại `src/provider_adapters/registry.rs:296` là nguồn khai báo duy nhất. Comment tại đó ghi rõ thêm provider chỉ thêm id trong `ids.rs` và một descriptor. Toàn bộ cờ năng lực nằm tường minh trong descriptor.

Script `scripts/check_source_boundaries.mjs` suy ra phạm vi adapter từ hệ thống file thay vì danh sách viết tay. Thêm thư mục adapter mà thiếu `mod.rs` sẽ bị CI từ chối. Nhờ vậy danh sách đăng ký không thể âm thầm lệch khỏi code thật.

Trục ngược lại là protocol cho thấy mặt đóng của hệ thống. `Protocol` tại `src/protocol/model.rs:7` có đúng ba biến thể và `UpstreamProtocol` tại dòng 40 có đúng bốn. Mọi điểm `match` đều exhaustive, nên compiler sẽ chỉ ra mọi nơi cần sửa.

Đó là tính đóng có kiểm soát, không phải đóng vô tình. Các điểm `match` theo protocol nằm rải tại `protocol/`, `gateway/streaming/` và `admin/workspace/`. Thêm protocol thứ tư cho client sẽ chạm ít nhất file decode, encode, streaming và metadata.

Ở frontend, `web/src/lib/feature-registry.ts` đăng ký từng page bằng dynamic import tường minh. Thêm page mới cần một dòng trong bảng này. Đây là điểm đóng nhỏ, đổi lại bundler giữ nguyên code-splitting từng trang.

**Đánh giá: 8,0/10.** OCP đạt tốt ở trục mở rộng chính là provider. Trục protocol đóng là lựa chọn hợp lý vì số protocol công khai cố định theo hợp đồng API.

## Chữ L — Liskov Substitution

**Kết luận: đạt, với cơ chế mặc định an toàn là nền tảng.** Mọi adapter thay thế lẫn nhau tại điểm gọi qua trait object. Không adapter nào phá vỡ hợp đồng theo cách client quan sát được trong các đường đã quét.

Phần lớn trong 38 method của `ProviderAdapter` có triển khai mặc định. Adapter chỉ override đúng phần khác biệt của upstream nhà mình. Quét cho thấy 21 file override `endpoint`, 20 file override `validate_config`, nhưng chỉ 3 file override `repair_rejected_credential`.

Hai mặc định quan trọng nhất đều tường minh. `read_event_stream` mặc định trả lỗi tường minh thay vì dữ kiện rỗng. `discover_api_key_models` mặc định trả `Unsupported`, một biến thể dữ liệu mà caller bắt buộc xử lý tường minh.

Caller xử lý `Unsupported` nhất quán tại nhiều nơi. `src/app/provider_model_sync.rs:304`, `src/admin/providers/models_import.rs:297` và các adapter con đều `match` biến thể này. Không phát hiện đường nào âm thầm biến `Unsupported` thành danh sách model rỗng mà không ghi nhận.

Các mặc định còn lại giữ hành vi chuẩn của gateway. `normalize_response` mặc định trả nguyên giá trị. `retry_upstream_response_as_key_rejection` mặc định `true` và `should_mark_key_invalid` mặc định chỉ đúng với 401. Adapter opt-in khi có bằng chứng credential hỏng thật.

Tính vô trạng thái của adapter hiện thực củng cố khả năng thay thế. Hầu hết adapter là struct không chứa dữ liệu, đăng ký dưới dạng `static`. Hoán đổi adapter không kéo theo trạng thái ẩn hay thứ tự khởi tạo.

Điểm trừ nằm ở độ bao phủ kiểm chứng. Codebase có 47 vị trí khai báo `mod tests` và dùng chung hạ tầng `src/support/mock_upstream.rs`. Tuy nhiên chưa thấy bộ contract test chạy cùng kịch bản qua cả 44 adapter. Tính Liskov hiện dựa vào mặc định của trait nhiều hơn kiểm chứng đồng đều.

Một hợp đồng cần lưu ý là `prepare_body`. Adapter phải tự cài đặt bước biến đổi body tối thiểu thay vì dùng mặc định không làm gì. Đây là hợp đồng hợp lệ, nhưng làm giảm tính thay thế tự do của adapter đơn giản nhất.

**Đánh giá: 7,0/10.** Thay thế được bảo toàn nhờ mặc định tường minh và caller xử lý đủ biến thể. Nên bổ sung contract test dùng chung để biến tính chất này thành kiểm chứng tự động.

## Chữ I — Interface Segregation

**Kết luận: hai gương mặt trái ngược.** Các trait nội bộ nhỏ rất mẫu mực, nhưng `ProviderAdapter` là interface béo điển hình. Điểm số phản ánh cả hai phía này.

Phía tốt thể hiện rõ nhất trong `src/admin/combos/references.rs`. `ComboStore` chỉ có một method `combo_node`. `ComboReferences` tách riêng vì comment ghi rõ graph phục vụ validation không duy trì reverse index. Đây là tách interface đúng lý do nghiệp vụ.

Phía tốt tiếp tục ở `src/admin/proxies/references.rs`. `ProxyStore` và `ProxyReferences` tách riêng từng nhu cầu. `ProxyNodeReader` chỉ gồm hai phép đọc thô để dùng chung giữa read và write transaction.

Phía tốt cũng có ở `src/infra/storage/read_txn.rs`. `FoldPrefixResult` và `ForEachPrefixResult` là adapter kết quả tối thiểu cho từng kiểu lặp. Không caller nào bị buộc nhận interface kết quả rộng hơn nhu cầu.

Phía xấu là `ProviderAdapter` với 38 method thuộc ít nhất sáu nhóm trách nhiệm. Các nhóm gồm endpoint, xác thực request, sửa credential, giải mã event stream, khám phá model, và luồng OAuth/device authorization. Adapter chỉ cần endpoint và auth vẫn phải biết toàn bộ mặt này.

Việc giảm nhẹ đến từ hai cơ chế phụ trợ. `AdapterCapabilities` khai cờ năng lực như bảng cấu hình. `ProviderDescriptor` tách năng lực cấp provider khỏi hành vi cấp adapter. Nhờ vậy caller kiểm tra cờ thay vì thử gọi method không liên quan.

Tuy nhiên cờ năng lực là dữ liệu, không phải biên dịch kiểm tra. Thêm method mới vào trait sẽ buộc mọi adapter hiện hữu tự quyết định hành vi. Mặc định làm giảm chi phí, nhưng interface vẫn chứa method phần lớn adapter không dùng đến.

Mặt thứ hai của ISP là `AppState` tại `src/state/mod.rs:228`. Facade gom `AdminRuntime` tại dòng 69, `GatewayGates` tại dòng 102 và `ProviderRuntime` tại dòng 128. Ba slice này chính là segregation ở mức dữ liệu, đúng chủ đích đã ghi trong module doc.

Vấn đề là handler vẫn nhận `&AppState` nguyên khối. Toàn bộ `src/` có 528 tham chiếu `AppState` và khoảng 343 tham số kiểu này. Slice tồn tại nhưng chữ ký hàm không ép caller chỉ phụ thuộc phần slice mình cần.

**Đánh giá: 6,5/10.** Các trait nội bộ mới viết đạt ISP mẫu mực. `ProviderAdapter` và `&AppState` là hai ngoại lệ lớn kéo điểm xuống.

## Chữ D — Dependency Inversion

**Kết luận: đạt một phần, mạnh ở ranh giới lưu trữ và yếu ở ranh giới trạng thái.** Hệ thống phụ thuộc vào trait ở nơi cần thay đổi nhiều nhất. Ngược lại, điểm wiring trung tâm vẫn là kiểu cụ thể.

Điểm mạnh nhất là ranh giới LMDB. Mọi thao tác `heed` nằm trong `src/infra/storage/` và không rò rỉ ra ngoài. Tầng domain làm việc qua `ReadTxn` và `WriteTxn`. Trait như `ComboNodeReader` cho phép một thuật toán duyệt graph chạy trên cả hai loại transaction.

Điểm mạnh thứ hai là adapter. Gateway phụ thuộc vào `&dyn ProviderAdapter` chứ không vào struct adapter cụ thể. Thay upstream chỉ đổi phần tử trong bảng tĩnh `ADAPTERS`. Đây là inversion đúng chỗ có tần suất thay đổi cao nhất.

Điểm mạnh thứ ba nằm ở composition root. `src/app/bootstrap.rs` là nơi lắp `Config`, `Database` và các runtime lại với nhau. Luồng khởi tạo đọc cài đặt đã lưu, hợp nhất với môi trường và dựng `AppState` tại một chỗ.

Điểm yếu lớn nhất là `AppState` được tiêm vào mọi handler qua `State<AppState>` của Axum. `src/admin/router.rs` lắp toàn bộ route trên kiểu này. Handler không thể nhận bản giả lập nhẹ khi test mà không dựng cả hệ thống.

Điểm yếu thứ hai là `Database` cụ thể xuất hiện tại `src/state/mod.rs:260`. `src/admin/request_logs.rs:342` nhận `&Database` trực tiếp. Tầng `src/infra/db/` gồm hàm cụ thể nhận `&Database` thay vì trait kho dữ liệu.

Đặc điểm này đổi lấy độ đơn giản có chủ đích. LMDB do đúng một tiến trình sở hữu theo `AGENTS.md`. Trừu tượng hóa kho dữ liệu thành trait sẽ thêm lớp gián tiếp mà chưa có nhu cầu thay engine thứ hai.

Điểm yếu thứ ba là trạng thái tĩnh ngoài `AppState`. `MODEL_SNAPSHOTS` tại `src/gateway/routes.rs` và `PROVIDER_CLIENTS` tại `src/security/egress/client.rs` nằm ngoài đồ thị phụ thuộc. Chúng không thể thay bằng bản giả lập trong test và không có vòng đời khởi tạo tường minh.

Ở frontend, `web/src/lib/api/core.ts` giữ token truy cập trong biến module và cung cấp hàm gọi dùng chung. Feature gọi trực tiếp các module API cụ thể này. Không có lớp cổng trừu tượng để thay HTTP bằng dữ liệu mẫu trong test component.

**Đánh giá: 6,0/10.** DIP đạt ở hai ranh giới có biến thiên cao là provider và transaction. DIP chưa đạt ở ranh giới handler–state, nơi testability trả giá nhiều nhất.

## Áp dụng SOLID cho Frontend Svelte

**Kết luận: cấu trúc feature tốt, hai page lớn là điểm nghẽn duy nhất.** Frontend tuân thủ nguyên tắc ở mức tương đương backend. Ngoại lệ tập trung vào đúng hai file đã được allowlist.

SRP thể hiện qua thư mục `web/src/features/` theo từng trang. Mỗi feature tự giữ component, kiểu dữ liệu và logic riêng. `web/src/lib/` giữ API client, kiểu dùng chung, i18n và registry.

OCP thể hiện qua `feature-registry.ts`. Thêm trang mới là thêm một dynamic import tường minh trong bảng. App shell không `match` theo tên trang trong logic trình diễn.

ISP thể hiện không đồng đều. `ProviderKeyList.svelte` dùng 15 prop theo kiểu cũ `export let`. Đây là dấu hiệu duy nhất vượt ngưỡng review trong lần quét prop theo cách cũ. Các component còn lại chưa phát hiện vi phạm rõ rệt về số prop.

DIP ở frontend đi qua `web/src/lib/api/`. Component gọi hàm API có kiểu thay vì tự gọi `fetch`. Tuy nhiên cổng này là module cụ thể, nên test component vẫn cần mock ở tầng HTTP.

Liskov áp dụng cho frontend qua component UI dùng chung trong `web/src/components/ui/`. `ConfirmDialog.svelte` và `Textarea.svelte` là phần tử dùng chung mới. Chưa phát hiện component con nào phá vỡ hợp đồng hiển thị của component cha, vì Svelte không dùng kế thừa component.

**Đánh giá frontend: 7,0/10 nếu chấm riêng.** Hai page allowlist là nợ có ghi chép. Tách chúng nên gắn với thay đổi tính năng thật thay vì tách cơ học theo số dòng.

## Các phát hiện theo mức độ

| Mức | Phát hiện | Bằng chứng chính |
| --- | --- | --- |
| P1 | `request_logs.rs` ôm bốn trách nhiệm trong 743 dòng production | Truy vấn, lookup, live SSE, delete chung một file |
| P1 | `ProviderAdapter` 38 method thuộc sáu nhóm khác nhau | `src/provider_adapters/mod.rs:147` |
| P2 | Handler nhận `&AppState` thay vì slice hẹp | 528 tham chiếu, tập trung ở `admin/` và `gateway/` |
| P2 | 12 adapter cloud dùng chung một file 760 dòng | `src/provider_adapters/cloud_api/mod.rs` |
| P2 | Trạng thái tĩnh nằm ngoài đồ thị phụ thuộc | `MODEL_SNAPSHOTS`, `PROVIDER_CLIENTS` |
| P3 | `ProviderKeyList.svelte` có 15 prop legacy | Quét `export let` trong `web/src/` |
| P3 | Chưa có contract test chạy chung cho 44 adapter | Hạ tầng mock dùng chung đã có tại `src/support/mock_upstream.rs` |

Mức P1 ở đây nghĩa là nên xử lý trước lần mở rộng lớn tiếp theo. Không phát hiện nào chặn build hay tạo rủi ro vận hành tức thời. Bốn file vượt ngân sách đều đã được allowlist tường minh, kể cả `request_logs.rs` ở mức production 743 dòng.

Điểm đáng ghi nhận về kỷ luật production: quét phần nằm trước khối `#[cfg(test)]` đầu tiên của mỗi file không tìm thấy `unwrap()` hay `panic!()` trong code nghiệp vụ. Hai `expect()` tĩnh còn lại tại `src/gateway/mod.rs:95` và dòng 105 cho hằng số limiter hợp lệ theo cấu hình tĩnh. Các `expect()` khác thuộc `src/support/mock_upstream.rs` và `test_support.rs`, vốn là hạ tầng test.

## Lộ trình cải thiện đề xuất

**Hành động 1 — Tách `request_logs.rs` theo ba module.** Giữ truy vấn và tra cứu trong module query. Tách phát sự kiện live và snapshot SSE sang module riêng. Tách `delete_request_logs` cùng chính sách retention sang module thứ ba.

**Hành động 2 — Chia `ProviderAdapter` thành trait năng lực.** Tách nhóm khám phá và kiểm tra model, nhóm OAuth, và nhóm event stream thành các trait riêng. Giữ trait hiện tại làm facade kết hợp để không xáo trộn gateway trong một lần.

**Hành động 3 — Thu hẹp tham số handler.** Đổi chữ ký handler admin chỉ dùng session sang nhận `&AdminRuntime`. Đổi handler gateway chỉ dùng gate sang nhận `&GatewayGates`. Giữ `AppState` đầy đủ chỉ tại router và composition root.

**Hành động 4 — Tách `cloud_api` theo nhóm provider.** Bắt đầu với adapter dùng chung helper OpenAI-compatible. Giữ cấu trúc hiện tại cho adapter đã có file riêng như Azure và Vertex.

**Hành động 5 — Thêm contract test dùng chung cho adapter.** Chạy cùng kịch bản `Unsupported`, lỗi stream và key bị từ chối qua mọi adapter trong bảng `ADAPTERS`. Test này biến tính Liskov từ quy ước thành kiểm chứng.

**Hành động 6 — Đưa cache tĩnh vào `AppState`.** Chuyển `MODEL_SNAPSHOTS` và bộ đệm client egress thành trường có chủ sở hữu. Lợi ích chính là khởi tạo và thay thế nhất quán trong test.

**Hành động 7 — Ghi checklist thêm protocol.** Thêm protocol client mới cần chạm các điểm `match` đã liệt kê ở mục Open/Closed. Compiler đã liệt kê các điểm này, checklist giúp ước lượng công việc trước khi bắt đầu.

**Hành động 8 — Rà soát props của `ProviderKeyList.svelte`.** Gom prop khóa và chính sách thành một object có kiểu duy nhất. Chỉ thực hiện khi file này đang có thay đổi tính năng liên quan.

Các hành động 1 đến 3 là đủ để nâng điểm trung bình lên khoảng 8,0. Hành động 5 là rẻ nhất trong nhóm giá trị cao vì hạ tầng `mock_upstream.rs` đã sẵn sàng. Không hành động nào đòi thay đổi định dạng lưu trữ hay hợp đồng API công khai.

## Phụ lục — Số liệu kiểm chứng

| Hạng mục | Kết quả |
| --- | --- |
| Lệnh đã chạy | `node scripts/check_source_boundaries.mjs` |
| Kết quả lệnh | Đạt, mã thoát 0 |
| File được allowlist | `src/admin/combos/mod.rs` 928 dòng |
| File được allowlist | `web/src/features/combos/DashboardCombosPage.svelte` 1.200 dòng |
| File được allowlist | `web/src/features/providers/DashboardProvidersPage.svelte` 835 dòng |
| File được allowlist | `web/src/styles/dashboard/base.css` 1.418 dòng |
| File ngoài ngân sách production | 127 file test và locale được miễn |
| File Rust production lớn nhất | `src/provider_adapters/registry.rs` 779 dòng |
| File Rust kèm test lớn nhất | `src/admin/request_logs.rs` 1.273 dòng (743 production) |
| Trait tự định nghĩa lớn trong `src/` | `ProviderAdapter` tại `src/provider_adapters/mod.rs:147` |

Chưa chạy `cargo test`, `cargo clippy` hay `npm run check` trong đợt đánh giá này. Báo cáo là đánh giá tĩnh dựa trên mã nguồn và kiểm tra ranh giới. Mọi khẳng định về hành vi runtime đều suy ra từ chữ ký và đường xử lý đã đọc, không từ đo tải.

Giới hạn này không làm thay đổi kết luận chính. Các điểm SOLID dựa trên cấu trúc khai báo có thể kiểm chứng trực tiếp trong mã. Khuyến nghị ưu tiên cũng chỉ đòi thay đổi cấu trúc, không đòi thêm bằng chứng hiệu năng.
