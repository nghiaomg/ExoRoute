# Đánh giá SOLID cho frontend ExoRoute

## Kết luận

Frontend chưa đạt SOLID triệt để. Nợ lớn nhất là trang khổng lồ, gọi API và DOM trực tiếp trong component, và hai thế hệ cú pháp Svelte cùng tồn tại.

Thân báo cáo ghi nhận 63 finding cấu trúc. Phụ lục A ở cuối file liệt kê từng dòng vi phạm; tổng hai phần vượt xa mốc 300.

Ba việc nâng điểm nhanh nhất: tách store cho quota theo mẫu requests đã có; cấm gọi API/DOM trong leaf component; xoá DashboardShell.svelte chết.

## Điểm số

| Nguyên tắc | Điểm/10 | Nhận định ngắn |
| --- | ---: | --- |
| S — Single Responsibility | 5,0 | Còn 13 file Svelte trên 400 dòng; App.svelte ôm router, auth, theme, locale |
| O — Open/Closed | 5,5 | Registry mở một nửa; App.svelte vẫn đóng theo trang, provider-logo.ts đóng theo vendor |
| L — Liskov Substitution | 5,0 | api thiếu keyPortalApi/proxyApi; portalContainer bị bỏ qua; loader trả unknown |
| I — Interface Segregation | 4,5 | FormField 18 props; tr bị đẩy xuống 75 file lá |
| D — Dependency Inversion | 4,5 | 123 điểm gọi API trong .svelte; 107 điểm chạm DOM trực tiếp ngoài App.svelte |
| Trung bình | 4,9 | Cần một đợt tách store và cấm phụ thuộc trực tiếp có thứ tự |

## Phạm vi và phương pháp

- Snapshot: HEAD 979a56f cộng working tree đang dirty trên nhánh develop, đọc lúc 2026-12-12.
- Phạm vi: toàn bộ web/src gồm 96 file .svelte, 100 file .ts ngoài locales/, 53 file .css; khoảng 28.032 dòng code.
- Phương pháp: đọc tay các điểm nóng và chạy script quét toàn bộ để đếm điểm gọi API, chạm DOM, export let, câu lệnh legacy, props, và clipboard.
- Mỗi finding ở thân báo cáo có file:dòng, mức P1/P2/P3, tác động, và hướng sửa.
- Phụ lục A đánh số V-001 trở đi cho từng dòng vi phạm; một dòng xuất hiện tối đa một lần.
- Điểm thuộc chủ sở hữu hợp lệ vẫn được liệt kê ở phụ lục, nhưng xếp P3 thay vì lỗi nặng.

### Kiểm chứng đã chạy

| Kiểm tra | Kết quả |
| --- | --- |
| node scripts/check_source_boundaries.mjs | Đạt; 3 file allowlist; 131 file test/locale miễn trừ |
| npm run check trong web/ | Thất bại; 15 lỗi và 10 cảnh báo trong 9 file |
| npm test, npm run build | Chưa chạy trong đợt này |

## Số liệu nền đo được

| Chỉ số | Giá trị |
| --- | ---: |
| File Svelte trên 400 dòng / trên 250 dòng | 13 / 25 |
| Điểm gọi API trong .svelte | 123 điểm trong 37 file |
| Điểm chạm window/document/navigator ngoài App.svelte | 107 điểm trong 30 file |
| Điểm clipboard tự cài đặt | 20 điểm, gồm 2 điểm dùng execCommand |
| Khai báo export let thế hệ cũ | 104 điểm trong 20 file |
| Câu lệnh legacy | 55 điểm |
| File nhận prop tr / locale | 75 / 38 |
| File test frontend | 103 |

## Điểm mạnh đã kiểm tra

- web/src/lib/api/ đã tách theo tài nguyên; transport.ts tập trung timeout, refresh và lỗi HTTP.
- Token admin chỉ nằm trong bộ nhớ; session.ts chủ động xoá token lưu trữ cũ ở session.ts:20.
- storage.ts được dùng rộng rãi thay vì gọi localStorage trực tiếp trong feature.
- Bốn store providers/combos/chat/requests bắt đầu tách state khỏi page.
- Không tìm thấy fetch thô ngoài lib/api/; không tìm thấy import vòng giữa các feature.
- Không có any lan tràn; toàn bộ file đã quét chỉ có 2 điểm console.

## S — Single Responsibility

**FS-01 [P1] DashboardCombosPage.svelte 813 dòng ôm cả vòng đời combo — web/src/features/combos/DashboardCombosPage.svelte:131**
Đếm được 30 let, 18 $state, 9 điểm gọi API, clipboard tại :380 và kéo-thả tại :439. File còn nằm trong allowlist ngân sách 800 dòng. Tách tiếp dialog và target picker khỏi page; page chỉ còn composition như DashboardRequestsPage.svelte:61 đã tách store.

**FS-02 [P1] DashboardQuotaPage.svelte 719 dòng với 36 let — web/src/features/quota/DashboardQuotaPage.svelte:224**
File chứa 70 khai báo hàm/hằng, ánh xạ icon theo chuỗi tại :131, switch trạng thái tại :224, cuộn DOM tại :393. Lỗi hiển thị quota buộc đọc cả một trung tâm trạng thái. Trích quota.store.svelte.ts sở hữu tải dữ liệu và làm mới, giống requests.store.svelte.ts.

**FS-03 [P1] DashboardProvidersPage.svelte 629 dòng tự quản lý URL — web/src/features/providers/DashboardProvidersPage.svelte:290**
Trang tạo 12 điểm gọi API, đọc window.location tại :290 và :302, đẩy history tại :292 và nghe popstate tại :400. Việc này trùng với router.ts:24. Trích bộ đồng bộ query-param vào store hoặc app-router.ts.

**FS-04 [P1] App.svelte 462 dòng ôm bốn vai — web/src/App.svelte:295**
onMount tại :295 xử lý locale, theme, matchMedia, storage event, popstate, và auth bootstrap. Template còn rẽ nhánh theo từng trang để truyền đúng bộ prop. Tách khối docs và nhánh trang khỏi file gốc; phần còn lại hướng tới dưới 250 dòng.

**FS-05 [P2] CodexOAuthPanel.svelte 467 dòng làm nhiều luồng OAuth — web/src/features/providers/CodexOAuthPanel.svelte:46**
Panel chứa 24 let, mở popup tại :192, clipboard tại :98, fallback execCommand tại :105, và nhánh riêng cho Antigravity tại :46. Tên file nói Codex nhưng hành vi phụ thuộc providerAdapterId. Tách luồng popup/clipboard/poll thành hook dùng chung cho cả ba panel OAuth.

**FS-06 [P2] ProviderModelTests.svelte 429 dòng với 12 câu legacy — web/src/features/providers/ProviderModelTests.svelte:40**
Mười hai câu legacy tại :40 đến :57 tính danh sách, bộ chọn, và cắt bớt mô hình. Sửa một phái sinh phải đọc toàn bộ chuỗi phản ứng. Chuyển phái sinh thuần sang $derived trong một module .svelte.ts kiểm thử được.

**FS-07 [P2] DashboardHelpPage.svelte 429 dòng tự tải mọi dữ liệu — web/src/features/help/DashboardHelpPage.svelte:40**
onMount tại :40 gọi bốn API và nuốt lỗi bằng catch rỗng tại :47. Trang còn tự clipboard tại :113 và cuộn trang tại :132. Trích help.store.svelte.ts; lỗi tải phải hiện trạng thái thay vì im lặng.

**FS-08 [P2] ProviderConfigDialog.svelte 421 dòng gồm form và tải proxy — web/src/features/providers/ProviderConfigDialog.svelte:74**
Dialog gọi API tại :74, :184, :204, :212, và tự quyết tải danh sách proxy khi mở tại :97. Đóng/mở dialog và sửa cấu hình provider là hai thay đổi hay xảy ra độc lập. Tách phần tải proxy options ra khỏi dialog.

**FS-09 [P2] ApiKeyDetailPage.svelte 478 dòng giữ toàn trang chi tiết — web/src/features/api-keys/ApiKeyDetailPage.svelte (Props)**
Trang nhận 11 props và năm callback, đồng thời gồm khối thống kê và hành động. Sửa một nút phải chạm file trang. Gom callback thành một đối tượng actions có kiểu và tách khối thống kê.

**FS-10 [P2] DashboardAppShell.svelte 421 dòng ôm cả bẫy focus — web/src/components/layout/DashboardAppShell.svelte:46**
Shell quản lý sidebar, khoá cuộn trang tại :184, bẫy Tab tại :162, và quan sát toast tại :234. Đây là bốn vòng đời khác nhau trong một file. Trích bẫy focus của dialog vào primitive dùng chung thay vì nằm trong shell.

**FS-11 [P2] SelectSearch.svelte 358 dòng gồm định vị panel — web/src/components/ui/SelectSearch.svelte:102**
Component tính vị trí panel tại :146, cuộn mục đang chọn tại :102, và nghe phím toàn cục tại :264. Định vị và tìm kiếm là hai trách nhiệm tách được thành hook. Trích phép tính vị trí vào ui/select-position.ts.

**FS-12 [P2] docsCopy.ts 605 dòng và docsTranslations.ts 422 dòng là một cặp song sinh — web/src/features/docs/docsCopy.ts:1**
Hàm hợp nhất tại docsTranslations.ts:29 trải dài khoảng 365 dòng. Thêm một mục tài liệu phải sửa cả hai file. Sinh bản dịch từ một bảng khai báo mục duy nhất mỗi ngôn ngữ.

**FS-13 [P2] transport.ts trộn bốn việc truyền tải — web/src/lib/api/transport.ts:14**
Cùng file chứa fetchApi tại :14, làm mới token tại :38, dựng adminSseDependencies tại :54, và ánh xạ lỗi HTTP tại :61. Lỗi 401 và lỗi mạng đi qua một điểm khó kiểm thử riêng. Tách ánh xạ lỗi sang errors.ts; giữ transport.ts chỉ lo gửi nhận.

**FS-14 [P3] i18n.ts 183 dòng ôm năm việc — web/src/lib/i18n.ts:33**
File chứa bảng loader tại :33, bảng locale quốc tế tại :79, lưu trữ tại :94, báo thiếu khoá tại :135, và chọn dạng số nhiều tại :144. Thêm locale phải nhớ bốn bảng trong một file. Gộp ba bảng locale thành một khai báo.

**FS-15 [P1] DashboardShell.svelte 358 dòng là shell không đứng trong production — web/src/components/layout/DashboardShell.svelte:128**
Production chỉ dùng DashboardAppShell tại App.svelte:417; hai test UI vẫn import shell cũ tại web/tests/ui/sidebar-collapse.ui.test.ts:3 và web/tests/ui/release-notice.ui.test.ts:11. Shell cũ tự polling tại :128 và mang banner release/failure-rate mà shell mới chưa có. Hợp nhất hai shell: chuyển banner và test sang DashboardAppShell rồi mới xoá file cũ.

## O — Open/Closed

**FO-01 [P1] Thêm trang buộc sửa App.svelte ở bốn điểm — web/src/App.svelte:37**
dashboardShellPages tại :37 trùng với cờ shell trong feature-registry.ts:21. Nhánh template theo trang còn ép bộ prop khác nhau cho từng trang. Đưa shell và bộ prop tối thiểu vào registry; App.svelte chỉ render một nhánh duy nhất.

**FO-02 [P2] Tiêu đề trang bị khai báo hai lần — web/src/App.svelte:48**
pageTitles tại :48 trùng với các tiêu đề trong feature-registry.ts:22 đến :32. Đổi tên một trang mà quên một nơi sẽ lệch tiêu đề tài liệu. Xoá pageTitles; dùng pageTitle() của registry tại feature-registry.ts:40.

**FO-03 [P2] Ba bảng điều hướng phải khớp bằng kỷ luật — web/src/lib/navigation.ts:7**
pagePaths tại :7, docsPages tại :28, và dashboardPages tại :36 song song với registry. Thêm trang dễ sót một bảng và rơi vào nhánh mặc định. Sinh ba bảng này từ một khai báo trang duy nhất.

**FO-04 [P2] Logo provider đóng theo vendor ở hai tầng — web/src/features/providers/provider-logo.ts:28**
Bảng adapterLogos tại :28 và chuỗi includes dự phòng tại :102 đến :122 phải sửa cùng lúc khi thêm vendor. File còn import 26 tài sản từ thư mục assets gốc tại :1 đến :26. Chuyển bảng vendor vào dữ liệu preset do backend cấp.

**FO-05 [P3] Registry panel OAuth khai báo hai lần — web/src/features/providers/auth-panel.registry.ts:12**
Danh sách KNOWN_AUTH_PANELS tại :12 trùng với Record tại :30. Thêm panel phải nhớ sửa cả hai. Bỏ danh sách; suy ra khoá từ chính Record.

**FO-06 [P2] Thêm locale chạm bốn bảng — web/src/lib/i18n.ts:9**
Kiểu Locale tại :9, localeOptions tại :11, loader tại :33, và intlLocales tại :79 tách rời nhau. Một locale thiếu intlLocales âm thầm rơi về en tại :97. Gộp thành một mảng khai báo LocaleDef.

**FO-07 [P2] Nhãn protocol/auth đóng và rơi về chuỗi thô — web/src/lib/labels.ts:4**
Ba hàm tại :4, :27, :39 tra bảng tự viết; giá trị lạ hiển thị nguyên văn tại :36. Auth type mới sẽ lộ mã máy cho người dùng. Dùng union type từ types/ và bắt buộc khai báo nhãn tại biên dịch.

**FO-08 [P1] Ngoại lệ theo adapter_id nằm trong page thay vì capability — web/src/features/providers/ProviderDetailsPage.svelte:41**
isFreebuff tại :41 và isOpencode tại :43 viết cứng trong trang, dù cờ capability đã có tại :40. Mẫu lặp ở ProviderKeysCard.svelte:34, CodexOAuthPanel.svelte:46, và DeviceCodeOAuthPanel.svelte:267. Thêm provider đặc biệt phải sửa nhiều trang; đưa ngoại lệ vào capability do backend cấp.

**FO-09 [P3] Icon quota và trạng thái đóng theo chuỗi — web/src/features/quota/DashboardQuotaPage.svelte:131**
Nhận diện icon dùng includes anthropic tại :131 và includes gemini tại :132; trạng thái dùng switch tại :224. Vendor mới sẽ rơi vào icon mặc định sai nhóm. Nhận diện theo adapter_id từ dữ liệu provider.

**FO-10 [P3] Đổi theme nhanh đóng theo cặp cứng — web/src/lib/app-router.ts:40**
toggledTheme() tại :40 chỉ biết cặp Claude và cặp sáng/tối cổ điển. Thêm họ theme thứ ba phải sửa hàm và themeScheme. Khai báo cặp chuyển đổi trong bảng theme.

**FO-11 [P2] Thứ tự import CSS trong main.ts là điểm đóng — web/src/main.ts:3**
Mười lớp stylesheet nạp tại :3 đến :25 với thứ tự quyết định thắng thua của cascade. Thêm palette mới phải chèn đúng vị trí bằng tay. Gộp các lớp theme thành một entry sinh từ danh sách khai báo.

## L — Liskov Substitution

**FL-01 [P2] Prop portalContainer được nhận nhưng không dùng — web/src/components/ui/SelectOptions.svelte:18**
Chú thích prop thừa nhận giữ lại vì tương thích nguồn. Caller kỳ vọng panel nổi sẽ nhận hành vi nằm luồng thay thế. Xoá prop và sửa caller, hoặc triển khai portal thật.

**FL-02 [P2] Đối tượng api không thay thế được client đầy đủ — web/src/lib/api/index.ts:25**
api tại :25 rải 13 module nhưng thiếu keyPortalApi và proxyApi. Caller buộc import sâu ở 11 điểm trong khi hơn 40 điểm dùng barrel. Hoặc đưa mọi client vào api, hoặc xoá api và chỉ dùng các client theo feature.

**FL-03 [P2] request trả undefined cho HTTP 204 dù kiểu hứa T — web/src/lib/api/transport.ts:94**
Hợp đồng kiểu hứa T nhưng runtime trả undefined tại :94. Hàm gọi có thể đọc thuộc tính của undefined khi backend đổi sang 204. Đổi chữ ký thành Promise có thể chứa undefined cho đường 204.

**FL-04 [P3] collection() biến dữ liệu hỏng thành danh sách rỗng — web/src/lib/api/transport.ts:98**
Payload sai hình dạng tại :98 đến :103 trở thành danh sách rỗng không dấu hiệu lỗi. Trang hiển thị trống thay vì báo backend hỏng. Ném ApiError có mã riêng cho payload sai hình.

**FL-05 [P2] Loader của feature trả unknown — web/src/lib/feature-registry.ts:7**
FeatureLoader tại :7 ép App.svelte rẽ nhánh theo trang để truyền đúng prop. Component thay thế lẫn nhau phải thoả contract mà kiểu không diễn đạt được. Định nghĩa một FeatureProps tối thiểu chung cho mọi trang.

**FL-06 [P2] CodexOAuthPanel phục vụ cả Antigravity và Cline — web/src/features/providers/CodexOAuthPanel.svelte:193**
Luồng popup đổi hành vi riêng cho Antigravity tại :193 và khối giao diện tại :355. Registry tại auth-panel.registry.ts:31 gán cùng panel cho ba adapter khác nhau. Tách panel nền chung và phần đặc thù theo adapter.

**FL-07 [P3] Chữ ký factory của bốn store không nhất quán — web/src/features/requests/requests.store.svelte.ts:23**
Ba store nhận tr trực tiếp, riêng requests nhận hàm trả tr tại :23. Thay thế store này bằng store kia buộc sửa cách truyền. Thống nhất một dạng tham số cho cả bốn factory.

**FL-08 [P2] Hai thế hệ khai báo prop cho hành vi phản ứng khác nhau — web/src/features/providers/ProviderDetailsPage.svelte (export let)**
20 file dùng export let trong khi phần còn lại dùng $props(). npm run check cảnh báo năm file bắt giá trị ban đầu thay vì giá trị sống. Chuyển 20 file còn lại sang $props() khi có thay đổi tính năng kề cận.

**FL-09 [P3] Khoá dịch thiếu trả về chính khoá — web/src/lib/i18n.ts:176**
t() tại :176 đến :178 biến lỗi thiếu bản dịch thành văn bản hiển thị hợp lệ. Người dùng không phân biệt được câu bịa với câu dịch. Ghi nhận lỗi thiếu khoá kèm tên locale ở chế độ phát triển.

**FL-10 [P3] Ba primitive dropdown vai trò chồng lấn — web/src/features/overview/RangeDropdown.svelte:23**
SelectOptions, SelectSearch, và RangeDropdown cùng giải quyết chọn giá trị với hành vi đóng/mở khác nhau. RangeDropdown tự nghe click tại :23. Giữ hai primitive ở ui/; thay RangeDropdown bằng một trong hai.

## I — Interface Segregation

**FI-01 [P2] FormField có 18 props — web/src/components/ui/FormField.svelte:4**
Mười tám trường props gồm cả min/max/step chỉ hợp với ô số. Caller ô chữ vẫn phải biết toàn bộ bề mặt. Tách NumberField khỏi FormField cơ bản.

**FI-02 [P2] SelectOptions có 16 props — web/src/components/ui/SelectOptions.svelte:5**
Bề mặt props chứa cả portalContainer chết và nhiều nhãn tuỳ chọn. Component lá phải nhận đủ bộ nhãn dù chỉ dùng một phần. Gom nhãn thành một đối tượng labels.

**FI-03 [P3] PasswordInput có 14 props — web/src/components/ui/PasswordInput.svelte:5**
Mười bốn props lặp phần lớn bề mặt của FormField cho một biến thể mật khẩu. Sửa một thuộc tính dùng chung phải sửa hai nơi. Cho PasswordInput nhận props gốc và chỉ thêm nút hiển thị.

**FI-04 [P2] SelectSearch có 14 props — web/src/components/ui/SelectSearch.svelte:18**
Props gồm pill, openOnClick, và hai callback quá tải tách biệt cho tìm kiếm. Caller phải nhớ tổ hợp cờ hợp lệ bằng kỷ luật. Thay cờ bằng biến thể mode field/pill.

**FI-05 [P3] Dialog có 12 props và ba cờ nhận dạng — web/src/components/ui/Dialog.svelte:6**
Cờ wide, drawer, và preventClose đổi bản chất của dialog. Tổ hợp cờ lạ tạo hình dạng không chủ đích. Khai báo variant center/drawer và giữ preventClose riêng.

**FI-06 [P2] ProxyEndpointEditor có 12 props rò trạng thái phân trang — web/src/features/proxies/ProxyEndpointEditor.svelte:10**
Props optionsQuery, hasMoreOptions, onOptionsSearch, và onOptionsMore đẩy máy trạng thái của cha xuống từng hàng. Đổi cách tải trang phải sửa mọi hàng. Đưa tìm kiếm và tải thêm vào một picker tự sở hữu.

**FI-07 [P3] DashboardAppShell có 11 props — web/src/components/layout/DashboardAppShell.svelte:13**
Bề mặt 11 trường gồm dữ liệu trang, locale, và bốn callback. Shell lá buộc nhận cả gatewayAddress chỉ để hiển thị. Tách header thông tin khỏi shell điều hướng.

**FI-08 [P2] ApiKeyDetailPage nhận 11 props với năm callback — web/src/features/api-keys/ApiKeyDetailPage.svelte (Props)**
Năm callback onBack/onEdit/onToggle/onNavigate/onRetry làm chữ ký khó thay thế. Gom callback thành một trường actions có kiểu.

**FI-09 [P3] OverviewOpsBar có 10 props — web/src/features/overview/OverviewOpsBar.svelte:9**
Thanh công cụ nhận cả trạng thái tải, thời điểm cập nhật, và ba callback. Một thay đổi đồng hồ làm mới chạm mọi caller. Gom trạng thái hiển thị thành một đối tượng có kiểu.

**FI-10 [P3] StatsCard có 11 props phơi bày cả chế độ skeleton — web/src/components/ui/StatsCard.svelte:10**
Caller trang biết cả skeletonHeight thuộc về trạng thái tải. Tách StatsCardSkeleton khỏi thẻ số liệu.

**FI-11 [P2] Prop tr bị đẩy qua 75 file và locale qua 38 file — web/src/components/layout/PageHeading.svelte:4**
Component lá chỉ cần vài chuỗi vẫn nhận toàn bộ hàm dịch. Đây là prop drilling kinh điển làm chữ ký phình. Dùng context theo feature cho tr/locale hoặc cho module hoàn toàn tự chứa bản dịch.

**FI-12 [P2] Barrel api là giao diện béo 13 module — web/src/lib/api/index.ts:25**
Đối tượng tại :25 phơi bày toàn bộ bề mặt API cho mọi caller. Import một hàm vẫn kéo theo quyền truy cập mọi tài nguyên. Giữ các client theo feature làm điểm vào chính; thu nhỏ api hoặc xoá hẳn.

**FI-13 [P3] ProviderDetailsPage dùng 9 export let — web/src/features/providers/ProviderDetailsPage.svelte (export let)**
Chín props thế hệ cũ gồm bốn callback điều hướng và thay đổi. Gom thành provider và actions như FI-08.

## D — Dependency Inversion

**FD-01 [P1] 123 điểm gọi API nằm trong 37 file .svelte — web/src/features/help/DashboardHelpPage.svelte:41**
Component phụ thuộc trực tiếp singleton api/*Api cụ thể thay vì store hay client được tiêm. Chi tiết từng điểm nằm ở Phụ lục A1. Chuyển điểm gọi ở leaf/panel/dialog vào store của feature tương ứng.

**FD-02 [P2] Picker và panel tự tải dữ liệu thay vì nhận qua prop — web/src/features/combos/ComboModelPicker.svelte:97**
ComboModelPicker gọi API tại :97; ComboTargetModelSelect gọi tại :91; CodexAccountsPanel gọi bốn điểm từ :45. Thay nguồn dữ liệu buộc sửa component hiển thị. Picker nhận options và callback từ page/store sở hữu.

**FD-03 [P2] 107 điểm chạm DOM trực tiếp ngoài App.svelte — web/src/components/ui/SelectSearch.svelte:264**
Leaf component tự nghe document tại :264, tự cuộn tại :102, và tự đọc kích thước cửa sổ tại :146. Kiểm thử phải dựng DOM thật cho việc hiển thị. Trích chạm DOM vào hook sở hữu vòng đời tương ứng; chi tiết ở Phụ lục A2.

**FD-04 [P2] App.svelte bỏ qua lớp router dùng chung — web/src/App.svelte:182**
App.svelte gọi trực tiếp window.history tại :182, :195, :248 trong khi router.ts:24 đã cung cấp navigateTo. Hai đường điều hướng dễ lệch hành vi đồng bộ URL. Mọi điều hướng đi qua lib/router.ts.

**FD-05 [P2] Clipboard bị cài đặt lại 20 lần — web/src/features/providers/CodexOAuthPanel.svelte:98**
ClipboardButton đã tồn tại tại web/src/components/ui/ClipboardButton.svelte:28, nhưng 19 điểm khác tự gọi navigator.clipboard. Hai panel còn lặp fallback execCommand tại DeviceCodeOAuthPanel.svelte:71. Trích copyText() dùng chung có fallback.

**FD-06 [P3] Logo import tài sản ngoài biên web/src — web/src/features/providers/provider-logo.ts:1**
26 import leo lên thư mục assets gốc tại :1 đến :26. Đổi cấu trúc thư mục gốc làm hỏng bundle frontend. Sao chép tài sản vào web/public/ hoặc chuyển vào dữ liệu preset.

**FD-07 [P3] Phiên đăng nhập phụ thuộc toàn cục trình duyệt — web/src/lib/api/session.ts:94**
Khoá chéo tab dùng trực tiếp navigator.locks tại :96 và localStorage tại :103. Module khó kiểm thử ngoài môi trường trình duyệt thật. Trừu tượng lớp khoá qua một interface nhỏ có bản cài mặc định.

**FD-08 [P2] Lỗi tải bị nuốt lặng ở nhiều điểm — web/src/features/help/DashboardHelpPage.svelte:47**
Catch rỗng tại DashboardHelpPage.svelte:47 và :48, khối catch rỗng tại request.filters.persist.ts:63, request.mask.ts:53, request.visibility.ts:67, và failure-rate.ts:54. Người dùng thấy dữ liệu trống thay vì lỗi. Hiện trạng thái lỗi hoặc ghi nhận có giới hạn tại điểm nuốt.

**FD-09 [P2] Biểu đồ dựng HTML chuỗi qua @html — web/src/features/overview/OverviewCharts.svelte:43**
Hàm arcs() tại :17 nội suy nhãn và màu vào chuỗi SVG rồi chèn tại :43, :47, :51. Đổi nguồn nhãn thành dữ liệu người dùng sẽ thành lỗ hổng chèn mã. Vẽ vòng tròn bằng markup Svelte lặp theo slice.

**FD-10 [P1] npm run check đang đỏ tại hai picker combo — web/src/features/combos/ComboModelPicker.svelte:27**
15 lỗi tập trung tại ComboModelPicker.svelte:27 và ComboTargetModelSelect.svelte:29. Kiểm tra kiểu hiện không bảo vệ được hai picker này. Đổi tên biến state thành pickerState, khai báo tường minh, và chạy lại npm run check.

**FD-11 [P3] Luồng popup OAuth bám toàn cục window.open — web/src/features/providers/ProviderOAuthCallbackFlow.svelte:85**
Ba panel tự mở cửa sổ tại CodexOAuthPanel.svelte:192, CommandCodeAuthAssistPanel.svelte:41, và DeviceCodeOAuthPanel.svelte:99. Kiểm thử luồng đăng nhập nhà cung cấp phải mô phỏng cửa sổ thật. Gộp một helper mở popup dùng chung.

**FD-12 [P3] Tải file và cuộn trang nằm trong leaf — web/src/features/settings/DatabaseBackupPanel.svelte:67**
Panel tạo thẻ tải xuống tại :67; quota cuộn thẻ tại DashboardQuotaPage.svelte:393; help cuộn tới mục tại DashboardHelpPage.svelte:132. Trích helper tải xuống và cuộn dùng chung vào lib/.

**FD-13 [P3] Chuỗi hiển thị cứng bỏ qua từ điển — web/src/features/providers/DeviceCodeOAuthPanel.svelte:276**
Placeholder tại :276 viết tiếng Anh trực tiếp; tiêu đề bảng tại DocsReferencePage.svelte:35 cũng vậy. Người dùng locale khác vẫn thấy tiếng Anh. Đưa hai chuỗi này vào locales/en.ts và locales/vi.ts.

**FD-14 [P3] Bỏ qua quy tắc truy cập bằng svelte-ignore — web/src/components/layout/DashboardAppShell.svelte:381**
Hai dòng tại :381 và :382 tắt cảnh báo click không có phím và phần tử không tương tác. Hành vi bàn phím của vỏ trang khó kiểm chứng. Bổ sung xử lý phím thật và gỡ bỏ hai dòng bỏ qua.

## Mười hành động ưu tiên

1. Sửa 15 lỗi npm run check tại hai picker combo (FD-10).
2. Xoá DashboardShell.svelte chết (FS-15).
3. Tách store cho quota theo mẫu requests.store.svelte.ts (FS-02).
4. Gỡ nhánh theo trang khỏi App.svelte; dùng feature-registry.ts làm nguồn duy nhất (FO-01, FO-02).
5. Cấm gọi API trong dialog/picker/leaf; chuyển 123 điểm ở Phụ lục A1 vào store (FD-01, FD-02).
6. Trích copyText() dùng chung; xoá các điểm tự cài clipboard còn lại (FD-05).
7. Bỏ catch rỗng lặng; hiện trạng thái lỗi tối thiểu (FD-08).
8. Thay @html arcs() bằng markup Svelte (FD-09).
9. Đưa ngoại lệ freebuff/opencode vào capability từ backend (FO-08).
10. Gom ba bảng locale và ba bảng điều hướng thành một khai báo mỗi loại (FO-03, FO-06).

## Phụ lục A — Danh mục từng dòng vi phạm

Mỗi dòng dưới đây là một vi phạm độc lập có file và dòng cụ thể. Mã V tăng liên tục qua các mục A1 đến A9; một dòng mã nguồn xuất hiện tối đa một lần.

## Phụ lục A1 — Gọi API trong file .svelte (DIP)

- V-001 [A1] web/src/App.svelte:265 — DIP: gọi API trong .svelte
- V-002 [A1] web/src/App.svelte:289 — DIP: gọi API trong .svelte
- V-003 [A1] web/src/features/api-keys/ApiKeyBreakdown.svelte:58 — DIP: gọi API trong .svelte
- V-004 [A1] web/src/features/api-keys/ApiKeyDetailPage.svelte:118 — DIP: gọi API trong .svelte
- V-005 [A1] web/src/features/api-keys/ApiKeyUsagePanel.svelte:66 — DIP: gọi API trong .svelte
- V-006 [A1] web/src/features/api-keys/DashboardApiKeysPage.svelte:73 — DIP: gọi API trong .svelte
- V-007 [A1] web/src/features/api-keys/DashboardApiKeysPage.svelte:83 — DIP: gọi API trong .svelte
- V-008 [A1] web/src/features/api-keys/DashboardApiKeysPage.svelte:96 — DIP: gọi API trong .svelte
- V-009 [A1] web/src/features/api-keys/DashboardApiKeysPage.svelte:112 — DIP: gọi API trong .svelte
- V-010 [A1] web/src/features/api-keys/DashboardApiKeysPage.svelte:118 — DIP: gọi API trong .svelte
- V-011 [A1] web/src/features/api-keys/DashboardApiKeysPage.svelte:125 — DIP: gọi API trong .svelte
- V-012 [A1] web/src/features/api-keys/DashboardApiKeysPage.svelte:126 — DIP: gọi API trong .svelte
- V-013 [A1] web/src/features/auth/AdminPasswordChangeForm.svelte:28 — DIP: gọi API trong .svelte
- V-014 [A1] web/src/features/auth/LoginPage.svelte:66 — DIP: gọi API trong .svelte
- V-015 [A1] web/src/features/auth/LoginPage.svelte:84 — DIP: gọi API trong .svelte
- V-016 [A1] web/src/features/combos/ComboModelPicker.svelte:97 — DIP: gọi API trong .svelte
- V-017 [A1] web/src/features/combos/ComboTargetModelSelect.svelte:91 — DIP: gọi API trong .svelte
- V-018 [A1] web/src/features/combos/DashboardCombosPage.svelte:131 — DIP: gọi API trong .svelte
- V-019 [A1] web/src/features/combos/DashboardCombosPage.svelte:133 — DIP: gọi API trong .svelte
- V-020 [A1] web/src/features/combos/DashboardCombosPage.svelte:159 — DIP: gọi API trong .svelte
- V-021 [A1] web/src/features/combos/DashboardCombosPage.svelte:306 — DIP: gọi API trong .svelte
- V-022 [A1] web/src/features/combos/DashboardCombosPage.svelte:344 — DIP: gọi API trong .svelte
- V-023 [A1] web/src/features/combos/DashboardCombosPage.svelte:347 — DIP: gọi API trong .svelte
- V-024 [A1] web/src/features/combos/DashboardCombosPage.svelte:370 — DIP: gọi API trong .svelte
- V-025 [A1] web/src/features/combos/DashboardCombosPage.svelte:389 — DIP: gọi API trong .svelte
- V-026 [A1] web/src/features/combos/DashboardCombosPage.svelte:413 — DIP: gọi API trong .svelte
- V-027 [A1] web/src/features/help/DashboardHelpPage.svelte:41 — DIP: gọi API trong .svelte
- V-028 [A1] web/src/features/help/DashboardHelpPage.svelte:47 — DIP: gọi API trong .svelte
- V-029 [A1] web/src/features/help/DashboardHelpPage.svelte:48 — DIP: gọi API trong .svelte
- V-030 [A1] web/src/features/help/DashboardHelpPage.svelte:49 — DIP: gọi API trong .svelte
- V-031 [A1] web/src/features/key-portal/KeyPortalPage.svelte:23 — DIP: gọi API trong .svelte
- V-032 [A1] web/src/features/overview/DashboardOverviewPage.svelte:84 — DIP: gọi API trong .svelte
- V-033 [A1] web/src/features/overview/DashboardOverviewPage.svelte:85 — DIP: gọi API trong .svelte
- V-034 [A1] web/src/features/overview/DashboardOverviewPage.svelte:89 — DIP: gọi API trong .svelte
- V-035 [A1] web/src/features/overview/DashboardOverviewPage.svelte:100 — DIP: gọi API trong .svelte
- V-036 [A1] web/src/features/overview/DashboardOverviewPage.svelte:103 — DIP: gọi API trong .svelte
- V-037 [A1] web/src/features/overview/DashboardOverviewPage.svelte:130 — DIP: gọi API trong .svelte
- V-038 [A1] web/src/features/providers/CodexAccountsPanel.svelte:45 — DIP: gọi API trong .svelte
- V-039 [A1] web/src/features/providers/CodexAccountsPanel.svelte:78 — DIP: gọi API trong .svelte
- V-040 [A1] web/src/features/providers/CodexAccountsPanel.svelte:99 — DIP: gọi API trong .svelte
- V-041 [A1] web/src/features/providers/CodexAccountsPanel.svelte:122 — DIP: gọi API trong .svelte
- V-042 [A1] web/src/features/providers/CodexOAuthPanel.svelte:149 — DIP: gọi API trong .svelte
- V-043 [A1] web/src/features/providers/CodexOAuthPanel.svelte:199 — DIP: gọi API trong .svelte
- V-044 [A1] web/src/features/providers/CodexOAuthPanel.svelte:238 — DIP: gọi API trong .svelte
- V-045 [A1] web/src/features/providers/CodexOAuthPanel.svelte:297 — DIP: gọi API trong .svelte
- V-046 [A1] web/src/features/providers/CommandCodeAuthAssistPanel.svelte:60 — DIP: gọi API trong .svelte
- V-047 [A1] web/src/features/providers/CommandCodeAuthAssistPanel.svelte:94 — DIP: gọi API trong .svelte
- V-048 [A1] web/src/features/providers/CommandCodeAuthAssistPanel.svelte:131 — DIP: gọi API trong .svelte
- V-049 [A1] web/src/features/providers/DashboardProvidersPage.svelte:121 — DIP: gọi API trong .svelte
- V-050 [A1] web/src/features/providers/DashboardProvidersPage.svelte:182 — DIP: gọi API trong .svelte
- V-051 [A1] web/src/features/providers/DashboardProvidersPage.svelte:205 — DIP: gọi API trong .svelte
- V-052 [A1] web/src/features/providers/DashboardProvidersPage.svelte:206 — DIP: gọi API trong .svelte
- V-053 [A1] web/src/features/providers/DashboardProvidersPage.svelte:221 — DIP: gọi API trong .svelte
- V-054 [A1] web/src/features/providers/DashboardProvidersPage.svelte:236 — DIP: gọi API trong .svelte
- V-055 [A1] web/src/features/providers/DashboardProvidersPage.svelte:250 — DIP: gọi API trong .svelte
- V-056 [A1] web/src/features/providers/DashboardProvidersPage.svelte:253 — DIP: gọi API trong .svelte
- V-057 [A1] web/src/features/providers/DashboardProvidersPage.svelte:266 — DIP: gọi API trong .svelte
- V-058 [A1] web/src/features/providers/DashboardProvidersPage.svelte:331 — DIP: gọi API trong .svelte
- V-059 [A1] web/src/features/providers/DashboardProvidersPage.svelte:349 — DIP: gọi API trong .svelte
- V-060 [A1] web/src/features/providers/DashboardProvidersPage.svelte:367 — DIP: gọi API trong .svelte
- V-061 [A1] web/src/features/providers/DeviceCodeOAuthPanel.svelte:109 — DIP: gọi API trong .svelte
- V-062 [A1] web/src/features/providers/DeviceCodeOAuthPanel.svelte:149 — DIP: gọi API trong .svelte
- V-063 [A1] web/src/features/providers/DeviceCodeOAuthPanel.svelte:188 — DIP: gọi API trong .svelte
- V-064 [A1] web/src/features/providers/ProviderConfigDialog.svelte:74 — DIP: gọi API trong .svelte
- V-065 [A1] web/src/features/providers/ProviderConfigDialog.svelte:184 — DIP: gọi API trong .svelte
- V-066 [A1] web/src/features/providers/ProviderConfigDialog.svelte:204 — DIP: gọi API trong .svelte
- V-067 [A1] web/src/features/providers/ProviderConfigDialog.svelte:212 — DIP: gọi API trong .svelte
- V-068 [A1] web/src/features/providers/ProviderCreateDialog.svelte:64 — DIP: gọi API trong .svelte
- V-069 [A1] web/src/features/providers/ProviderDetailHeader.svelte:28 — DIP: gọi API trong .svelte
- V-070 [A1] web/src/features/providers/ProviderDetailHeader.svelte:31 — DIP: gọi API trong .svelte
- V-071 [A1] web/src/features/providers/ProviderDetailsPage.svelte:59 — DIP: gọi API trong .svelte
- V-072 [A1] web/src/features/providers/ProviderDetailsPage.svelte:65 — DIP: gọi API trong .svelte
- V-073 [A1] web/src/features/providers/ProviderKeysCard.svelte:60 — DIP: gọi API trong .svelte
- V-074 [A1] web/src/features/providers/ProviderKeysCard.svelte:91 — DIP: gọi API trong .svelte
- V-075 [A1] web/src/features/providers/ProviderKeysCard.svelte:105 — DIP: gọi API trong .svelte
- V-076 [A1] web/src/features/providers/ProviderKeysCard.svelte:132 — DIP: gọi API trong .svelte
- V-077 [A1] web/src/features/providers/ProviderKeysCard.svelte:156 — DIP: gọi API trong .svelte
- V-078 [A1] web/src/features/providers/ProviderModelCatalog.svelte:63 — DIP: gọi API trong .svelte
- V-079 [A1] web/src/features/providers/ProviderModelCatalog.svelte:73 — DIP: gọi API trong .svelte
- V-080 [A1] web/src/features/providers/ProviderModelCatalog.svelte:115 — DIP: gọi API trong .svelte
- V-081 [A1] web/src/features/providers/ProviderModelCatalog.svelte:124 — DIP: gọi API trong .svelte
- V-082 [A1] web/src/features/providers/ProviderModelCatalog.svelte:174 — DIP: gọi API trong .svelte
- V-083 [A1] web/src/features/providers/ProviderModelCatalog.svelte:194 — DIP: gọi API trong .svelte
- V-084 [A1] web/src/features/providers/ProviderModelRouting.svelte:89 — DIP: gọi API trong .svelte
- V-085 [A1] web/src/features/providers/ProviderModelRouting.svelte:140 — DIP: gọi API trong .svelte
- V-086 [A1] web/src/features/providers/ProviderModelTests.svelte:150 — DIP: gọi API trong .svelte
- V-087 [A1] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:39 — DIP: gọi API trong .svelte
- V-088 [A1] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:59 — DIP: gọi API trong .svelte
- V-089 [A1] web/src/features/providers/ProviderPresetSetupDialog.svelte:55 — DIP: gọi API trong .svelte
- V-090 [A1] web/src/features/proxies/BulkProxyImportDialog.svelte:34 — DIP: gọi API trong .svelte
- V-091 [A1] web/src/features/proxies/DashboardProxiesPage.svelte:58 — DIP: gọi API trong .svelte
- V-092 [A1] web/src/features/proxies/DashboardProxiesPage.svelte:74 — DIP: gọi API trong .svelte
- V-093 [A1] web/src/features/proxies/DashboardProxiesPage.svelte:137 — DIP: gọi API trong .svelte
- V-094 [A1] web/src/features/proxies/DashboardProxiesPage.svelte:138 — DIP: gọi API trong .svelte
- V-095 [A1] web/src/features/proxies/DashboardProxiesPage.svelte:153 — DIP: gọi API trong .svelte
- V-096 [A1] web/src/features/proxies/DashboardProxiesPage.svelte:169 — DIP: gọi API trong .svelte
- V-097 [A1] web/src/features/quota/DashboardQuotaPage.svelte:258 — DIP: gọi API trong .svelte
- V-098 [A1] web/src/features/quota/DashboardQuotaPage.svelte:268 — DIP: gọi API trong .svelte
- V-099 [A1] web/src/features/quota/DashboardQuotaPage.svelte:328 — DIP: gọi API trong .svelte
- V-100 [A1] web/src/features/quota/DashboardQuotaPage.svelte:341 — DIP: gọi API trong .svelte
- V-101 [A1] web/src/features/settings/DashboardSettingsPage.svelte:60 — DIP: gọi API trong .svelte
- V-102 [A1] web/src/features/settings/DashboardSettingsPage.svelte:85 — DIP: gọi API trong .svelte
- V-103 [A1] web/src/features/settings/DashboardSettingsPage.svelte:100 — DIP: gọi API trong .svelte
- V-104 [A1] web/src/features/settings/DatabaseBackupPanel.svelte:65 — DIP: gọi API trong .svelte
- V-105 [A1] web/src/features/settings/DatabaseBackupPanel.svelte:77 — DIP: gọi API trong .svelte
- V-106 [A1] web/src/features/settings/DatabaseStepUpDialog.svelte:35 — DIP: gọi API trong .svelte
- V-107 [A1] web/src/features/settings/GatewayResourceLimitsPanel.svelte:112 — DIP: gọi API trong .svelte
- V-108 [A1] web/src/features/settings/GatewayResourceLimitsPanel.svelte:133 — DIP: gọi API trong .svelte
- V-109 [A1] web/src/features/settings/GatewayResourceLimitsPanel.svelte:148 — DIP: gọi API trong .svelte
- V-110 [A1] web/src/features/settings/OperationalSettingsPanel.svelte:69 — DIP: gọi API trong .svelte
- V-111 [A1] web/src/features/settings/OperationalSettingsPanel.svelte:84 — DIP: gọi API trong .svelte
- V-112 [A1] web/src/features/settings/OperationalSettingsPanel.svelte:120 — DIP: gọi API trong .svelte
- V-113 [A1] web/src/features/settings/OperationalSettingsPanel.svelte:128 — DIP: gọi API trong .svelte
- V-114 [A1] web/src/features/settings/OperationalSettingsPanel.svelte:146 — DIP: gọi API trong .svelte
- V-115 [A1] web/src/features/settings/OperationalSettingsPanel.svelte:165 — DIP: gọi API trong .svelte
- V-116 [A1] web/src/features/settings/OperationalSettingsPanel.svelte:173 — DIP: gọi API trong .svelte
- V-117 [A1] web/src/features/settings/OutputStylesPanel.svelte:101 — DIP: gọi API trong .svelte
- V-118 [A1] web/src/features/settings/OutputStylesPanel.svelte:116 — DIP: gọi API trong .svelte
- V-119 [A1] web/src/features/settings/OutputStylesPanel.svelte:138 — DIP: gọi API trong .svelte
- V-120 [A1] web/src/features/settings/OutputStylesPanel.svelte:146 — DIP: gọi API trong .svelte
- V-121 [A1] web/src/features/settings/OutputStylesPanel.svelte:164 — DIP: gọi API trong .svelte
- V-122 [A1] web/src/features/settings/OutputStylesPanel.svelte:183 — DIP: gọi API trong .svelte
- V-123 [A1] web/src/features/settings/OutputStylesPanel.svelte:191 — DIP: gọi API trong .svelte
## Phụ lục A2 — Chạm DOM/window/navigator tr���c tiếp ngoài App.svelte (DIP)

- V-124 [A2] web/src/components/layout/DashboardAppShell.svelte:86 — DIP: chạm DOM trực tiếp
- V-125 [A2] web/src/components/layout/DashboardAppShell.svelte:104 — DIP: chạm DOM trực tiếp
- V-126 [A2] web/src/components/layout/DashboardAppShell.svelte:130 — DIP: chạm DOM trực tiếp
- V-127 [A2] web/src/components/layout/DashboardAppShell.svelte:144 — DIP: chạm DOM trực tiếp
- V-128 [A2] web/src/components/layout/DashboardAppShell.svelte:162 — DIP: chạm DOM trực tiếp
- V-129 [A2] web/src/components/layout/DashboardAppShell.svelte:163 — DIP: chạm DOM trực tiếp
- V-130 [A2] web/src/components/layout/DashboardAppShell.svelte:165 — DIP: chạm DOM trực tiếp
- V-131 [A2] web/src/components/layout/DashboardAppShell.svelte:166 — DIP: chạm DOM trực tiếp
- V-132 [A2] web/src/components/layout/DashboardAppShell.svelte:170 — DIP: chạm DOM trực tiếp
- V-133 [A2] web/src/components/layout/DashboardAppShell.svelte:171 — DIP: chạm DOM trực tiếp
- V-134 [A2] web/src/components/layout/DashboardAppShell.svelte:175 — DIP: chạm DOM trực tiếp
- V-135 [A2] web/src/components/layout/DashboardAppShell.svelte:176 — DIP: chạm DOM trực tiếp
- V-136 [A2] web/src/components/layout/DashboardAppShell.svelte:184 — DIP: chạm DOM trực tiếp
- V-137 [A2] web/src/components/layout/DashboardAppShell.svelte:185 — DIP: chạm DOM trực tiếp
- V-138 [A2] web/src/components/layout/DashboardAppShell.svelte:192 — DIP: chạm DOM trực tiếp
- V-139 [A2] web/src/components/layout/DashboardAppShell.svelte:235 — DIP: chạm DOM trực tiếp
- V-140 [A2] web/src/components/layout/DashboardAppShell.svelte:236 — DIP: chạm DOM trực tiếp
- V-141 [A2] web/src/components/layout/DashboardShell.svelte:113 — DIP: chạm DOM trực tiếp
- V-142 [A2] web/src/components/layout/DashboardShell.svelte:123 — DIP: chạm DOM trực tiếp
- V-143 [A2] web/src/components/layout/DashboardShell.svelte:128 — DIP: chạm DOM trực tiếp
- V-144 [A2] web/src/components/layout/DashboardShell.svelte:130 — DIP: chạm DOM trực tiếp
- V-145 [A2] web/src/components/layout/DashboardShell.svelte:131 — DIP: chạm DOM trực tiếp
- V-146 [A2] web/src/components/ui/ClipboardButton.svelte:28 — DIP+DRY: clipboard/DOM trong leaf
- V-147 [A2] web/src/components/ui/SelectSearch.svelte:102 — DIP: chạm DOM trực tiếp
- V-148 [A2] web/src/components/ui/SelectSearch.svelte:128 — DIP: chạm DOM trực tiếp
- V-149 [A2] web/src/components/ui/SelectSearch.svelte:146 — DIP: chạm DOM trực tiếp
- V-150 [A2] web/src/components/ui/SelectSearch.svelte:147 — DIP: chạm DOM trực tiếp
- V-151 [A2] web/src/components/ui/SelectSearch.svelte:264 — DIP: chạm DOM trực tiếp
- V-152 [A2] web/src/components/ui/SelectSearch.svelte:265 — DIP: chạm DOM trực tiếp
- V-153 [A2] web/src/components/ui/SelectSearch.svelte:269 — DIP: chạm DOM trực tiếp
- V-154 [A2] web/src/components/ui/SelectSearch.svelte:270 — DIP: chạm DOM trực tiếp
- V-155 [A2] web/src/features/api-keys/ApiKeyDetailPage.svelte:139 — DIP+DRY: clipboard/DOM trong leaf
- V-156 [A2] web/src/features/api-keys/ApiKeyInspector.svelte:26 — DIP+DRY: clipboard/DOM trong leaf
- V-157 [A2] web/src/features/api-keys/ApiKeyScopeFields.svelte:100 — DIP: chạm DOM trực tiếp
- V-158 [A2] web/src/features/api-keys/ApiKeyScopeFields.svelte:101 — DIP: chạm DOM trực tiếp
- V-159 [A2] web/src/features/api-keys/ApiKeyScopeFields.svelte:105 — DIP: chạm DOM trực tiếp
- V-160 [A2] web/src/features/api-keys/ApiKeyScopeFields.svelte:106 — DIP: chạm DOM trực tiếp
- V-161 [A2] web/src/features/api-keys/DashboardApiKeysPage.svelte:102 — DIP+DRY: clipboard/DOM trong leaf
- V-162 [A2] web/src/features/api-keys/DashboardApiKeysPage.svelte:134 — DIP: chạm DOM trực tiếp
- V-163 [A2] web/src/features/combos/DashboardCombosPage.svelte:380 — DIP+DRY: clipboard/DOM trong leaf
- V-164 [A2] web/src/features/docs/DocsCodeBlock.svelte:14 — DIP: chạm DOM trực tiếp
- V-165 [A2] web/src/features/docs/DocsCodeBlock.svelte:19 — DIP: chạm DOM trực tiếp
- V-166 [A2] web/src/features/docs/DocsCodeBlock.svelte:25 — DIP+DRY: clipboard/DOM trong leaf
- V-167 [A2] web/src/features/docs/DocsCodeBlock.svelte:33 — DIP: chạm DOM trực tiếp
- V-168 [A2] web/src/features/docs/DocsLayout.svelte:41 — DIP+DRY: clipboard/DOM trong leaf
- V-169 [A2] web/src/features/help/DashboardHelpPage.svelte:82 — DIP: chạm DOM trực tiếp
- V-170 [A2] web/src/features/help/DashboardHelpPage.svelte:113 — DIP+DRY: clipboard/DOM trong leaf
- V-171 [A2] web/src/features/help/DashboardHelpPage.svelte:122 — DIP+DRY: clipboard/DOM trong leaf
- V-172 [A2] web/src/features/help/DashboardHelpPage.svelte:132 — DIP: chạm DOM trực tiếp
- V-173 [A2] web/src/features/help/DiagnosticPreview.svelte:9 — DIP+DRY: clipboard/DOM trong leaf
- V-174 [A2] web/src/features/overview/DashboardOverviewPage.svelte:137 — DIP+DRY: clipboard/DOM trong leaf
- V-175 [A2] web/src/features/overview/OverviewOpsBar.svelte:28 — DIP+DRY: clipboard/DOM trong leaf
- V-176 [A2] web/src/features/overview/OverviewQuickstart.svelte:15 — DIP+DRY: clipboard/DOM trong leaf
- V-177 [A2] web/src/features/overview/RangeDropdown.svelte:23 — DIP: chạm DOM trực tiếp
- V-178 [A2] web/src/features/overview/RangeDropdown.svelte:24 — DIP: chạm DOM trực tiếp
- V-179 [A2] web/src/features/providers/CodexOAuthPanel.svelte:48 — DIP: chạm DOM trực tiếp
- V-180 [A2] web/src/features/providers/CodexOAuthPanel.svelte:98 — DIP+DRY: clipboard/DOM trong leaf
- V-181 [A2] web/src/features/providers/CodexOAuthPanel.svelte:105 — DIP: chạm DOM trực tiếp
- V-182 [A2] web/src/features/providers/CodexOAuthPanel.svelte:109 — DIP: chạm DOM trực tiếp
- V-183 [A2] web/src/features/providers/CodexOAuthPanel.svelte:111 — DIP+DRY: clipboard/DOM trong leaf
- V-184 [A2] web/src/features/providers/CodexOAuthPanel.svelte:112 — DIP: chạm DOM trực tiếp
- V-185 [A2] web/src/features/providers/CodexOAuthPanel.svelte:192 — DIP: chạm DOM trực tiếp
- V-186 [A2] web/src/features/providers/CommandCodeAuthAssistPanel.svelte:41 — DIP: chạm DOM trực tiếp
- V-187 [A2] web/src/features/providers/DashboardProvidersPage.svelte:290 — DIP: chạm DOM trực tiếp
- V-188 [A2] web/src/features/providers/DashboardProvidersPage.svelte:292 — DIP: chạm DOM trực tiếp
- V-189 [A2] web/src/features/providers/DashboardProvidersPage.svelte:296 — DIP: chạm DOM trực tiếp
- V-190 [A2] web/src/features/providers/DashboardProvidersPage.svelte:302 — DIP: chạm DOM trực tiếp
- V-191 [A2] web/src/features/providers/DashboardProvidersPage.svelte:304 — DIP: chạm DOM trực tiếp
- V-192 [A2] web/src/features/providers/DashboardProvidersPage.svelte:313 — DIP: chạm DOM trực tiếp
- V-193 [A2] web/src/features/providers/DashboardProvidersPage.svelte:400 — DIP: chạm DOM trực tiếp
- V-194 [A2] web/src/features/providers/DashboardProvidersPage.svelte:402 — DIP: chạm DOM trực tiếp
- V-195 [A2] web/src/features/providers/DeviceCodeOAuthPanel.svelte:69 — DIP+DRY: clipboard/DOM trong leaf
- V-196 [A2] web/src/features/providers/DeviceCodeOAuthPanel.svelte:71 — DIP: chạm DOM trực tiếp
- V-197 [A2] web/src/features/providers/DeviceCodeOAuthPanel.svelte:75 — DIP: chạm DOM trực tiếp
- V-198 [A2] web/src/features/providers/DeviceCodeOAuthPanel.svelte:77 — DIP+DRY: clipboard/DOM trong leaf
- V-199 [A2] web/src/features/providers/DeviceCodeOAuthPanel.svelte:78 — DIP: chạm DOM trực tiếp
- V-200 [A2] web/src/features/providers/DeviceCodeOAuthPanel.svelte:99 — DIP: chạm DOM trực tiếp
- V-201 [A2] web/src/features/providers/ProviderDetailHeader.svelte:21 — DIP+DRY: clipboard/DOM trong leaf
- V-202 [A2] web/src/features/providers/ProviderDetailsPage.svelte:53 — DIP: chạm DOM trực tiếp
- V-203 [A2] web/src/features/providers/ProviderModelTests.svelte:227 — DIP+DRY: clipboard/DOM trong leaf
- V-204 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:28 — DIP: chạm DOM trực tiếp
- V-205 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:48 — DIP: chạm DOM trực tiếp
- V-206 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:85 — DIP: chạm DOM trực tiếp
- V-207 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:93 — DIP: chạm DOM trực tiếp
- V-208 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:106 — DIP: chạm DOM trực tiếp
- V-209 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:107 — DIP: chạm DOM trực tiếp
- V-210 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:109 — DIP: chạm DOM trực tiếp
- V-211 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:110 — DIP: chạm DOM trực tiếp
- V-212 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:111 — DIP: chạm DOM trực tiếp
- V-213 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:112 — DIP: chạm DOM trực tiếp
- V-214 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:114 — DIP: chạm DOM trực tiếp
- V-215 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:117 — DIP: chạm DOM trực tiếp
- V-216 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:118 — DIP: chạm DOM trực tiếp
- V-217 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:121 — DIP: chạm DOM trực tiếp
- V-218 [A2] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:123 — DIP: chạm DOM trực tiếp
- V-219 [A2] web/src/features/quota/DashboardQuotaPage.svelte:393 — DIP: chạm DOM trực tiếp
- V-220 [A2] web/src/features/requests/RequestColumnVisibilityMenu.svelte:41 — DIP: chạm DOM trực tiếp
- V-221 [A2] web/src/features/requests/RequestColumnVisibilityMenu.svelte:42 — DIP: chạm DOM trực tiếp
- V-222 [A2] web/src/features/requests/RequestColumnVisibilityMenu.svelte:46 — DIP: chạm DOM trực tiếp
- V-223 [A2] web/src/features/requests/RequestColumnVisibilityMenu.svelte:47 — DIP: chạm DOM trực tiếp
- V-224 [A2] web/src/features/settings/AppearancePanel.svelte:22 — DIP: chạm DOM trực tiếp
- V-225 [A2] web/src/features/settings/AppearancePanel.svelte:46 — DIP: chạm DOM trực tiếp
- V-226 [A2] web/src/features/settings/DashboardSettingsPage.svelte:71 — DIP: chạm DOM trực tiếp
- V-227 [A2] web/src/features/settings/DashboardSettingsPage.svelte:109 — DIP: chạm DOM trực tiếp
- V-228 [A2] web/src/features/settings/DatabaseBackupPanel.svelte:67 — DIP: chạm DOM trực tiếp
- V-229 [A2] web/src/features/settings/DatabaseBackupPanel.svelte:70 — DIP: chạm DOM trực tiếp
- V-230 [A2] web/src/features/settings/DatabaseBackupPanel.svelte:73 — DIP: chạm DOM trực tiếp
## Phụ lục A3 — Khai báo export let thế hệ cũ (LSP)

- V-231 [A3] web/src/components/layout/DashboardShell.svelte:33 — LSP: export let thế hệ cũ
- V-232 [A3] web/src/components/layout/DashboardShell.svelte:34 — LSP: export let thế hệ cũ
- V-233 [A3] web/src/components/layout/DashboardShell.svelte:35 — LSP: export let thế hệ cũ
- V-234 [A3] web/src/components/layout/DashboardShell.svelte:36 — LSP: export let thế hệ cũ
- V-235 [A3] web/src/components/layout/DashboardShell.svelte:37 — LSP: export let thế hệ cũ
- V-236 [A3] web/src/components/layout/DashboardShell.svelte:38 — LSP: export let thế hệ cũ
- V-237 [A3] web/src/components/layout/DashboardShell.svelte:40 — LSP: export let thế hệ cũ
- V-238 [A3] web/src/components/layout/DashboardShell.svelte:41 — LSP: export let thế hệ cũ
- V-239 [A3] web/src/components/layout/DashboardShell.svelte:42 — LSP: export let thế hệ cũ
- V-240 [A3] web/src/components/layout/DashboardShell.svelte:43 — LSP: export let thế hệ cũ
- V-241 [A3] web/src/components/layout/DashboardShell.svelte:44 — LSP: export let thế hệ cũ
- V-242 [A3] web/src/components/layout/GatewayError.svelte:6 — LSP: export let thế hệ cũ
- V-243 [A3] web/src/components/layout/GatewayError.svelte:7 — LSP: export let thế hệ cũ
- V-244 [A3] web/src/components/layout/GatewayError.svelte:8 — LSP: export let thế hệ cũ
- V-245 [A3] web/src/components/layout/LanguageSelect.svelte:5 — LSP: export let thế hệ cũ
- V-246 [A3] web/src/components/layout/LanguageSelect.svelte:6 — LSP: export let thế hệ cũ
- V-247 [A3] web/src/components/layout/LanguageSelect.svelte:7 — LSP: export let thế hệ cũ
- V-248 [A3] web/src/components/layout/PageHeading.svelte:2 — LSP: export let thế hệ cũ
- V-249 [A3] web/src/components/layout/PageHeading.svelte:3 — LSP: export let thế hệ cũ
- V-250 [A3] web/src/components/layout/PageHeading.svelte:4 — LSP: export let thế hệ cũ
- V-251 [A3] web/src/components/layout/PageHeading.svelte:5 — LSP: export let thế hệ cũ
- V-252 [A3] web/src/components/layout/PageHeading.svelte:6 — LSP: export let thế hệ cũ
- V-253 [A3] web/src/features/api-keys/ApiKeyScopeFields.svelte:15 — LSP: export let thế hệ cũ
- V-254 [A3] web/src/features/api-keys/ApiKeyScopeFields.svelte:16 — LSP: export let thế hệ cũ
- V-255 [A3] web/src/features/api-keys/ApiKeyScopeFields.svelte:17 — LSP: export let thế hệ cũ
- V-256 [A3] web/src/features/api-keys/ApiKeyScopeFields.svelte:18 — LSP: export let thế hệ cũ
- V-257 [A3] web/src/features/api-keys/ApiKeyScopeFields.svelte:19 — LSP: export let thế hệ cũ
- V-258 [A3] web/src/features/api-keys/ApiKeyScopeFields.svelte:20 — LSP: export let thế hệ cũ
- V-259 [A3] web/src/features/api-keys/ApiKeyScopeFields.svelte:21 — LSP: export let thế hệ cũ
- V-260 [A3] web/src/features/key-portal/KeyPortalPage.svelte:8 — LSP: export let thế hệ cũ
- V-261 [A3] web/src/features/key-portal/KeyPortalPage.svelte:9 — LSP: export let thế hệ cũ
- V-262 [A3] web/src/features/key-portal/KeyPortalPage.svelte:10 — LSP: export let thế hệ cũ
- V-263 [A3] web/src/features/key-portal/KeyPortalPage.svelte:11 — LSP: export let thế hệ cũ
- V-264 [A3] web/src/features/providers/CodexAccountsPanel.svelte:12 — LSP: export let thế hệ cũ
- V-265 [A3] web/src/features/providers/CodexAccountsPanel.svelte:13 — LSP: export let thế hệ cũ
- V-266 [A3] web/src/features/providers/CodexAccountsPanel.svelte:14 — LSP: export let thế hệ cũ
- V-267 [A3] web/src/features/providers/CodexAccountsPanel.svelte:15 — LSP: export let thế hệ cũ
- V-268 [A3] web/src/features/providers/CodexAccountsPanel.svelte:16 — LSP: export let thế hệ cũ
- V-269 [A3] web/src/features/providers/CodexAccountsPanel.svelte:17 — LSP: export let thế hệ cũ
- V-270 [A3] web/src/features/providers/CodexOAuthPanel.svelte:20 — LSP: export let thế hệ cũ
- V-271 [A3] web/src/features/providers/CodexOAuthPanel.svelte:21 — LSP: export let thế hệ cũ
- V-272 [A3] web/src/features/providers/CodexOAuthPanel.svelte:22 — LSP: export let thế hệ cũ
- V-273 [A3] web/src/features/providers/CodexOAuthPanel.svelte:23 — LSP: export let thế hệ cũ
- V-274 [A3] web/src/features/providers/CodexOAuthPanel.svelte:24 — LSP: export let thế hệ cũ
- V-275 [A3] web/src/features/providers/CodexOAuthPanel.svelte:25 — LSP: export let thế hệ cũ
- V-276 [A3] web/src/features/providers/CommandCodeAuthAssistPanel.svelte:9 — LSP: export let thế hệ cũ
- V-277 [A3] web/src/features/providers/CommandCodeAuthAssistPanel.svelte:10 — LSP: export let thế hệ cũ
- V-278 [A3] web/src/features/providers/CommandCodeAuthAssistPanel.svelte:11 — LSP: export let thế hệ cũ
- V-279 [A3] web/src/features/providers/DeviceCodeOAuthPanel.svelte:12 — LSP: export let thế hệ cũ
- V-280 [A3] web/src/features/providers/DeviceCodeOAuthPanel.svelte:14 — LSP: export let thế hệ cũ
- V-281 [A3] web/src/features/providers/DeviceCodeOAuthPanel.svelte:15 — LSP: export let thế hệ cũ
- V-282 [A3] web/src/features/providers/DeviceCodeOAuthPanel.svelte:16 — LSP: export let thế hệ cũ
- V-283 [A3] web/src/features/providers/DeviceCodeOAuthPanel.svelte:17 — LSP: export let thế hệ cũ
- V-284 [A3] web/src/features/providers/DeviceCodeOAuthPanel.svelte:18 — LSP: export let thế hệ cũ
- V-285 [A3] web/src/features/providers/ProviderAvatar.svelte:4 — LSP: export let thế hệ cũ
- V-286 [A3] web/src/features/providers/ProviderAvatar.svelte:5 — LSP: export let thế hệ cũ
- V-287 [A3] web/src/features/providers/ProviderAvatar.svelte:6 — LSP: export let thế hệ cũ
- V-288 [A3] web/src/features/providers/ProviderAvatar.svelte:7 — LSP: export let thế hệ cũ
- V-289 [A3] web/src/features/providers/ProviderAvatar.svelte:8 — LSP: export let thế hệ cũ
- V-290 [A3] web/src/features/providers/ProviderConfigDialog.svelte:16 — LSP: export let thế hệ cũ
- V-291 [A3] web/src/features/providers/ProviderConfigDialog.svelte:17 — LSP: export let thế hệ cũ
- V-292 [A3] web/src/features/providers/ProviderConfigDialog.svelte:18 — LSP: export let thế hệ cũ
- V-293 [A3] web/src/features/providers/ProviderConfigDialog.svelte:19 — LSP: export let thế hệ cũ
- V-294 [A3] web/src/features/providers/ProviderConfigDialog.svelte:20 — LSP: export let thế hệ cũ
- V-295 [A3] web/src/features/providers/ProviderDetailsPage.svelte:18 — LSP: export let thế hệ cũ
- V-296 [A3] web/src/features/providers/ProviderDetailsPage.svelte:19 — LSP: export let thế hệ cũ
- V-297 [A3] web/src/features/providers/ProviderDetailsPage.svelte:20 — LSP: export let thế hệ cũ
- V-298 [A3] web/src/features/providers/ProviderDetailsPage.svelte:21 — LSP: export let thế hệ cũ
- V-299 [A3] web/src/features/providers/ProviderDetailsPage.svelte:22 — LSP: export let thế hệ cũ
- V-300 [A3] web/src/features/providers/ProviderDetailsPage.svelte:23 — LSP: export let thế hệ cũ
- V-301 [A3] web/src/features/providers/ProviderDetailsPage.svelte:24 — LSP: export let thế hệ cũ
- V-302 [A3] web/src/features/providers/ProviderDetailsPage.svelte:25 — LSP: export let thế hệ cũ
- V-303 [A3] web/src/features/providers/ProviderDetailsPage.svelte:26 — LSP: export let thế hệ cũ
- V-304 [A3] web/src/features/providers/ProviderKeyStrategy.svelte:7 — LSP: export let thế hệ cũ
- V-305 [A3] web/src/features/providers/ProviderKeyStrategy.svelte:8 — LSP: export let thế hệ cũ
- V-306 [A3] web/src/features/providers/ProviderKeyStrategy.svelte:9 — LSP: export let thế hệ cũ
- V-307 [A3] web/src/features/providers/ProviderKeysCard.svelte:14 — LSP: export let thế hệ cũ
- V-308 [A3] web/src/features/providers/ProviderKeysCard.svelte:15 — LSP: export let thế hệ cũ
- V-309 [A3] web/src/features/providers/ProviderKeysCard.svelte:16 — LSP: export let thế hệ cũ
- V-310 [A3] web/src/features/providers/ProviderKeysCard.svelte:17 — LSP: export let thế hệ cũ
- V-311 [A3] web/src/features/providers/ProviderKeysCard.svelte:18 — LSP: export let thế hệ cũ
- V-312 [A3] web/src/features/providers/ProviderKeysCard.svelte:19 — LSP: export let thế hệ cũ
- V-313 [A3] web/src/features/providers/ProviderModelCatalog.svelte:17 — LSP: export let thế hệ cũ
- V-314 [A3] web/src/features/providers/ProviderModelCatalog.svelte:18 — LSP: export let thế hệ cũ
- V-315 [A3] web/src/features/providers/ProviderModelCatalog.svelte:19 — LSP: export let thế hệ cũ
- V-316 [A3] web/src/features/providers/ProviderModelCatalog.svelte:20 — LSP: export let thế hệ cũ
- V-317 [A3] web/src/features/providers/ProviderModelRouting.svelte:17 — LSP: export let thế hệ cũ
- V-318 [A3] web/src/features/providers/ProviderModelRouting.svelte:18 — LSP: export let thế hệ cũ
- V-319 [A3] web/src/features/providers/ProviderModelTests.svelte:17 — LSP: export let thế hệ cũ
- V-320 [A3] web/src/features/providers/ProviderModelTests.svelte:18 — LSP: export let thế hệ cũ
- V-321 [A3] web/src/features/providers/ProviderModelTests.svelte:19 — LSP: export let thế hệ cũ
- V-322 [A3] web/src/features/providers/ProviderModelTests.svelte:20 — LSP: export let thế hệ cũ
- V-323 [A3] web/src/features/providers/ProviderModelTests.svelte:21 — LSP: export let thế hệ cũ
- V-324 [A3] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:7 — LSP: export let thế hệ cũ
- V-325 [A3] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:8 — LSP: export let thế hệ cũ
- V-326 [A3] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:9 — LSP: export let thế hệ cũ
- V-327 [A3] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:10 — LSP: export let thế hệ cũ
- V-328 [A3] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:11 — LSP: export let thế hệ cũ
- V-329 [A3] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:12 — LSP: export let thế hệ cũ
- V-330 [A3] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:13 — LSP: export let thế hệ cũ
- V-331 [A3] web/src/features/providers/ProviderThinkingSettings.svelte:6 — LSP: export let thế hệ cũ
- V-332 [A3] web/src/features/providers/ProviderThinkingSettings.svelte:7 — LSP: export let thế hệ cũ
- V-333 [A3] web/src/features/providers/ProviderThinkingSettings.svelte:8 — LSP: export let thế hệ cũ
- V-334 [A3] web/src/features/providers/ProviderThinkingSettings.svelte:9 — LSP: export let thế hệ cũ
## Phụ lục A4 — Câu lệnh legacy trong script block (SRP/LSP)

- V-335 [A4] web/src/App.svelte:38 — SRP/LSP: câu lệnh legacy $:
- V-336 [A4] web/src/App.svelte:96 — SRP/LSP: câu lệnh legacy $:
- V-337 [A4] web/src/App.svelte:97 — SRP/LSP: câu lệnh legacy $:
- V-338 [A4] web/src/App.svelte:98 — SRP/LSP: câu lệnh legacy $:
- V-339 [A4] web/src/App.svelte:107 — SRP/LSP: câu lệnh legacy $:
- V-340 [A4] web/src/App.svelte:112 — SRP/LSP: câu lệnh legacy $:
- V-341 [A4] web/src/components/layout/DashboardShell.svelte:79 — SRP/LSP: câu lệnh legacy $:
- V-342 [A4] web/src/features/api-keys/ApiKeyScopeFields.svelte:29 — SRP/LSP: câu lệnh legacy $:
- V-343 [A4] web/src/features/api-keys/ApiKeyScopeFields.svelte:30 — SRP/LSP: câu lệnh legacy $:
- V-344 [A4] web/src/features/api-keys/ApiKeyScopeFields.svelte:31 — SRP/LSP: câu lệnh legacy $:
- V-345 [A4] web/src/features/api-keys/ApiKeyScopeFields.svelte:33 — SRP/LSP: câu lệnh legacy $:
- V-346 [A4] web/src/features/providers/CodexAccountsPanel.svelte:33 — SRP/LSP: câu lệnh legacy $:
- V-347 [A4] web/src/features/providers/CodexOAuthPanel.svelte:46 — SRP/LSP: câu lệnh legacy $:
- V-348 [A4] web/src/features/providers/CodexOAuthPanel.svelte:50 — SRP/LSP: câu lệnh legacy $:
- V-349 [A4] web/src/features/providers/DeviceCodeOAuthPanel.svelte:37 — SRP/LSP: câu lệnh legacy $:
- V-350 [A4] web/src/features/providers/DeviceCodeOAuthPanel.svelte:39 — SRP/LSP: câu lệnh legacy $:
- V-351 [A4] web/src/features/providers/ProviderAvatar.svelte:12 — SRP/LSP: câu lệnh legacy $:
- V-352 [A4] web/src/features/providers/ProviderAvatar.svelte:13 — SRP/LSP: câu lệnh legacy $:
- V-353 [A4] web/src/features/providers/ProviderAvatar.svelte:16 — SRP/LSP: câu lệnh legacy $:
- V-354 [A4] web/src/features/providers/ProviderAvatar.svelte:17 — SRP/LSP: câu lệnh legacy $:
- V-355 [A4] web/src/features/providers/ProviderConfigDialog.svelte:45 — SRP/LSP: câu lệnh legacy $:
- V-356 [A4] web/src/features/providers/ProviderConfigDialog.svelte:97 — SRP/LSP: câu lệnh legacy $:
- V-357 [A4] web/src/features/providers/ProviderDetailsPage.svelte:35 — SRP/LSP: câu lệnh legacy $:
- V-358 [A4] web/src/features/providers/ProviderDetailsPage.svelte:40 — SRP/LSP: câu lệnh legacy $:
- V-359 [A4] web/src/features/providers/ProviderDetailsPage.svelte:41 — SRP/LSP: câu lệnh legacy $:
- V-360 [A4] web/src/features/providers/ProviderDetailsPage.svelte:42 — SRP/LSP: câu lệnh legacy $:
- V-361 [A4] web/src/features/providers/ProviderDetailsPage.svelte:43 — SRP/LSP: câu lệnh legacy $:
- V-362 [A4] web/src/features/providers/ProviderDetailsPage.svelte:49 — SRP/LSP: câu lệnh legacy $:
- V-363 [A4] web/src/features/providers/ProviderKeyStrategy.svelte:11 — SRP/LSP: câu lệnh legacy $:
- V-364 [A4] web/src/features/providers/ProviderKeysCard.svelte:34 — SRP/LSP: câu lệnh legacy $:
- V-365 [A4] web/src/features/providers/ProviderKeysCard.svelte:36 — SRP/LSP: câu lệnh legacy $:
- V-366 [A4] web/src/features/providers/ProviderModelCatalog.svelte:37 — SRP/LSP: câu lệnh legacy $:
- V-367 [A4] web/src/features/providers/ProviderModelCatalog.svelte:38 — SRP/LSP: câu lệnh legacy $:
- V-368 [A4] web/src/features/providers/ProviderModelCatalog.svelte:39 — SRP/LSP: câu lệnh legacy $:
- V-369 [A4] web/src/features/providers/ProviderModelCatalog.svelte:40 — SRP/LSP: câu lệnh legacy $:
- V-370 [A4] web/src/features/providers/ProviderModelCatalog.svelte:41 — SRP/LSP: câu lệnh legacy $:
- V-371 [A4] web/src/features/providers/ProviderModelCatalog.svelte:43 — SRP/LSP: câu lệnh legacy $:
- V-372 [A4] web/src/features/providers/ProviderModelCatalog.svelte:44 — SRP/LSP: câu lệnh legacy $:
- V-373 [A4] web/src/features/providers/ProviderModelRouting.svelte:39 — SRP/LSP: câu lệnh legacy $:
- V-374 [A4] web/src/features/providers/ProviderModelRouting.svelte:40 — SRP/LSP: câu lệnh legacy $:
- V-375 [A4] web/src/features/providers/ProviderModelRouting.svelte:44 — SRP/LSP: câu lệnh legacy $:
- V-376 [A4] web/src/features/providers/ProviderModelTests.svelte:40 — SRP/LSP: câu lệnh legacy $:
- V-377 [A4] web/src/features/providers/ProviderModelTests.svelte:41 — SRP/LSP: câu lệnh legacy $:
- V-378 [A4] web/src/features/providers/ProviderModelTests.svelte:43 — SRP/LSP: câu lệnh legacy $:
- V-379 [A4] web/src/features/providers/ProviderModelTests.svelte:44 — SRP/LSP: câu lệnh legacy $:
- V-380 [A4] web/src/features/providers/ProviderModelTests.svelte:47 — SRP/LSP: câu lệnh legacy $:
- V-381 [A4] web/src/features/providers/ProviderModelTests.svelte:51 — SRP/LSP: câu lệnh legacy $:
- V-382 [A4] web/src/features/providers/ProviderModelTests.svelte:52 — SRP/LSP: câu lệnh legacy $:
- V-383 [A4] web/src/features/providers/ProviderModelTests.svelte:53 — SRP/LSP: câu lệnh legacy $:
- V-384 [A4] web/src/features/providers/ProviderModelTests.svelte:54 — SRP/LSP: câu lệnh legacy $:
- V-385 [A4] web/src/features/providers/ProviderModelTests.svelte:55 — SRP/LSP: câu lệnh legacy $:
- V-386 [A4] web/src/features/providers/ProviderModelTests.svelte:56 — SRP/LSP: câu lệnh legacy $:
- V-387 [A4] web/src/features/providers/ProviderModelTests.svelte:57 — SRP/LSP: câu lệnh legacy $:
- V-388 [A4] web/src/features/providers/ProviderOAuthCallbackFlow.svelte:100 — SRP/LSP: câu lệnh legacy $:
- V-389 [A4] web/src/features/providers/ProviderThinkingSettings.svelte:13 — SRP/LSP: câu lệnh legacy $:
## Phụ lục A5 — Clipboard tự cài trong module .ts (DRY/DIP)

- V-390 [A5] web/src/features/combos/combos.store.svelte.ts:328 — DRY/DIP: clipboard ngoài ClipboardButton
## Phụ lục A6 — Catch rỗng nuốt lỗi lặng (DIP)

- V-391 [A6] web/src/features/help/DashboardHelpPage.svelte:54 — DIP: nuốt lỗi lặng
- V-392 [A6] web/src/features/requests/request.filters.persist.ts:63 — DIP: nuốt lỗi lặng
- V-393 [A6] web/src/features/requests/request.mask.ts:53 — DIP: nuốt lỗi lặng
- V-394 [A6] web/src/features/requests/request.visibility.ts:67 — DIP: nuốt lỗi lặng
- V-395 [A6] web/src/lib/failure-rate.ts:54 — DIP: nuốt lỗi lặng
## Phụ lục A7 — Chèn HTML bằng @html (DIP)

- V-396 [A7] web/src/features/overview/OverviewCharts.svelte:43 — DIP: chèn HTML chuỗi
- V-397 [A7] web/src/features/overview/OverviewCharts.svelte:47 — DIP: chèn HTML chuỗi
- V-398 [A7] web/src/features/overview/OverviewCharts.svelte:51 — DIP: chèn HTML chuỗi
## Phụ lục A8 — Dispatch/nhận diện theo chuỗi provider (OCP)

- V-399 [A8] web/src/features/api-keys/api-keys.data.ts:178 — OCP: dispatch theo chuỗi provider
- V-400 [A8] web/src/features/docs/DocsLayout.svelte:81 — OCP: dispatch theo chuỗi provider
- V-401 [A8] web/src/features/providers/CodexOAuthPanel.svelte:193 — OCP: dispatch theo chuỗi provider
- V-402 [A8] web/src/features/providers/CodexOAuthPanel.svelte:350 — OCP: dispatch theo chuỗi provider
- V-403 [A8] web/src/features/providers/CodexOAuthPanel.svelte:355 — OCP: dispatch theo chuỗi provider
- V-404 [A8] web/src/features/providers/DeviceCodeOAuthPanel.svelte:267 — OCP: dispatch theo chuỗi provider
- V-405 [A8] web/src/features/providers/ProviderDetailsPage.svelte:46 — OCP: dispatch theo chuỗi provider
- V-406 [A8] web/src/features/providers/ProviderDetailsPage.svelte:47 — OCP: dispatch theo chuỗi provider
- V-407 [A8] web/src/features/providers/provider-logo.ts:102 — OCP: dispatch theo chuỗi provider
- V-408 [A8] web/src/features/providers/provider-logo.ts:103 — OCP: dispatch theo chuỗi provider
- V-409 [A8] web/src/features/providers/provider-logo.ts:104 — OCP: dispatch theo chuỗi provider
- V-410 [A8] web/src/features/providers/provider-logo.ts:105 — OCP: dispatch theo chuỗi provider
- V-411 [A8] web/src/features/providers/provider-logo.ts:106 — OCP: dispatch theo chuỗi provider
- V-412 [A8] web/src/features/providers/provider-logo.ts:107 — OCP: dispatch theo chuỗi provider
- V-413 [A8] web/src/features/providers/provider-logo.ts:108 — OCP: dispatch theo chuỗi provider
- V-414 [A8] web/src/features/providers/provider-logo.ts:109 — OCP: dispatch theo chuỗi provider
- V-415 [A8] web/src/features/providers/provider-logo.ts:110 — OCP: dispatch theo chuỗi provider
- V-416 [A8] web/src/features/providers/provider-logo.ts:111 — OCP: dispatch theo chuỗi provider
- V-417 [A8] web/src/features/providers/provider-logo.ts:112 — OCP: dispatch theo chuỗi provider
- V-418 [A8] web/src/features/quota/DashboardQuotaPage.svelte:131 — OCP: dispatch theo chuỗi provider
- V-419 [A8] web/src/features/quota/DashboardQuotaPage.svelte:132 — OCP: dispatch theo chuỗi provider
- V-420 [A8] web/src/lib/app-router.ts:44 — OCP: dispatch theo chuỗi provider
- V-421 [A8] web/src/lib/app-router.ts:45 — OCP: dispatch theo chuỗi provider
- V-422 [A8] web/src/lib/labels.ts:18 — OCP: dispatch theo chuỗi provider
## Phụ lục A9 — Prop tr/locale drilling (ISP)

- V-423 [A9] web/src/App.svelte:69 — ISP: prop locale drilling
- V-424 [A9] web/src/App.svelte:72 — ISP: prop tr drilling
- V-425 [A9] web/src/components/layout/DashboardAppShell.svelte:21 — ISP: prop locale drilling
- V-426 [A9] web/src/components/layout/DashboardAppShell.svelte:23 — ISP: prop tr drilling
- V-427 [A9] web/src/components/layout/DashboardShell.svelte:26 — ISP: prop locale drilling
- V-428 [A9] web/src/components/layout/DashboardShell.svelte:29 — ISP: prop locale drilling
- V-429 [A9] web/src/components/ui/ConfirmDialog.svelte:7 — ISP: prop tr drilling
- V-430 [A9] web/src/components/ui/InlineLoading.svelte:11 — ISP: prop tr drilling
- V-431 [A9] web/src/components/ui/Toast.svelte:12 — ISP: prop tr drilling
- V-432 [A9] web/src/features/api-keys/ApiKeyBreakdown.svelte:9 — ISP: prop tr drilling
- V-433 [A9] web/src/features/api-keys/ApiKeyDetailPage.svelte:21 — ISP: prop tr drilling
- V-434 [A9] web/src/features/api-keys/ApiKeyDetailPage.svelte:22 — ISP: prop locale drilling
- V-435 [A9] web/src/features/api-keys/ApiKeyDonutChart.svelte:16 — ISP: prop tr drilling
- V-436 [A9] web/src/features/api-keys/ApiKeyDonutChart.svelte:17 — ISP: prop locale drilling
- V-437 [A9] web/src/features/api-keys/ApiKeyInspector.svelte:13 — ISP: prop tr drilling
- V-438 [A9] web/src/features/api-keys/ApiKeyUsagePanel.svelte:13 — ISP: prop tr drilling
- V-439 [A9] web/src/features/api-keys/ApiKeyUsagePanel.svelte:14 — ISP: prop locale drilling
- V-440 [A9] web/src/features/api-keys/DashboardApiKeysPage.svelte:21 — ISP: prop tr drilling
- V-441 [A9] web/src/features/auth/AdminPasswordChangeForm.svelte:9 — ISP: prop tr drilling
- V-442 [A9] web/src/features/auth/LoginPage.svelte:19 — ISP: prop locale drilling
- V-443 [A9] web/src/features/auth/LoginPage.svelte:22 — ISP: prop locale drilling
- V-444 [A9] web/src/features/auth/LoginPage.svelte:38 — ISP: prop tr drilling
- V-445 [A9] web/src/features/chat/DashboardChatPage.svelte:13 — ISP: prop tr drilling
- V-446 [A9] web/src/features/chat/DashboardChatPage.svelte:14 — ISP: prop locale drilling
- V-447 [A9] web/src/features/combos/ComboModelPicker.svelte:18 — ISP: prop tr drilling
- V-448 [A9] web/src/features/combos/ComboProviderPicker.svelte:12 — ISP: prop tr drilling
- V-449 [A9] web/src/features/combos/ComboReferencePicker.svelte:25 — ISP: prop tr drilling
- V-450 [A9] web/src/features/combos/ComboTargetEditor.svelte:11 — ISP: prop tr drilling
- V-451 [A9] web/src/features/combos/ComboTargetModelSelect.svelte:21 — ISP: prop tr drilling
- V-452 [A9] web/src/features/combos/ComboTargetSelect.svelte:25 — ISP: prop tr drilling
- V-453 [A9] web/src/features/combos/DashboardCombosPage.svelte:21 — ISP: prop tr drilling
- V-454 [A9] web/src/features/combos/DashboardCombosPage.svelte:22 — ISP: prop locale drilling
- V-455 [A9] web/src/features/docs/DocsHomePage.svelte:7 — ISP: prop locale drilling
- V-456 [A9] web/src/features/docs/DocsIntegrationsPage.svelte:7 — ISP: prop locale drilling
- V-457 [A9] web/src/features/docs/DocsLayout.svelte:13 — ISP: prop locale drilling
- V-458 [A9] web/src/features/docs/DocsLayout.svelte:14 — ISP: prop locale drilling
- V-459 [A9] web/src/features/docs/DocsLayout.svelte:16 — ISP: prop tr drilling
- V-460 [A9] web/src/features/docs/DocsQuickstartPage.svelte:7 — ISP: prop locale drilling
- V-461 [A9] web/src/features/docs/DocsReferencePage.svelte:7 — ISP: prop locale drilling
- V-462 [A9] web/src/features/help/DashboardHelpPage.svelte:20 — ISP: prop tr drilling
- V-463 [A9] web/src/features/help/DashboardHelpPage.svelte:21 — ISP: prop locale drilling
- V-464 [A9] web/src/features/help/DiagnosticPreview.svelte:6 — ISP: prop tr drilling
- V-465 [A9] web/src/features/overview/DashboardOverviewPage.svelte:25 — ISP: prop tr drilling
- V-466 [A9] web/src/features/overview/OverviewCharts.svelte:7 — ISP: prop tr drilling
- V-467 [A9] web/src/features/overview/OverviewHealth.svelte:5 — ISP: prop tr drilling
- V-468 [A9] web/src/features/overview/OverviewNotice.svelte:4 — ISP: prop tr drilling
- V-469 [A9] web/src/features/overview/OverviewOpsBar.svelte:10 — ISP: prop tr drilling
- V-470 [A9] web/src/features/overview/OverviewQuickstart.svelte:6 — ISP: prop tr drilling
- V-471 [A9] web/src/features/overview/OverviewRecentRequests.svelte:11 — ISP: prop tr drilling
- V-472 [A9] web/src/features/overview/OverviewRequests.svelte:11 — ISP: prop tr drilling
- V-473 [A9] web/src/features/overview/OverviewTopModels.svelte:10 — ISP: prop tr drilling
- V-474 [A9] web/src/features/overview/OverviewTopModels.svelte:11 — ISP: prop locale drilling
- V-475 [A9] web/src/features/overview/OverviewTrendChart.svelte:7 — ISP: prop tr drilling
- V-476 [A9] web/src/features/overview/RangeDropdown.svelte:6 — ISP: prop tr drilling
- V-477 [A9] web/src/features/providers/DashboardProvidersPage.svelte:20 — ISP: prop tr drilling
- V-478 [A9] web/src/features/providers/DashboardProvidersPage.svelte:21 — ISP: prop locale drilling
- V-479 [A9] web/src/features/providers/ProviderCreateDialog.svelte:14 — ISP: prop tr drilling
- V-480 [A9] web/src/features/providers/ProviderDetailHeader.svelte:13 — ISP: prop tr drilling
- V-481 [A9] web/src/features/providers/ProviderKeyList.svelte:24 — ISP: prop tr drilling
- V-482 [A9] web/src/features/providers/ProviderKeyList.svelte:25 — ISP: prop locale drilling
- V-483 [A9] web/src/features/providers/ProviderPresetSetupDialog.svelte:14 — ISP: prop tr drilling
- V-484 [A9] web/src/features/proxies/BulkProxyImportDialog.svelte:13 — ISP: prop tr drilling
- V-485 [A9] web/src/features/proxies/DashboardProxiesPage.svelte:20 — ISP: prop tr drilling
- V-486 [A9] web/src/features/proxies/ProxyEndpointEditor.svelte:14 — ISP: prop tr drilling
- V-487 [A9] web/src/features/quota/DashboardQuotaPage.svelte:22 — ISP: prop tr drilling
- V-488 [A9] web/src/features/quota/DashboardQuotaPage.svelte:23 — ISP: prop locale drilling
- V-489 [A9] web/src/features/requests/DashboardRequestsPage.svelte:20 — ISP: prop tr drilling
- V-490 [A9] web/src/features/requests/DashboardRequestsPage.svelte:21 — ISP: prop locale drilling
- V-491 [A9] web/src/features/requests/RequestColumnVisibilityMenu.svelte:14 — ISP: prop tr drilling
- V-492 [A9] web/src/features/settings/AppearancePanel.svelte:14 — ISP: prop tr drilling
- V-493 [A9] web/src/features/settings/ConfigHelpDialog.svelte:12 — ISP: prop tr drilling
- V-494 [A9] web/src/features/settings/ContinuityGuideDialog.svelte:13 — ISP: prop tr drilling
- V-495 [A9] web/src/features/settings/DashboardSettingsPage.svelte:22 — ISP: prop tr drilling
- V-496 [A9] web/src/features/settings/DatabaseBackupPanel.svelte:12 — ISP: prop tr drilling
- V-497 [A9] web/src/features/settings/DatabaseStepUpDialog.svelte:19 — ISP: prop tr drilling
- V-498 [A9] web/src/features/settings/GatewayResourceLimitsPanel.svelte:24 — ISP: prop tr drilling
- V-499 [A9] web/src/features/settings/OperationalSettingsPanel.svelte:16 — ISP: prop tr drilling
- V-500 [A9] web/src/features/settings/OutputStylesPanel.svelte:17 — ISP: prop tr drilling
- V-501 [A9] web/src/features/settings/SettingsField.svelte:21 — ISP: prop tr drilling

## Tổng kết phụ lục A

- Mục A1: 123 vi phạm
- Mục A2: 107 vi phạm
- Mục A3: 104 vi phạm
- Mục A4: 55 vi phạm
- Mục A5: 1 vi phạm
- Mục A6: 5 vi phạm
- Mục A7: 3 vi phạm
- Mục A8: 24 vi phạm
- Mục A9: 79 vi phạm
- Tổng phụ lục A: 501 vi phạm
- Thân báo cáo: 63 finding cấu trúc (FS-01 đến FS-15, FO-01 đến FO-11, FL-01 đến FL-10, FI-01 đến FI-13, FD-01 đến FD-14)
- Tổng cộng cả báo cáo: 564 mục

## Cách dùng phụ lục này

Đợt sửa nên xử lý theo từng mục A, không theo từng file. Mục A1 và A2 là lớn nhất và trực tiếp cải thiện điểm D. Mục A3 giảm dần khi chuyển file sang $props() trong các thay đổi tính năng kề cận. Khi một mục về 0, thêm kiểm tra quét tương ứng vào scripts/check_source_boundaries.mjs để chống tái phát.

