import type { Locale } from '../../lib/i18n';
import type { DocsCopy } from './docsCopy';
import { integrationsOverridesA } from './docsTranslationsIntegrationsA';
import { integrationsOverridesB } from './docsTranslationsIntegrationsB';

export type DeepPartial<T> = T extends readonly (infer Item)[]
  ? Array<DeepPartial<Item>>
  : T extends object
    ? { [Key in keyof T]?: DeepPartial<T[Key]> }
    : T;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function mergeValue(base: unknown, override: unknown): unknown {
  if (override === undefined) return base;
  if (Array.isArray(base) && Array.isArray(override)) {
    return base.map((item, index) => index < override.length ? mergeValue(item, override[index]) : item);
  }
  if (isRecord(base) && isRecord(override)) {
    const result: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(override)) {
      result[key] = mergeValue(result[key], value);
    }
    return result;
  }
  return override;
}

export function mergeDocsCopy(base: DocsCopy, override: DeepPartial<DocsCopy>): DocsCopy {
  return mergeValue(base, override) as DocsCopy;
}

export type DocsOverrides = DeepPartial<DocsCopy>;

const zh: DocsOverrides = {
  shell: { documentation: '文档', backToDashboard: '返回控制台', signIn: '管理员登录', menu: '文档导航', closeMenu: '关闭文档导航', themeLight: '切换到浅色模式', themeDark: '切换到深色模式', localFirst: '本地优先网关', publicDocs: '公开文档', copy: '复制', copied: '已复制', copyFailed: '无法复制' },
  nav: {
    docs: { label: '概览', description: '了解 ExoRoute 的作用以及各组件如何协作。' },
    'docs-overview': { label: '概览', description: '了解 ExoRoute 的作用以及各组件如何协作。' },
    'docs-quickstart': { label: '快速开始', description: '安装、配置并发送第一个请求。' },
    'docs-integrations': { label: '集成', description: '连接 SDK、编码工具和客户端。' },
    'docs-reference': { label: 'API 参考', description: '端点、认证、模型和限制。' },
  },
  home: {
    eyebrow: 'EXOROUTE 文档', title: '一个本地网关，连接你使用的所有模型。',
    intro: '通过一个受控端点路由兼容 OpenAI 和 Anthropic 的流量，使用回退组合多个提供商，并将提供商凭证留在自己的网关之后。',
    primaryCta: '开始快速入门', secondaryCta: '配置集成', badges: ['兼容 OpenAI', '兼容 Anthropic', '本地优先', '支持故障转移'],
    cards: [
      { title: '快速开始', description: '几分钟内从全新安装到验证网关请求。', cta: '安装并运行' },
      { title: '集成', description: '复制 SDK、Cursor、Continue、Cline 和 Roo Code 的可用配置。', cta: '连接工具' },
      { title: 'API 参考', description: '正确使用端点、协议、认证头和模型别名。', cta: '阅读参考' },
    ],
    architectureTitle: '请求路径保持简单', architectureIntro: '客户端只需要一个 base URL 和一个 ExoRoute key。ExoRoute 选择 combo target，在需要时转换协议，并在本地记录请求。',
    flow: [
      { label: '你的工具', description: 'SDK、编辑器、CLI 或 curl 发送标准 API 请求。' },
      { label: 'ExoRoute', description: '验证 gateway key、解析 combo，并执行有界重试。' },
      { label: 'Providers', description: '已配置的上游凭证和模型接收转换后的请求。' },
    ],
    securityTitle: '明确划分安全边界', securityBody: '网关监听器默认只绑定 loopback。远程访问时，请在反向代理处终止 TLS，并通过 loopback 转发到 ExoRoute。不要把 provider credential 或 EXOROUTE_MASTER_KEY 放入客户端工具。',
  },
  quickstart: {
    eyebrow: '快速开始', title: '安装一次，到处路由。', intro: '用最小但完整的配置开始：一个 ExoRoute 进程、一个 provider、一个 combo alias、一个 gateway key 和一个已验证请求。',
    steps: [
      { title: '安装 ExoRoute', body: '机器有 Node.js 18+ 时使用 npm launcher。它会下载匹配平台的 Rust release binary 并校验 SHA-256。', note: 'npm launcher 会启动 Rust binary，不会在客户端编译 Rust。' },
      { title: '打开本地 dashboard', body: '访问 http://127.0.0.1:8686，完成首次密码修改，然后打开 Providers 添加上游凭证。', note: '生成的 admin password 和 EXOROUTE_MASTER_KEY 位于私有 ~/.exoroute/.env 中。不要将它们粘贴到 SDK 或编辑器。' },
      { title: '创建 model alias', body: '在 Combos 中创建 coding-model 这样的稳定 alias，并添加一个或多个 provider target。使用 priority 做确定性回退，或使用 round-robin 分配流量。' },
      { title: '创建 gateway key', body: '打开 API keys，生成 client key 并立即复制。ExoRoute 只在创建时显示 secret；该 key 与所有 provider credential 分离。' },
    ],
    requestTitle: '发送第一个请求', requestBody: '使用上一步的 combo alias。API key 是 ExoRoute gateway key，而不是 OpenAI、Anthropic 或 provider key。',
    checklistTitle: '连接工具前的检查', checklist: ['GET /v1/models 返回你计划使用的 combo alias。', '客户端 base URL 以 /v1 结尾，除非工具要求单独的 gateway origin。', 'Authorization header 包含 ExoRoute gateway key。', 'model 字段使用 combo alias，而不是未配置的上游 model ID。', '远程部署在反向代理使用 HTTPS，并保持 ExoRoute 绑定 loopback。'],
    nextTitle: '下一步：连接你的工具', nextBody: '使用 SDK 和编码工具的集成配方；需要 streaming、Responses、Anthropic Messages 或 stream continuity 时，再查看 API 参考。',
  },
};

const es: DocsOverrides = {
  shell: { documentation: 'Documentación', backToDashboard: 'Volver al panel', signIn: 'Inicio de sesión de administrador', menu: 'Navegación de documentación', closeMenu: 'Cerrar navegación', themeLight: 'Cambiar al modo claro', themeDark: 'Cambiar al modo oscuro', localFirst: 'Gateway local-first', publicDocs: 'Documentación pública', copy: 'Copiar', copied: 'Copiado', copyFailed: 'No se pudo copiar' },
  nav: { docs: { label: 'Resumen', description: 'Qué hace ExoRoute y cómo encajan sus componentes.' }, 'docs-overview': { label: 'Resumen', description: 'Qué hace ExoRoute y cómo encajan sus componentes.' }, 'docs-quickstart': { label: 'Inicio rápido', description: 'Instala, configura y envía tu primera solicitud.' }, 'docs-integrations': { label: 'Integraciones', description: 'Conecta SDK, herramientas de código y clientes.' }, 'docs-reference': { label: 'Referencia API', description: 'Endpoints, autenticación, modelos y límites.' } },
  home: { eyebrow: 'DOCUMENTACIÓN DE EXOROUTE', title: 'Un gateway local para todos los modelos que usas.', intro: 'Enruta tráfico compatible con OpenAI y Anthropic a través de un endpoint controlado, combina proveedores con fallback y mantén las credenciales detrás de tu propio gateway.', primaryCta: 'Empezar el inicio rápido', secondaryCta: 'Configurar una integración', badges: ['Compatible con OpenAI', 'Compatible con Anthropic', 'Local-first', 'Con failover'], cards: [{ title: 'Inicio rápido', description: 'Pasa de una instalación limpia a una solicitud verificada en pocos minutos.', cta: 'Instalar y ejecutar' }, { title: 'Integraciones', description: 'Copia configuraciones para SDK, Cursor, Continue, Cline y Roo Code.', cta: 'Conectar una herramienta' }, { title: 'Referencia API', description: 'Usa correctamente endpoints, protocolos, cabeceras y alias de modelo.', cta: 'Leer la referencia' }], architectureTitle: 'El recorrido de la solicitud es sencillo', architectureIntro: 'Tu cliente solo necesita una base URL y una clave de ExoRoute. ExoRoute selecciona el target del combo, convierte protocolos cuando hace falta y registra la solicitud localmente.', flow: [{ label: 'Tu herramienta', description: 'SDK, editor, CLI o curl envía una solicitud API estándar.' }, { label: 'ExoRoute', description: 'Autentica la clave, resuelve el combo y aplica reintentos acotados.' }, { label: 'Proveedores', description: 'Las credenciales y modelos upstream reciben la solicitud traducida.' }], securityTitle: 'Mantén el límite de seguridad claro', securityBody: 'El listener del gateway usa loopback por defecto. Para acceso remoto, termina TLS en un reverse proxy y reenvía a ExoRoute por loopback. Nunca pongas credenciales de proveedor o EXOROUTE_MASTER_KEY en una herramienta cliente.' },
  quickstart: { eyebrow: 'INICIO RÁPIDO', title: 'Instala una vez y enruta en todas partes.', intro: 'Empieza con la configuración mínima útil: un proceso ExoRoute, un proveedor, un alias combo, una clave gateway y una solicitud verificada.', steps: [{ title: 'Instala ExoRoute', body: 'Usa el launcher npm cuando tengas Node.js 18+. Descarga el binario Rust adecuado y verifica su checksum SHA-256.', note: 'El launcher npm inicia el binario Rust; no compila Rust en el equipo cliente.' }, { title: 'Abre el dashboard local', body: 'Visita http://127.0.0.1:8686. Completa el cambio de contraseña inicial, abre Providers y añade una credencial upstream.', note: 'La contraseña admin y EXOROUTE_MASTER_KEY están en ~/.exoroute/.env. No pegues ninguno en un SDK o editor.' }, { title: 'Crea un alias de modelo', body: 'En Combos, crea un alias estable como coding-model y añade uno o más targets. Usa priority para fallback determinista o round-robin para distribuir.', }, { title: 'Crea una clave gateway', body: 'Abre API keys, genera una clave cliente y cópiala inmediatamente. ExoRoute muestra el secret solo al crearla; es independiente de las credenciales de proveedor.' }], requestTitle: 'Envía la primera solicitud', requestBody: 'Usa el alias combo anterior. La API key es una clave gateway de ExoRoute, no una clave de OpenAI, Anthropic o un proveedor.', checklistTitle: 'Antes de conectar una herramienta', checklist: ['GET /v1/models devuelve el alias combo que quieres usar.', 'La base URL del cliente termina en /v1, salvo que la herramienta pida el origen del gateway aparte.', 'La cabecera Authorization contiene la clave gateway de ExoRoute.', 'El campo model usa el alias combo, no un model ID upstream sin configurar.', 'Los despliegues remotos usan HTTPS en el reverse proxy y ExoRoute sigue ligado a loopback.'], nextTitle: 'Siguiente: conecta tu herramienta', nextBody: 'Usa las recetas para SDK y herramientas de código; consulta la referencia API para streaming, Responses, Anthropic Messages o stream continuity.' },
};

const pt: DocsOverrides = {
  shell: { documentation: 'Documentação', backToDashboard: 'Voltar ao painel', signIn: 'Login de administrador', menu: 'Navegação da documentação', closeMenu: 'Fechar navegação', themeLight: 'Mudar para modo claro', themeDark: 'Mudar para modo escuro', localFirst: 'Gateway local-first', publicDocs: 'Documentação pública', copy: 'Copiar', copied: 'Copiado', copyFailed: 'Não foi possível copiar' },
  nav: { docs: { label: 'Visão geral', description: 'O que o ExoRoute faz e como as peças se conectam.' }, 'docs-overview': { label: 'Visão geral', description: 'O que o ExoRoute faz e como as peças se conectam.' }, 'docs-quickstart': { label: 'Início rápido', description: 'Instale, configure e envie sua primeira solicitação.' }, 'docs-integrations': { label: 'Integrações', description: 'Conecte SDKs, ferramentas de código e clientes.' }, 'docs-reference': { label: 'Referência da API', description: 'Endpoints, autenticação, modelos e limites.' } },
  home: { eyebrow: 'DOCUMENTAÇÃO DO EXOROUTE', title: 'Um gateway local para todos os modelos que você usa.', intro: 'Roteie tráfego compatível com OpenAI e Anthropic por um endpoint controlado, combine provedores com fallback e mantenha as credenciais atrás do seu próprio gateway.', primaryCta: 'Começar o início rápido', secondaryCta: 'Configurar uma integração', badges: ['Compatível com OpenAI', 'Compatível com Anthropic', 'Local-first', 'Com failover'], cards: [{ title: 'Início rápido', description: 'Vá de uma instalação nova a uma solicitação verificada em poucos minutos.', cta: 'Instalar e executar' }, { title: 'Integrações', description: 'Copie configurações para SDKs, Cursor, Continue, Cline e Roo Code.', cta: 'Conectar uma ferramenta' }, { title: 'Referência da API', description: 'Use corretamente endpoints, protocolos, cabeçalhos e aliases de modelo.', cta: 'Ler a referência' }], architectureTitle: 'O caminho da solicitação é simples', architectureIntro: 'Seu cliente precisa apenas de uma base URL e uma chave ExoRoute. O ExoRoute escolhe o target do combo, converte protocolos quando necessário e registra a solicitação localmente.', flow: [{ label: 'Sua ferramenta', description: 'SDK, editor, CLI ou curl envia uma solicitação API padrão.' }, { label: 'ExoRoute', description: 'Autentica a chave gateway, resolve o combo e aplica retries limitados.' }, { label: 'Provedores', description: 'Credenciais e modelos upstream configurados recebem a solicitação traduzida.' }], securityTitle: 'Mantenha a fronteira de segurança clara', securityBody: 'O listener do gateway usa loopback por padrão. Para acesso remoto, termine TLS em um reverse proxy e encaminhe ao ExoRoute por loopback. Nunca coloque credenciais de provedor ou EXOROUTE_MASTER_KEY em uma ferramenta cliente.' },
  quickstart: { eyebrow: 'INÍCIO RÁPIDO', title: 'Instale uma vez, roteie em qualquer lugar.', intro: 'Comece com a menor configuração útil: um processo ExoRoute, um provedor, um alias combo, uma chave gateway e uma solicitação verificada.', steps: [{ title: 'Instale o ExoRoute', body: 'Use o npm launcher quando Node.js 18+ estiver disponível. Ele baixa o binário Rust correto e verifica o checksum SHA-256.', note: 'O npm launcher inicia o binário Rust; não compila Rust na máquina cliente.' }, { title: 'Abra o dashboard local', body: 'Acesse http://127.0.0.1:8686, conclua a troca de senha inicial, abra Providers e adicione uma credencial upstream.', note: 'A senha admin gerada e EXOROUTE_MASTER_KEY ficam em ~/.exoroute/.env privado. Não cole nenhum deles em um SDK ou editor.' }, { title: 'Crie um alias de modelo', body: 'Em Combos, crie um alias estável como coding-model e adicione um ou mais targets. Use priority para fallback determinístico ou round-robin para distribuição.' }, { title: 'Crie uma chave gateway', body: 'Abra API keys, gere uma chave de cliente e copie imediatamente. O ExoRoute mostra o secret apenas na criação; essa chave é separada de todas as credenciais de provedores.' }], requestTitle: 'Envie a primeira solicitação', requestBody: 'Use o alias combo da etapa anterior. A API key é uma chave gateway do ExoRoute, não uma chave OpenAI, Anthropic ou de provedor.', checklistTitle: 'Antes de conectar uma ferramenta', checklist: ['GET /v1/models retorna o alias combo que você pretende usar.', 'A base URL do cliente termina em /v1, exceto quando a ferramenta pede o gateway origin separadamente.', 'O header Authorization contém a chave gateway do ExoRoute.', 'O campo model usa o alias combo, não um model ID upstream sem configuração.', 'Deploys remotos usam HTTPS no reverse proxy e mantêm o ExoRoute ligado ao loopback.'], nextTitle: 'Próximo: conecte sua ferramenta', nextBody: 'Use as receitas para SDKs e ferramentas de código; consulte a referência da API para streaming, Responses, Anthropic Messages ou stream continuity.' },
};

const ja: DocsOverrides = {
  shell: { documentation: 'ドキュメント', backToDashboard: 'ダッシュボードに戻る', signIn: '管理者ログイン', menu: 'ドキュメントナビゲーション', closeMenu: 'ナビゲーションを閉じる', themeLight: 'ライトモードに切り替え', themeDark: 'ダークモードに切り替え', localFirst: 'ローカル優先ゲートウェイ', publicDocs: '公開ドキュメント', copy: 'コピー', copied: 'コピーしました', copyFailed: 'コピーできませんでした' },
  nav: { docs: { label: '概要', description: 'ExoRoute の役割と各コンポーネントの関係。' }, 'docs-overview': { label: '概要', description: 'ExoRoute の役割と各コンポーネントの関係。' }, 'docs-quickstart': { label: 'クイックスタート', description: 'インストール、設定、最初のリクエスト。' }, 'docs-integrations': { label: '連携', description: 'SDK、コーディングツール、クライアントを接続。' }, 'docs-reference': { label: 'API リファレンス', description: 'エンドポイント、認証、モデル、制限。' } },
  home: { eyebrow: 'EXOROUTE ドキュメント', title: '使うすべてのモデルを一つのローカルゲートウェイへ。', intro: 'OpenAI と Anthropic 互換の通信を一つの管理されたエンドポイントに通し、fallback 付きでプロバイダーを組み合わせ、認証情報を自分のゲートウェイの背後に保管します。', primaryCta: 'クイックスタートを始める', secondaryCta: '連携を設定', badges: ['OpenAI 互換', 'Anthropic 互換', 'ローカル優先', 'フェイルオーバー対応'], cards: [{ title: 'クイックスタート', description: '新規インストールから検証済みのゲートウェイリクエストまで数分で進めます。', cta: 'インストールして実行' }, { title: '連携', description: 'SDK、Cursor、Continue、Cline、Roo Code の設定をコピーできます。', cta: 'ツールを接続' }, { title: 'API リファレンス', description: 'エンドポイント、プロトコル、認証ヘッダー、モデル alias を正しく使います。', cta: 'リファレンスを読む' }], architectureTitle: 'リクエスト経路はシンプル', architectureIntro: 'クライアントに必要なのは base URL と ExoRoute key だけです。ExoRoute は combo target を選び、必要ならプロトコルを変換し、リクエストをローカルに記録します。', flow: [{ label: '利用ツール', description: 'SDK、エディター、CLI、curl が標準 API リクエストを送信します。' }, { label: 'ExoRoute', description: 'gateway key を認証し、combo を解決して、上限付き retry を実行します。' }, { label: 'Providers', description: '設定済みの upstream credential と model が変換後のリクエストを受け取ります。' }], securityTitle: '境界を意識して運用', securityBody: 'ゲートウェイ listener はデフォルトで loopback のみです。リモートアクセスでは reverse proxy で TLS を終端し、loopback 経由で ExoRoute に転送してください。provider credential や EXOROUTE_MASTER_KEY をクライアントツールに置かないでください。' },
  quickstart: { eyebrow: 'クイックスタート', title: '一度インストールして、どこからでもルーティング。', intro: 'ExoRoute process、provider、combo alias、gateway key、検証済みリクエストを一つずつ用意する最小構成です。', steps: [{ title: 'ExoRoute をインストール', body: 'Node.js 18 以降がある場合は npm launcher を使います。対応する Rust release binary を取得し、SHA-256 checksum を検証します。', note: 'npm launcher は Rust binary を起動するだけで、クライアント側で Rust をコンパイルしません。' }, { title: 'ローカル dashboard を開く', body: 'http://127.0.0.1:8686 を開き、初回のパスワード変更を完了してから Providers で upstream credential を追加します。', note: '生成された admin password と EXOROUTE_MASTER_KEY は非公開の ~/.exoroute/.env に保存します。SDK やエディターに貼り付けないでください。' }, { title: 'model alias を作成', body: 'Combos で coding-model のような安定した alias を作り、provider target を一つ以上追加します。決定的な fallback には priority、分散には round-robin を使います。' }, { title: 'gateway key を作成', body: 'API keys を開いて client key を生成し、すぐにコピーします。secret が表示されるのは作成時だけで、provider credential とは別物です。' }], requestTitle: '最初のリクエストを送る', requestBody: '前の手順で作った combo alias を使います。API key は ExoRoute gateway key であり、OpenAI、Anthropic、provider key ではありません。', checklistTitle: 'ツールを接続する前に', checklist: ['GET /v1/models で使う combo alias が返る。', 'ツールが gateway origin を別に要求しない限り、client base URL は /v1 で終わる。', 'Authorization header に ExoRoute gateway key が入っている。', 'model field は未設定の upstream model ID ではなく combo alias を使う。', 'リモート環境では reverse proxy が HTTPS を使い、ExoRoute は loopback に bind されている。'], nextTitle: '次へ: ツールを接続', nextBody: 'SDK とコーディングツールの連携レシピを使い、streaming、Responses、Anthropic Messages、stream continuity が必要なら API リファレンスを確認します。' },
};

const id: DocsOverrides = {
  shell: { documentation: 'Dokumentasi', backToDashboard: 'Kembali ke dashboard', signIn: 'Login admin', menu: 'Navigasi dokumentasi', closeMenu: 'Tutup navigasi', themeLight: 'Gunakan mode terang', themeDark: 'Gunakan mode gelap', localFirst: 'Gateway local-first', publicDocs: 'Dokumentasi publik', copy: 'Salin', copied: 'Tersalin', copyFailed: 'Tidak dapat menyalin' },
  nav: { docs: { label: 'Ringkasan', description: 'Apa yang dilakukan ExoRoute dan hubungan antar komponennya.' }, 'docs-overview': { label: 'Ringkasan', description: 'Apa yang dilakukan ExoRoute dan hubungan antar komponennya.' }, 'docs-quickstart': { label: 'Mulai cepat', description: 'Instal, konfigurasi, dan kirim request pertama.' }, 'docs-integrations': { label: 'Integrasi', description: 'Hubungkan SDK, alat coding, dan client.' }, 'docs-reference': { label: 'Referensi API', description: 'Endpoint, autentikasi, model, dan batasan.' } },
  home: { eyebrow: 'DOKUMENTASI EXOROUTE', title: 'Satu gateway lokal untuk semua model yang Anda gunakan.', intro: 'Rutekan trafik yang kompatibel dengan OpenAI dan Anthropic melalui satu endpoint terkontrol, gabungkan provider dengan fallback, dan simpan kredensial provider di balik gateway Anda sendiri.', primaryCta: 'Mulai panduan cepat', secondaryCta: 'Konfigurasi integrasi', badges: ['Kompatibel dengan OpenAI', 'Kompatibel dengan Anthropic', 'Local-first', 'Siap failover'], cards: [{ title: 'Mulai cepat', description: 'Dari instalasi baru sampai request gateway yang terverifikasi dalam beberapa menit.', cta: 'Instal dan jalankan' }, { title: 'Integrasi', description: 'Salin pengaturan siap pakai untuk SDK, Cursor, Continue, Cline, dan Roo Code.', cta: 'Hubungkan alat' }, { title: 'Referensi API', description: 'Gunakan endpoint, protokol, header autentikasi, dan alias model dengan benar.', cta: 'Baca referensi' }], architectureTitle: 'Alur request tetap sederhana', architectureIntro: 'Client hanya membutuhkan satu base URL dan satu ExoRoute key. ExoRoute memilih combo target, mengubah protokol bila perlu, dan mencatat request secara lokal.', flow: [{ label: 'Alat Anda', description: 'SDK, editor, CLI, atau curl mengirim request API standar.' }, { label: 'ExoRoute', description: 'Memvalidasi gateway key, menyelesaikan combo, dan menjalankan retry yang dibatasi.' }, { label: 'Provider', description: 'Kredensial dan model upstream yang dikonfigurasi menerima request yang sudah diterjemahkan.' }], securityTitle: 'Jaga batas keamanan tetap jelas', securityBody: 'Listener gateway hanya loopback secara default. Untuk akses jarak jauh, akhiri TLS di reverse proxy dan teruskan ke ExoRoute melalui loopback. Jangan pernah menaruh kredensial provider atau EXOROUTE_MASTER_KEY di client tool.' },
  quickstart: { eyebrow: 'MULAI CEPAT', title: 'Instal sekali, rutekan di mana saja.', intro: 'Buat konfigurasi paling kecil yang berguna: satu proses ExoRoute, satu provider, satu combo alias, satu gateway key, dan satu request yang terverifikasi.', steps: [{ title: 'Instal ExoRoute', body: 'Gunakan npm launcher jika tersedia Node.js 18+. Launcher mengunduh Rust release binary yang sesuai dan memverifikasi checksum SHA-256.', note: 'npm launcher menjalankan Rust binary; launcher tidak mengompilasi Rust di mesin client.' }, { title: 'Buka dashboard lokal', body: 'Buka http://127.0.0.1:8686, selesaikan perubahan password pertama, lalu buka Providers dan tambahkan kredensial upstream.', note: 'Password admin dan EXOROUTE_MASTER_KEY yang dibuat disimpan di ~/.exoroute/.env privat. Jangan menempelkannya ke SDK atau editor.' }, { title: 'Buat alias model', body: 'Di Combos, buat alias stabil seperti coding-model dan tambahkan satu atau beberapa provider target. Gunakan priority untuk fallback deterministik atau round-robin untuk distribusi.' }, { title: 'Buat gateway key', body: 'Buka API keys, buat client key, dan segera salin. ExoRoute hanya menampilkan secret saat dibuat; key ini terpisah dari semua kredensial provider.' }], requestTitle: 'Kirim request pertama', requestBody: 'Gunakan combo alias dari langkah sebelumnya. API key adalah ExoRoute gateway key, bukan key OpenAI, Anthropic, atau provider.', checklistTitle: 'Sebelum menghubungkan alat', checklist: ['GET /v1/models mengembalikan combo alias yang akan digunakan.', 'Base URL client berakhir dengan /v1, kecuali alat meminta gateway origin secara terpisah.', 'Header Authorization berisi ExoRoute gateway key.', 'Field model menggunakan combo alias, bukan upstream model ID yang belum dikonfigurasi.', 'Deployment jarak jauh menggunakan HTTPS di reverse proxy dan ExoRoute tetap terikat ke loopback.'], nextTitle: 'Berikutnya: hubungkan alat Anda', nextBody: 'Gunakan resep integrasi untuk SDK dan alat coding, lalu lihat referensi API untuk streaming, Responses, Anthropic Messages, atau stream continuity.' },
};

const ko: DocsOverrides = {
  shell: { documentation: '문서', backToDashboard: '대시보드로 돌아가기', signIn: '관리자 로그인', menu: '문서 탐색', closeMenu: '탐색 닫기', themeLight: '라이트 모드로 전환', themeDark: '다크 모드로 전환', localFirst: '로컬 우선 게이트웨이', publicDocs: '공개 문서', copy: '복사', copied: '복사됨', copyFailed: '복사할 수 없음' },
  nav: { docs: { label: '개요', description: 'ExoRoute의 역할과 구성 요소의 연결 방식.' }, 'docs-overview': { label: '개요', description: 'ExoRoute의 역할과 구성 요소의 연결 방식.' }, 'docs-quickstart': { label: '빠른 시작', description: '설치하고 설정한 뒤 첫 요청 보내기.' }, 'docs-integrations': { label: '통합', description: 'SDK, 코딩 도구, 클라이언트 연결.' }, 'docs-reference': { label: 'API 레퍼런스', description: '엔드포인트, 인증, 모델, 제한 사항.' } },
  home: { eyebrow: 'EXOROUTE 문서', title: '사용하는 모든 모델을 위한 하나의 로컬 게이트웨이.', intro: 'OpenAI 및 Anthropic 호환 트래픽을 하나의 제어된 엔드포인트로 라우팅하고, fallback으로 provider를 조합하며, provider credential을 자체 gateway 뒤에 보관합니다.', primaryCta: '빠른 시작', secondaryCta: '통합 설정', badges: ['OpenAI 호환', 'Anthropic 호환', '로컬 우선', 'Failover 지원'], cards: [{ title: '빠른 시작', description: '새 설치에서 검증된 gateway 요청까지 몇 분 안에 진행합니다.', cta: '설치하고 실행' }, { title: '통합', description: 'SDK, Cursor, Continue, Cline, Roo Code 설정을 복사합니다.', cta: '도구 연결' }, { title: 'API 레퍼런스', description: '엔드포인트, 프로토콜, 인증 헤더, model alias를 올바르게 사용합니다.', cta: '레퍼런스 읽기' }], architectureTitle: '요청 경로는 단순합니다', architectureIntro: 'client에는 base URL과 ExoRoute key 하나씩만 필요합니다. ExoRoute는 combo target을 선택하고 필요하면 protocol을 변환한 뒤 요청을 로컬에 기록합니다.', flow: [{ label: '사용 도구', description: 'SDK, editor, CLI 또는 curl이 표준 API 요청을 보냅니다.' }, { label: 'ExoRoute', description: 'gateway key를 인증하고 combo를 해석하며 제한된 retry를 실행합니다.' }, { label: 'Providers', description: '설정된 upstream credential과 model이 변환된 요청을 받습니다.' }], securityTitle: '경계를 명확하게 유지', securityBody: 'gateway listener는 기본적으로 loopback만 사용합니다. 원격 접근은 reverse proxy에서 TLS를 종료하고 loopback으로 ExoRoute에 전달하세요. provider credential이나 EXOROUTE_MASTER_KEY를 client tool에 넣지 마세요.' },
  quickstart: { eyebrow: '빠른 시작', title: '한 번 설치하고 어디서나 라우팅하세요.', intro: 'ExoRoute process 하나, provider 하나, combo alias 하나, gateway key 하나, 검증된 요청 하나로 가장 작은 유용한 구성을 만듭니다.', steps: [{ title: 'ExoRoute 설치', body: 'Node.js 18 이상이 있으면 npm launcher를 사용하세요. 맞는 Rust release binary를 다운로드하고 SHA-256 checksum을 검증합니다.', note: 'npm launcher는 Rust binary를 실행할 뿐 client 컴퓨터에서 Rust를 컴파일하지 않습니다.' }, { title: '로컬 dashboard 열기', body: 'http://127.0.0.1:8686에 접속해 최초 password 변경을 완료한 뒤 Providers에서 upstream credential을 추가하세요.', note: '생성된 admin password와 EXOROUTE_MASTER_KEY는 비공개 ~/.exoroute/.env에 둡니다. SDK나 editor에 붙여 넣지 마세요.' }, { title: 'model alias 만들기', body: 'Combos에서 coding-model 같은 안정적인 alias를 만들고 provider target을 하나 이상 추가하세요. 결정적 fallback은 priority, 분산은 round-robin을 사용합니다.' }, { title: 'gateway key 만들기', body: 'API keys를 열어 client key를 생성하고 즉시 복사하세요. secret은 생성 시에만 표시되며 provider credential과 별개입니다.' }], requestTitle: '첫 요청 보내기', requestBody: '이전 단계의 combo alias를 사용하세요. API key는 OpenAI, Anthropic 또는 provider key가 아닌 ExoRoute gateway key입니다.', checklistTitle: '도구 연결 전 확인', checklist: ['GET /v1/models가 사용할 combo alias를 반환합니다.', '도구가 gateway origin을 별도로 요구하지 않는 한 client base URL은 /v1로 끝납니다.', 'Authorization header에 ExoRoute gateway key가 들어 있습니다.', 'model field는 설정되지 않은 upstream model ID가 아니라 combo alias를 사용합니다.', '원격 배포는 reverse proxy에서 HTTPS를 사용하고 ExoRoute는 loopback에 bind됩니다.'], nextTitle: '다음: 도구 연결', nextBody: 'SDK와 coding tool용 통합 recipe를 사용하고, streaming, Responses, Anthropic Messages, stream continuity가 필요하면 API 레퍼런스를 확인하세요.' },
};

const de: DocsOverrides = {
  shell: { documentation: 'Dokumentation', backToDashboard: 'Zum Dashboard', signIn: 'Admin-Anmeldung', menu: 'Dokumentationsnavigation', closeMenu: 'Navigation schließen', themeLight: 'Zum hellen Modus wechseln', themeDark: 'Zum dunklen Modus wechseln', localFirst: 'Local-first-Gateway', publicDocs: 'Öffentliche Dokumentation', copy: 'Kopieren', copied: 'Kopiert', copyFailed: 'Kopieren nicht möglich' },
  nav: { docs: { label: 'Übersicht', description: 'Was ExoRoute macht und wie die Komponenten zusammenspielen.' }, 'docs-overview': { label: 'Übersicht', description: 'Was ExoRoute macht und wie die Komponenten zusammenspielen.' }, 'docs-quickstart': { label: 'Schnellstart', description: 'Installieren, konfigurieren und die erste Anfrage senden.' }, 'docs-integrations': { label: 'Integrationen', description: 'SDKs, Coding-Tools und Clients verbinden.' }, 'docs-reference': { label: 'API-Referenz', description: 'Endpunkte, Authentifizierung, Modelle und Grenzen.' } },
  home: { eyebrow: 'EXOROUTE-DOKUMENTATION', title: 'Ein lokales Gateway für jedes Modell, das du nutzt.', intro: 'Leite OpenAI- und Anthropic-kompatiblen Datenverkehr über einen kontrollierten Endpunkt, kombiniere Provider mit Fallbacks und halte Provider-Zugangsdaten hinter deinem eigenen Gateway.', primaryCta: 'Schnellstart beginnen', secondaryCta: 'Integration konfigurieren', badges: ['OpenAI-kompatibel', 'Anthropic-kompatibel', 'Local-first', 'Failover-fähig'], cards: [{ title: 'Schnellstart', description: 'Von einer frischen Installation zur verifizierten Gateway-Anfrage in wenigen Minuten.', cta: 'Installieren und starten' }, { title: 'Integrationen', description: 'Funktionierende Einstellungen für SDKs, Cursor, Continue, Cline und Roo Code kopieren.', cta: 'Tool verbinden' }, { title: 'API-Referenz', description: 'Endpunkte, Protokolle, Auth-Header und Modell-Aliase korrekt verwenden.', cta: 'Referenz lesen' }], architectureTitle: 'Der Anfrageweg bleibt einfach', architectureIntro: 'Dein Client braucht nur eine Base-URL und einen ExoRoute-Key. ExoRoute wählt das konfigurierte Combo-Ziel, konvertiert bei Bedarf Protokolle und protokolliert die Anfrage lokal.', flow: [{ label: 'Dein Tool', description: 'SDK, Editor, CLI oder curl sendet eine standardisierte API-Anfrage.' }, { label: 'ExoRoute', description: 'Authentifiziert den Gateway-Key, löst das Combo auf und nutzt begrenzte Retries.' }, { label: 'Provider', description: 'Konfigurierte Upstream-Zugangsdaten und Modelle empfangen die übersetzte Anfrage.' }], securityTitle: 'Die Grenze bewusst halten', securityBody: 'Der Gateway-Listener ist standardmäßig nur über Loopback erreichbar. Für Fernzugriff TLS am Reverse Proxy beenden und über Loopback an ExoRoute weiterleiten. Provider-Zugangsdaten und EXOROUTE_MASTER_KEY gehören niemals in ein Client-Tool.' },
  quickstart: { eyebrow: 'SCHNELLSTART', title: 'Einmal installieren, überall routen.', intro: 'Erstelle die kleinste sinnvolle Konfiguration: einen ExoRoute-Prozess, einen Provider, ein Combo-Alias, einen Gateway-Key und eine verifizierte Anfrage.', steps: [{ title: 'ExoRoute installieren', body: 'Verwende den npm-Launcher, wenn Node.js 18+ verfügbar ist. Er lädt das passende Rust-Release-Binary herunter und prüft die SHA-256-Prüfsumme.', note: 'Der npm-Launcher startet das Rust-Binary und kompiliert Rust nicht auf dem Client-Rechner.' }, { title: 'Lokales Dashboard öffnen', body: 'Öffne http://127.0.0.1:8686, schließe die erste Passwortänderung ab und füge unter Providers ein Upstream-Credential hinzu.', note: 'Das erzeugte Admin-Passwort und EXOROUTE_MASTER_KEY gehören in die private ~/.exoroute/.env. Nicht in SDKs oder Editoren einfügen.' }, { title: 'Modell-Alias erstellen', body: 'Erstelle unter Combos ein stabiles Alias wie coding-model und füge ein oder mehrere Provider-Ziele hinzu. Priority bietet deterministisches Fallback, Round-Robin verteilt Anfragen.' }, { title: 'Gateway-Key erstellen', body: 'Öffne API keys, erstelle einen Client-Key und kopiere ihn sofort. ExoRoute zeigt das Secret nur bei der Erstellung; es ist von allen Provider-Credentials getrennt.' }], requestTitle: 'Erste Anfrage senden', requestBody: 'Verwende das Combo-Alias aus dem vorherigen Schritt. Der API-Key ist ein ExoRoute-Gateway-Key, kein OpenAI-, Anthropic- oder Provider-Key.', checklistTitle: 'Vor dem Verbinden eines Tools', checklist: ['GET /v1/models liefert das gewünschte Combo-Alias.', 'Die Client-Base-URL endet mit /v1, außer das Tool verlangt den Gateway-Origin separat.', 'Der Authorization-Header enthält den ExoRoute-Gateway-Key.', 'Das model-Feld verwendet das Combo-Alias, nicht eine unkonfigurierte Upstream-Modell-ID.', 'Remote-Deployments verwenden HTTPS am Reverse Proxy und ExoRoute bleibt an Loopback gebunden.'], nextTitle: 'Als Nächstes: Tool verbinden', nextBody: 'Nutze die Integrationsrezepte für SDKs und Coding-Tools. Für Streaming, Responses, Anthropic Messages oder Stream Continuity siehe die API-Referenz.' },
};

const fr: DocsOverrides = {
  shell: { documentation: 'Documentation', backToDashboard: 'Retour au tableau de bord', signIn: 'Connexion administrateur', menu: 'Navigation de la documentation', closeMenu: 'Fermer la navigation', themeLight: 'Passer au mode clair', themeDark: 'Passer au mode sombre', localFirst: 'Passerelle local-first', publicDocs: 'Documentation publique', copy: 'Copier', copied: 'Copié', copyFailed: 'Impossible de copier' },
  nav: { docs: { label: 'Vue d’ensemble', description: 'Rôle d’ExoRoute et liens entre ses composants.' }, 'docs-overview': { label: 'Vue d’ensemble', description: 'Rôle d’ExoRoute et liens entre ses composants.' }, 'docs-quickstart': { label: 'Démarrage rapide', description: 'Installer, configurer et envoyer la première requête.' }, 'docs-integrations': { label: 'Intégrations', description: 'Connecter SDK, outils de code et clients.' }, 'docs-reference': { label: 'Référence API', description: 'Endpoints, authentification, modèles et limites.' } },
  home: { eyebrow: 'DOCUMENTATION EXOROUTE', title: 'Une passerelle locale pour tous les modèles que vous utilisez.', intro: 'Acheminez le trafic compatible OpenAI et Anthropic par un endpoint contrôlé, combinez les fournisseurs avec des fallbacks et gardez leurs identifiants derrière votre propre passerelle.', primaryCta: 'Commencer le démarrage rapide', secondaryCta: 'Configurer une intégration', badges: ['Compatible OpenAI', 'Compatible Anthropic', 'Local-first', 'Prêt pour le failover'], cards: [{ title: 'Démarrage rapide', description: 'Passez d’une installation neuve à une requête de passerelle vérifiée en quelques minutes.', cta: 'Installer et exécuter' }, { title: 'Intégrations', description: 'Copiez les réglages pour les SDK, Cursor, Continue, Cline et Roo Code.', cta: 'Connecter un outil' }, { title: 'Référence API', description: 'Utilisez correctement endpoints, protocoles, en-têtes d’authentification et alias de modèles.', cta: 'Lire la référence' }], architectureTitle: 'Le trajet de la requête reste simple', architectureIntro: 'Votre client n’a besoin que d’une base URL et d’une clé ExoRoute. ExoRoute sélectionne la cible du combo, convertit les protocoles si nécessaire et enregistre la requête localement.', flow: [{ label: 'Votre outil', description: 'SDK, éditeur, CLI ou curl envoie une requête API standard.' }, { label: 'ExoRoute', description: 'Authentifie la gateway key, résout le combo et applique des retries bornés.' }, { label: 'Fournisseurs', description: 'Les identifiants et modèles upstream configurés reçoivent la requête traduite.' }], securityTitle: 'Conserver une frontière claire', securityBody: 'Le listener de la passerelle utilise loopback par défaut. Pour un accès distant, terminez TLS sur un reverse proxy et transférez vers ExoRoute via loopback. Ne placez jamais les identifiants provider ou EXOROUTE_MASTER_KEY dans un outil client.' },
  quickstart: { eyebrow: 'DÉMARRAGE RAPIDE', title: 'Installez une fois, routez partout.', intro: 'Créez la configuration utile minimale : un processus ExoRoute, un fournisseur, un alias combo, une gateway key et une requête vérifiée.', steps: [{ title: 'Installer ExoRoute', body: 'Utilisez le npm launcher avec Node.js 18+. Il télécharge le binaire Rust adapté et vérifie son checksum SHA-256.', note: 'Le npm launcher démarre le binaire Rust ; il ne compile pas Rust sur la machine cliente.' }, { title: 'Ouvrir le dashboard local', body: 'Ouvrez http://127.0.0.1:8686, terminez le changement de mot de passe initial, puis ajoutez un credential upstream dans Providers.', note: 'Le mot de passe admin et EXOROUTE_MASTER_KEY sont dans le fichier privé ~/.exoroute/.env. Ne les collez pas dans un SDK ou un éditeur.' }, { title: 'Créer un alias de modèle', body: 'Dans Combos, créez un alias stable comme coding-model et ajoutez une ou plusieurs cibles provider. Utilisez priority pour un fallback déterministe ou round-robin pour répartir le trafic.' }, { title: 'Créer une gateway key', body: 'Ouvrez API keys, générez une clé client et copiez-la immédiatement. ExoRoute n’affiche le secret qu’à la création ; cette clé est séparée de tous les credentials provider.' }], requestTitle: 'Envoyer la première requête', requestBody: 'Utilisez l’alias combo de l’étape précédente. L’API key est une gateway key ExoRoute, pas une clé OpenAI, Anthropic ou provider.', checklistTitle: 'Avant de connecter un outil', checklist: ['GET /v1/models renvoie l’alias combo prévu.', 'La base URL du client se termine par /v1, sauf si l’outil demande séparément l’origine de la passerelle.', 'L’en-tête Authorization contient la gateway key ExoRoute.', 'Le champ model utilise l’alias combo, pas un model ID upstream non configuré.', 'Les déploiements distants utilisent HTTPS sur le reverse proxy et ExoRoute reste lié à loopback.'], nextTitle: 'Ensuite : connecter votre outil', nextBody: 'Utilisez les recettes d’intégration pour les SDK et outils de code ; consultez la référence API pour le streaming, Responses, Anthropic Messages ou stream continuity.' },
};

const hi: DocsOverrides = {
  shell: { documentation: 'दस्तावेज़', backToDashboard: 'डैशबोर्ड पर लौटें', signIn: 'एडमिन साइन इन', menu: 'दस्तावेज़ नेविगेशन', closeMenu: 'नेविगेशन बंद करें', themeLight: 'लाइट मोड पर जाएँ', themeDark: 'डार्क मोड पर जाएँ', localFirst: 'लोकल-फर्स्ट गेटवे', publicDocs: 'सार्वजनिक दस्तावेज़', copy: 'कॉपी करें', copied: 'कॉपी हो गया', copyFailed: 'कॉपी नहीं हो सका' },
  nav: { docs: { label: 'अवलोकन', description: 'ExoRoute क्या करता है और इसके हिस्से कैसे जुड़े हैं।' }, 'docs-overview': { label: 'अवलोकन', description: 'ExoRoute क्या करता है और इसके हिस्से कैसे जुड़े हैं।' }, 'docs-quickstart': { label: 'त्वरित शुरुआत', description: 'इंस्टॉल करें, कॉन्फ़िगर करें और पहला अनुरोध भेजें।' }, 'docs-integrations': { label: 'इंटीग्रेशन', description: 'SDK, coding tools और clients को जोड़ें।' }, 'docs-reference': { label: 'API संदर्भ', description: 'Endpoints, authentication, models और limits।' } },
  home: { eyebrow: 'EXOROUTE दस्तावेज़', title: 'आपके हर model के लिए एक local gateway।', intro: 'OpenAI और Anthropic-compatible traffic को एक नियंत्रित endpoint से route करें, fallbacks के साथ providers मिलाएँ और provider credentials को अपने gateway के पीछे रखें।', primaryCta: 'त्वरित शुरुआत करें', secondaryCta: 'इंटीग्रेशन कॉन्फ़िगर करें', badges: ['OpenAI-compatible', 'Anthropic-compatible', 'Local-first', 'Failover तैयार'], cards: [{ title: 'त्वरित शुरुआत', description: 'नई installation से verified gateway request तक कुछ मिनटों में पहुँचें।', cta: 'इंस्टॉल और रन करें' }, { title: 'इंटीग्रेशन', description: 'SDK, Cursor, Continue, Cline और Roo Code की settings कॉपी करें।', cta: 'टूल जोड़ें' }, { title: 'API संदर्भ', description: 'Endpoints, protocols, auth headers और model aliases का सही उपयोग करें।', cta: 'संदर्भ पढ़ें' }], architectureTitle: 'Request path सरल रहता है', architectureIntro: 'आपके client को केवल एक base URL और एक ExoRoute key चाहिए। ExoRoute combo target चुनता है, आवश्यकता पर protocol बदलता है और request को local रूप से record करता है।', flow: [{ label: 'आपका tool', description: 'SDK, editor, CLI या curl standard API request भेजता है।' }, { label: 'ExoRoute', description: 'Gateway key authenticate करता है, combo resolve करता है और सीमित retries लागू करता है।' }, { label: 'Providers', description: 'Configured upstream credentials और models translated request प्राप्त करते हैं।' }], securityTitle: 'Security boundary स्पष्ट रखें', securityBody: 'Gateway listener default रूप से केवल loopback पर होता है। Remote access के लिए reverse proxy पर TLS terminate करें और loopback के माध्यम से ExoRoute को forward करें। Provider credentials या EXOROUTE_MASTER_KEY को client tool में कभी न रखें।' },
  quickstart: { eyebrow: 'त्वरित शुरुआत', title: 'एक बार इंस्टॉल करें, हर जगह route करें।', intro: 'एक ExoRoute process, एक provider, एक combo alias, एक gateway key और एक verified request से सबसे छोटा उपयोगी setup बनाएँ।', steps: [{ title: 'ExoRoute इंस्टॉल करें', body: 'Node.js 18+ उपलब्ध होने पर npm launcher का उपयोग करें। यह सही Rust release binary डाउनलोड करके SHA-256 checksum verify करता है।', note: 'npm launcher Rust binary चलाता है; client machine पर Rust compile नहीं करता।' }, { title: 'Local dashboard खोलें', body: 'http://127.0.0.1:8686 खोलें, पहली password change पूरी करें, फिर Providers में upstream credential जोड़ें।', note: 'Generated admin password और EXOROUTE_MASTER_KEY private ~/.exoroute/.env में रखें। इन्हें SDK या editor में paste न करें।' }, { title: 'Model alias बनाएँ', body: 'Combos में coding-model जैसा stable alias बनाएँ और एक या अधिक provider targets जोड़ें। Deterministic fallback के लिए priority और distribution के लिए round-robin चुनें।' }, { title: 'Gateway key बनाएँ', body: 'API keys खोलें, client key generate करें और तुरंत copy करें। Secret केवल creation के समय दिखता है और provider credential से अलग है।' }], requestTitle: 'पहला request भेजें', requestBody: 'पिछले चरण का combo alias इस्तेमाल करें। API key ExoRoute gateway key है, OpenAI, Anthropic या provider key नहीं।', checklistTitle: 'Tool connect करने से पहले', checklist: ['GET /v1/models आपके उपयोग वाला combo alias लौटाता है।', 'जब तक tool gateway origin अलग से न माँगे, client base URL /v1 पर समाप्त होता है।', 'Authorization header में ExoRoute gateway key है।', 'model field combo alias इस्तेमाल करता है, unconfigured upstream model ID नहीं।', 'Remote deployment में reverse proxy पर HTTPS हो और ExoRoute loopback से bound रहे।'], nextTitle: 'अगला: अपना tool जोड़ें', nextBody: 'SDK और coding tools के integration recipes उपयोग करें; streaming, Responses, Anthropic Messages या stream continuity के लिए API reference देखें।' },
};

const ar: DocsOverrides = {
  shell: { documentation: 'الوثائق', backToDashboard: 'العودة إلى لوحة التحكم', signIn: 'تسجيل دخول المسؤول', menu: 'تصفح الوثائق', closeMenu: 'إغلاق التصفح', themeLight: 'التبديل إلى الوضع الفاتح', themeDark: 'التبديل إلى الوضع الداكن', localFirst: 'بوابة محلية أولاً', publicDocs: 'الوثائق العامة', copy: 'نسخ', copied: 'تم النسخ', copyFailed: 'تعذر النسخ' },
  nav: { docs: { label: 'نظرة عامة', description: 'ما الذي يفعله ExoRoute وكيف تتصل مكوناته.' }, 'docs-overview': { label: 'نظرة عامة', description: 'ما الذي يفعله ExoRoute وكيف تتصل مكوناته.' }, 'docs-quickstart': { label: 'بدء سريع', description: 'ثبّت الخدمة واضبطها وأرسل أول طلب.' }, 'docs-integrations': { label: 'التكاملات', description: 'اربط SDK وأدوات البرمجة والعملاء.' }, 'docs-reference': { label: 'مرجع API', description: 'نقاط النهاية والمصادقة والنماذج والحدود.' } },
  home: { eyebrow: 'وثائق EXOROUTE', title: 'بوابة محلية واحدة لكل النماذج التي تستخدمها.', intro: 'مرّر الحركة المتوافقة مع OpenAI وAnthropic عبر نقطة نهاية واحدة محكومة، واجمع المزودين مع fallback، وأبقِ بيانات اعتماد المزود خلف بوابتك الخاصة.', primaryCta: 'ابدأ البدء السريع', secondaryCta: 'اضبط تكاملاً', badges: ['متوافق مع OpenAI', 'متوافق مع Anthropic', 'محلي أولاً', 'جاهز للتحويل الاحتياطي'], cards: [{ title: 'بدء سريع', description: 'انتقل من تثبيت جديد إلى طلب بوابة تم التحقق منه خلال دقائق.', cta: 'ثبّت وشغّل' }, { title: 'التكاملات', description: 'انسخ إعدادات SDK وCursor وContinue وCline وRoo Code.', cta: 'اربط أداة' }, { title: 'مرجع API', description: 'استخدم نقاط النهاية والبروتوكولات وعناوين المصادقة وأسماء النماذج بشكل صحيح.', cta: 'اقرأ المرجع' }], architectureTitle: 'مسار الطلب بسيط', architectureIntro: 'يحتاج العميل إلى base URL واحد ومفتاح ExoRoute واحد فقط. يختار ExoRoute هدف combo، ويحوّل البروتوكول عند الحاجة، ويسجل الطلب محلياً.', flow: [{ label: 'أداتك', description: 'يرسل SDK أو المحرر أو CLI أو curl طلب API قياسياً.' }, { label: 'ExoRoute', description: 'يتحقق من gateway key، ويحل combo، ويطبق retries محدودة.' }, { label: 'المزودون', description: 'تستقبل بيانات الاعتماد والنماذج upstream المهيأة الطلب المترجم.' }], securityTitle: 'حافظ على حدود واضحة', securityBody: 'يستمع gateway إلى loopback فقط افتراضياً. للوصول البعيد، أنهِ TLS عند reverse proxy ومرّر الطلب إلى ExoRoute عبر loopback. لا تضع بيانات اعتماد المزود أو EXOROUTE_MASTER_KEY في أداة العميل.' },
  quickstart: { eyebrow: 'بدء سريع', title: 'ثبّت مرة واحدة ووجّه الطلبات في كل مكان.', intro: 'أنشئ أصغر إعداد مفيد: عملية ExoRoute واحدة، ومزود واحد، وcombo alias واحد، ومفتاح gateway واحد، وطلب تم التحقق منه.', steps: [{ title: 'تثبيت ExoRoute', body: 'استخدم npm launcher عند توفر Node.js 18+. ينزّل Rust release binary المطابق ويتحقق من SHA-256 checksum.', note: 'يشغّل npm launcher Rust binary ولا يترجم Rust على جهاز العميل.' }, { title: 'فتح dashboard المحلي', body: 'افتح http://127.0.0.1:8686، وأكمل تغيير كلمة المرور الأول، ثم افتح Providers وأضف بيانات اعتماد upstream.', note: 'توضع كلمة مرور المسؤول وEXOROUTE_MASTER_KEY في ~/.exoroute/.env الخاص. لا تلصقهما في SDK أو محرر.' }, { title: 'إنشاء model alias', body: 'في Combos، أنشئ alias ثابتاً مثل coding-model وأضف هدف provider واحداً أو أكثر. استخدم priority للـ fallback المحدد أو round-robin للتوزيع.' }, { title: 'إنشاء gateway key', body: 'افتح API keys وأنشئ client key وانسخه فوراً. يعرض ExoRoute السر عند الإنشاء فقط، وهذا المفتاح منفصل عن كل بيانات اعتماد provider.' }], requestTitle: 'إرسال أول طلب', requestBody: 'استخدم combo alias من الخطوة السابقة. API key هو ExoRoute gateway key وليس مفتاح OpenAI أو Anthropic أو provider.', checklistTitle: 'قبل ربط أداة', checklist: ['يعيد GET /v1/models combo alias الذي تخطط لاستخدامه.', 'ينتهي client base URL بـ /v1 ما لم تطلب الأداة gateway origin منفصلاً.', 'يحتوي Authorization header على ExoRoute gateway key.', 'يستخدم model field combo alias وليس upstream model ID غير المهيأ.', 'تستخدم عمليات النشر البعيدة HTTPS عند reverse proxy ويبقى ExoRoute مربوطاً بـ loopback.'], nextTitle: 'التالي: اربط أداتك', nextBody: 'استخدم وصفات التكامل لـ SDK وأدوات البرمجة، ثم راجع API reference عند الحاجة إلى streaming أو Responses أو Anthropic Messages أو stream continuity.' },
};

const overrides: Partial<Record<Locale, DocsOverrides>> = { zh, es, pt, ja, id, ko, de, fr, hi, ar };

const sectionOverrides: Partial<Record<Locale, DocsOverrides>> = { ...integrationsOverridesA, ...integrationsOverridesB };

type FieldTextMap = Partial<Record<Locale, Record<string, string>>>;

const fieldLabels: FieldTextMap = {
  vi: {
    Package: 'Gói',
    'API provider': 'Nhà cung cấp API',
    'Model ID': 'ID model',
    'OpenAI-compatible base URL': 'Base URL tương thích OpenAI',
    'Anthropic SDK base URL': 'Base URL Anthropic SDK',
    'Anthropic raw HTTP path': 'Đường dẫn HTTP raw Anthropic',
  },
  zh: {
    'Base URL': '基础 URL',
    'API key': 'API 密钥',
    Model: '模型',
    Header: '请求头',
    Package: '软件包',
    Provider: '提供商',
    'API provider': 'API 提供商',
    'Model ID': '模型 ID',
    'OpenAI-compatible base URL': 'OpenAI 兼容 base URL',
    'Anthropic SDK base URL': 'Anthropic SDK base URL',
    'Anthropic raw HTTP path': 'Anthropic raw HTTP 路径',
  },
  es: {
    'Base URL': 'URL base',
    'API key': 'Clave API',
    Model: 'Modelo',
    Header: 'Cabecera',
    Package: 'Paquete',
    Provider: 'Proveedor',
    'API provider': 'Proveedor de API',
    'Model ID': 'ID del modelo',
    'OpenAI-compatible base URL': 'Base URL compatible con OpenAI',
    'Anthropic SDK base URL': 'Base URL del SDK de Anthropic',
    'Anthropic raw HTTP path': 'Ruta HTTP raw de Anthropic',
  },
  pt: {
    'Base URL': 'URL base',
    'API key': 'Chave de API',
    Model: 'Modelo',
    Header: 'Cabeçalho',
    Package: 'Pacote',
    Provider: 'Provedor',
    'API provider': 'Provedor de API',
    'Model ID': 'ID do modelo',
    'OpenAI-compatible base URL': 'Base URL compatível com OpenAI',
    'Anthropic SDK base URL': 'Base URL do SDK Anthropic',
    'Anthropic raw HTTP path': 'Caminho HTTP raw Anthropic',
  },
  ja: {
    'Base URL': 'ベース URL',
    'API key': 'API キー',
    Model: 'モデル',
    Header: 'ヘッダー',
    Package: 'パッケージ',
    Provider: 'プロバイダー',
    'API provider': 'API プロバイダー',
    'Model ID': 'モデル ID',
    'OpenAI-compatible base URL': 'OpenAI 互換 base URL',
    'Anthropic SDK base URL': 'Anthropic SDK base URL',
    'Anthropic raw HTTP path': 'Anthropic raw HTTP パス',
  },
  id: {
    'Base URL': 'Base URL',
    'API key': 'Kunci API',
    Model: 'Model',
    Header: 'Header',
    Package: 'Paket',
    Provider: 'Penyedia',
    'API provider': 'Penyedia API',
    'Model ID': 'ID model',
    'OpenAI-compatible base URL': 'Base URL kompatibel OpenAI',
    'Anthropic SDK base URL': 'Base URL Anthropic SDK',
    'Anthropic raw HTTP path': 'Path HTTP raw Anthropic',
  },
  ko: {
    'Base URL': '기본 URL',
    'API key': 'API 키',
    Model: '모델',
    Header: '헤더',
    Package: '패키지',
    Provider: '제공자',
    'API provider': 'API 제공자',
    'Model ID': '모델 ID',
    'OpenAI-compatible base URL': 'OpenAI 호환 base URL',
    'Anthropic SDK base URL': 'Anthropic SDK base URL',
    'Anthropic raw HTTP path': 'Anthropic raw HTTP 경로',
  },
  de: {
    'Base URL': 'Base-URL',
    'API key': 'API-Key',
    Model: 'Modell',
    Header: 'Header',
    Package: 'Paket',
    Provider: 'Provider',
    'API provider': 'API-Anbieter',
    'Model ID': 'Modell-ID',
    'OpenAI-compatible base URL': 'OpenAI-kompatible Base-URL',
    'Anthropic SDK base URL': 'Anthropic-SDK-Base-URL',
    'Anthropic raw HTTP path': 'Anthropic-Raw-HTTP-Pfad',
  },
  fr: {
    'Base URL': 'URL de base',
    'API key': 'Clé API',
    Model: 'Modèle',
    Header: 'En-tête',
    Package: 'Paquet',
    Provider: 'Fournisseur',
    'API provider': 'Fournisseur API',
    'Model ID': 'ID du modèle',
    'OpenAI-compatible base URL': 'Base URL compatible OpenAI',
    'Anthropic SDK base URL': 'Base URL du SDK Anthropic',
    'Anthropic raw HTTP path': 'Chemin HTTP raw Anthropic',
  },
  hi: {
    'Base URL': 'बेस URL',
    'API key': 'API कुंजी',
    Model: 'मॉडल',
    Header: 'हेडर',
    Package: 'पैकेज',
    Provider: 'Provider',
    'API provider': 'API provider',
    'Model ID': 'Model ID',
    'OpenAI-compatible base URL': 'OpenAI-compatible base URL',
    'Anthropic SDK base URL': 'Anthropic SDK base URL',
    'Anthropic raw HTTP path': 'Anthropic raw HTTP path',
  },
  ar: {
    'Base URL': 'عنوان URL الأساسي',
    'API key': 'مفتاح API',
    Model: 'النموذج',
    Header: 'الترويسة',
    Package: 'الحزمة',
    Provider: 'المزوّد',
    'API provider': 'مزود API',
    'Model ID': 'معرّف النموذج',
    'OpenAI-compatible base URL': 'عنوان OpenAI المتوافق',
    'Anthropic SDK base URL': 'عنوان Anthropic SDK',
    'Anthropic raw HTTP path': 'مسار Anthropic HTTP الخام',
  },
};

const fieldValues: FieldTextMap = {
  vi: {
    'Your combo alias, for example coding-model': 'Combo alias của bạn, ví dụ coding-model',
    'Your combo alias': 'Combo alias của bạn',
    'Your ExoRoute gateway key': 'ExoRoute gateway key của bạn',
    'The key generated under Dashboard → API keys': 'Key tạo tại Dashboard → API keys',
    'A combo alias returned by GET /v1/models': 'Combo alias trả về từ GET /v1/models',
  },
  zh: {
    'Your combo alias, for example coding-model': '你的 combo alias，例如 coding-model',
    'Your combo alias': '你的 combo alias',
    'Your ExoRoute gateway key': '你的 ExoRoute gateway key',
    'The key generated under Dashboard → API keys': '在 Dashboard → API keys 中生成的 key',
    'A combo alias returned by GET /v1/models': 'GET /v1/models 返回的 combo alias',
  },
  es: {
    'Your combo alias, for example coding-model': 'Tu alias combo, por ejemplo coding-model',
    'Your combo alias': 'Tu alias combo',
    'Your ExoRoute gateway key': 'Tu gateway key de ExoRoute',
    'The key generated under Dashboard → API keys': 'La clave creada en Dashboard → API keys',
    'A combo alias returned by GET /v1/models': 'Un alias combo devuelto por GET /v1/models',
  },
  pt: {
    'Your combo alias, for example coding-model': 'Seu alias combo, por exemplo coding-model',
    'Your combo alias': 'Seu alias combo',
    'Your ExoRoute gateway key': 'Sua gateway key do ExoRoute',
    'The key generated under Dashboard → API keys': 'A chave criada em Dashboard → API keys',
    'A combo alias returned by GET /v1/models': 'Um alias combo retornado por GET /v1/models',
  },
  ja: {
    'Your combo alias, for example coding-model': 'あなたの combo alias（例: coding-model）',
    'Your combo alias': 'あなたの combo alias',
    'Your ExoRoute gateway key': 'あなたの ExoRoute gateway key',
    'The key generated under Dashboard → API keys': 'Dashboard → API keys で生成した key',
    'A combo alias returned by GET /v1/models': 'GET /v1/models が返す combo alias',
  },
  id: {
    'Your combo alias, for example coding-model': 'Combo alias Anda, misalnya coding-model',
    'Your combo alias': 'Combo alias Anda',
    'Your ExoRoute gateway key': 'Gateway key ExoRoute Anda',
    'The key generated under Dashboard → API keys': 'Key yang dibuat di Dashboard → API keys',
    'A combo alias returned by GET /v1/models': 'Combo alias dari GET /v1/models',
  },
  ko: {
    'Your combo alias, for example coding-model': '사용자의 combo alias, 예: coding-model',
    'Your combo alias': '사용자의 combo alias',
    'Your ExoRoute gateway key': '사용자의 ExoRoute gateway key',
    'The key generated under Dashboard → API keys': 'Dashboard → API keys에서 생성한 key',
    'A combo alias returned by GET /v1/models': 'GET /v1/models가 반환한 combo alias',
  },
  de: {
    'Your combo alias, for example coding-model': 'Dein Combo-Alias, zum Beispiel coding-model',
    'Your combo alias': 'Dein Combo-Alias',
    'Your ExoRoute gateway key': 'Dein ExoRoute-Gateway-Key',
    'The key generated under Dashboard → API keys': 'Der unter Dashboard → API keys erzeugte Key',
    'A combo alias returned by GET /v1/models': 'Ein von GET /v1/models geliefertes Combo-Alias',
  },
  fr: {
    'Your combo alias, for example coding-model': 'Votre alias combo, par exemple coding-model',
    'Your combo alias': 'Votre alias combo',
    'Your ExoRoute gateway key': 'Votre gateway key ExoRoute',
    'The key generated under Dashboard → API keys': 'La clé créée dans Dashboard → API keys',
    'A combo alias returned by GET /v1/models': 'Un alias combo renvoyé par GET /v1/models',
  },
  hi: {
    'Your combo alias, for example coding-model': 'आपका combo alias, जैसे coding-model',
    'Your combo alias': 'आपका combo alias',
    'Your ExoRoute gateway key': 'आपकी ExoRoute gateway key',
    'The key generated under Dashboard → API keys': 'Dashboard → API keys में बनाई गई key',
    'A combo alias returned by GET /v1/models': 'GET /v1/models से मिला combo alias',
  },
  ar: {
    'Your combo alias, for example coding-model': 'combo alias الخاص بك، مثل coding-model',
    'Your combo alias': 'combo alias الخاص بك',
    'Your ExoRoute gateway key': 'ExoRoute gateway key الخاصة بك',
    'The key generated under Dashboard → API keys': 'المفتاح المنشأ من Dashboard → API keys',
    'A combo alias returned by GET /v1/models': 'combo alias الذي يعيده GET /v1/models',
  },
};

type CodeLabelMap = Partial<Record<Locale, { authCode?: string; modelCode?: string }>>;

const codeLabels: CodeLabelMap = {
  vi: { authCode: 'Header bắt buộc cho request', modelCode: 'Khám phá tên đang bật bằng curl' },
  zh: { authCode: '请求必需标头', modelCode: '用 curl 发现已启用的名称' },
  es: { authCode: 'Encabezados requeridos', modelCode: 'Descubrir nombres habilitados con curl' },
  pt: { authCode: 'Cabeçalhos obrigatórios', modelCode: 'Descobrir nomes ativados com curl' },
  ja: { authCode: '必要なリクエストヘッダー', modelCode: 'curl で有効な名前を確認' },
  id: { authCode: 'Header wajib request', modelCode: 'Temukan nama aktif dengan curl' },
  ko: { authCode: '필수 요청 헤더', modelCode: 'curl 로 활성화된 이름 확인' },
  de: { authCode: 'Erforderliche Request-Header', modelCode: 'Aktivierte Namen mit curl entdecken' },
  fr: { authCode: 'En-têtes requis', modelCode: 'Découvrir les noms activés avec curl' },
  hi: { authCode: 'आवश्यक अनुरोध हेडर', modelCode: 'curl से सक्षम नाम खोजें' },
  ar: { authCode: 'ترويسات الطلب المطلوبة', modelCode: 'اكتشاف الأسماء المفعّلة باستخدام curl' },
};

function localizeCodeLabels(copy: DocsCopy, locale: Locale): DocsCopy {
  const labels = codeLabels[locale];
  if (!labels) return copy;
  return {
    ...copy,
    reference: {
      ...copy.reference,
      authCode: labels.authCode ? { ...copy.reference.authCode, label: labels.authCode } : copy.reference.authCode,
      modelCode: labels.modelCode ? { ...copy.reference.modelCode, label: labels.modelCode } : copy.reference.modelCode,
    },
  };
}

function localizeIntegrationFields(copy: DocsCopy, locale: Locale): DocsCopy {
  const labels = fieldLabels[locale];
  const values = fieldValues[locale];
  if (!labels && !values) return copy;

  const localizeField = (field: { label: string; value: string }) => ({
    ...field,
    label: labels?.[field.label] ?? field.label,
    value: values?.[field.value] ?? field.value,
  });

  return {
    ...copy,
    integrations: {
      ...copy.integrations,
      connectionFields: copy.integrations.connectionFields.map(localizeField),
      guides: copy.integrations.guides.map((guide) => ({
        ...guide,
        fields: guide.fields.map(localizeField),
      })),
    },
  };
}

export function localizeDocsCopy(base: DocsCopy, locale: Locale): DocsCopy {
  let localized = base;
  const pageOverride = overrides[locale];
  if (pageOverride) localized = mergeDocsCopy(localized, pageOverride);
  const sectionOverride = sectionOverrides[locale];
  if (sectionOverride) localized = mergeDocsCopy(localized, sectionOverride);
  return localizeCodeLabels(localizeIntegrationFields(localized, locale), locale);
}
