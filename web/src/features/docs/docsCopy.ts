import type { Locale } from '../../lib/i18n';
import type { DocsPage } from '../../lib/navigation/navigation';
import { localizeDocsCopy } from './docsTranslations';
import { gatewayOrigin } from '../../lib/format';
import { defaultGatewayAddress } from '../../lib/navigation/app-router';

export interface DocsCodeSample {
  label: string;
  language: string;
  code: string;
}

export interface DocsStep {
  number: string;
  title: string;
  body: string;
  code?: DocsCodeSample;
  note?: string;
}

export interface IntegrationGuide {
  id: string;
  title: string;
  badge: string;
  summary: string;
  fields: Array<{ label: string; value: string }>;
  steps: string[];
  code?: DocsCodeSample;
  note?: string;
}

export interface DocsCopy {
  shell: {
    documentation: string;
    backToDashboard: string;
    signIn: string;
    menu: string;
    closeMenu: string;
    themeLight: string;
    themeDark: string;
    localFirst: string;
    publicDocs: string;
    copy: string;
    copied: string;
    copyFailed: string;
  };
  nav: Record<DocsPage, { label: string; description: string }>;
  home: {
    eyebrow: string;
    title: string;
    intro: string;
    primaryCta: string;
    secondaryCta: string;
    badges: string[];
    cards: Array<{ page: DocsPage; title: string; description: string; cta: string }>;
    architectureTitle: string;
    architectureIntro: string;
    flow: Array<{ label: string; description: string }>;
    securityTitle: string;
    securityBody: string;
  };
  quickstart: {
    eyebrow: string;
    title: string;
    intro: string;
    steps: DocsStep[];
    requestTitle: string;
    requestBody: string;
    request: DocsCodeSample;
    powershell: DocsCodeSample;
    checklistTitle: string;
    checklist: string[];
    nextTitle: string;
    nextBody: string;
  };
  integrations: {
    eyebrow: string;
    title: string;
    intro: string;
    connectionTitle: string;
    connectionBody: string;
    connectionFields: Array<{ label: string; value: string }>;
    compatibilityNote: string;
    guides: IntegrationGuide[];
    troubleshootingTitle: string;
    troubleshooting: Array<{ title: string; body: string }>;
  };
  reference: {
    eyebrow: string;
    title: string;
    intro: string;
    endpointTitle: string;
    endpointHeaders: string[];
    endpoints: Array<{ method: string; path: string; protocol: string; description: string }>;
    authTitle: string;
    authBody: string;
    authCode: DocsCodeSample;
    modelTitle: string;
    modelBody: string;
    modelCode: DocsCodeSample;
    environmentTitle: string;
    environmentBody: string;
    environmentHeaders: string[];
    environmentRows: Array<{ name: string; value: string; description: string }>;
    safetyTitle: string;
    safetyItems: string[];
  };
}

const english: DocsCopy = {
  shell: {
    documentation: 'Documentation',
    backToDashboard: 'Back to dashboard',
    signIn: 'Admin sign in',
    menu: 'Documentation navigation',
    closeMenu: 'Close documentation navigation',
    themeLight: 'Switch to light mode',
    themeDark: 'Switch to dark mode',
    localFirst: 'Local-first gateway',
    publicDocs: 'Public documentation',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Could not copy',
  },
  nav: {
    docs: { label: 'Overview', description: 'What ExoRoute does and how the pieces fit.' },
    'docs-overview': { label: 'Overview', description: 'What ExoRoute does and how the pieces fit.' },
    'docs-quickstart': { label: 'Quickstart', description: 'Install, configure, and send your first request.' },
    'docs-integrations': { label: 'Integrations', description: 'Connect SDKs, coding tools, and clients.' },
    'docs-reference': { label: 'API reference', description: 'Endpoints, authentication, models, and limits.' },
  },
  home: {
    eyebrow: 'EXOROUTE DOCUMENTATION',
    title: 'One local gateway for every model you use.',
    intro: 'Route OpenAI and Anthropic-compatible traffic through one controlled endpoint, combine providers with fallbacks, and keep provider credentials behind your own gateway.',
    primaryCta: 'Start the quickstart',
    secondaryCta: 'Configure an integration',
    badges: ['OpenAI-compatible', 'Anthropic-compatible', 'Local-first', 'Failover ready'],
    cards: [
      { page: 'docs-quickstart', title: 'Quickstart', description: 'Get from a fresh install to a verified gateway request in a few minutes.', cta: 'Install and run' },
      { page: 'docs-integrations', title: 'Integrations', description: 'Copy working settings for SDKs, Cursor, Continue, Cline, and Roo Code.', cta: 'Connect a tool' },
      { page: 'docs-reference', title: 'API reference', description: 'Use the supported endpoints, protocols, auth headers, and model aliases correctly.', cta: 'Read the reference' },
    ],
    architectureTitle: 'The request path stays simple',
    architectureIntro: 'Your client only needs one base URL and one ExoRoute key. ExoRoute selects the configured combo target, converts protocols when needed, and records the request locally.',
    flow: [
      { label: 'Your tool', description: 'SDK, editor, CLI, or curl sends a standard API request.' },
      { label: 'ExoRoute', description: 'Authenticates the gateway key, resolves the combo, and applies bounded retries.' },
      { label: 'Providers', description: 'Configured upstream credentials and models receive the translated request.' },
    ],
    securityTitle: 'Keep the boundary intentional',
    securityBody: 'The gateway listener is loopback-only by default. For remote access, terminate TLS at a reverse proxy and forward to ExoRoute over loopback. Never put provider credentials or EXOROUTE_MASTER_KEY in a client tool.',
  },
  quickstart: {
    eyebrow: 'QUICKSTART',
    title: 'Install once, route everywhere.',
    intro: 'This path creates the smallest useful setup: one ExoRoute process, one provider, one combo alias, one gateway key, and one verified request.',
    steps: [
      {
        number: '01',
        title: 'Install ExoRoute',
        body: 'Use the npm launcher when Node.js 18+ is available. It downloads the matching Rust release binary and verifies its SHA-256 checksum.',
        code: { label: 'Terminal', language: 'sh', code: 'npm install -g exoroute\nexoroute' },
        note: 'The npm launcher starts the Rust binary; it does not compile Rust on the client machine.',
      },
      {
        number: '02',
        title: 'Open the local dashboard',
        body: 'Browse to http://127.0.0.1:8686. Complete the first-run password change, then open Providers and add an upstream credential.',
        note: 'The generated admin password and EXOROUTE_MASTER_KEY belong in the private ~/.exoroute/.env file. Do not paste either into an SDK or editor.',
      },
      {
        number: '03',
        title: 'Create a model alias',
        body: 'In Combos, create a stable alias such as coding-model and add one or more provider targets. Use priority order for deterministic fallback or round-robin for distribution.',
      },
      {
        number: '04',
        title: 'Create a gateway key',
        body: 'Open API keys, generate a client key, and copy it immediately. ExoRoute shows the secret only at creation time; this key is separate from every provider credential.',
      },
    ],
    requestTitle: 'Send the first request',
    requestBody: 'Use the combo alias from the previous step. The API key is an ExoRoute gateway key, not an OpenAI, Anthropic, or provider key.',
    request: {
      label: 'curl · macOS / Linux',
      language: 'sh',
      code: String.raw`export EXOROUTE_API_KEY='replace-with-your-gateway-key'
export EXOROUTE_BASE_URL='http://127.0.0.1:8686/v1'

curl "$EXOROUTE_BASE_URL/chat/completions" \
  -H "Authorization: Bearer $EXOROUTE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "coding-model",
    "messages": [{"role": "user", "content": "Say hello in one sentence."}]
  }'`,
    },
    powershell: {
      label: 'PowerShell',
      language: 'powershell',
      code: String.raw`$env:EXOROUTE_API_KEY = 'replace-with-your-gateway-key'
$body = @{
  model = 'coding-model'
  messages = @(@{ role = 'user'; content = 'Say hello in one sentence.' })
} | ConvertTo-Json -Depth 5

Invoke-RestMethod 'http://127.0.0.1:8686/v1/chat/completions' -Method Post -Headers @{ Authorization = "Bearer $env:EXOROUTE_API_KEY" } -ContentType 'application/json' -Body $body`,
    },
    checklistTitle: 'Before connecting a tool',
    checklist: [
      'GET /v1/models returns the combo alias you plan to use.',
      'The client base URL ends in /v1, unless the tool asks for the gateway origin separately.',
      'The Authorization header contains the ExoRoute gateway key.',
      'The model field uses the combo alias, not an unconfigured upstream model ID.',
      'Remote deployments use HTTPS at the reverse proxy and keep ExoRoute bound to loopback.',
    ],
    nextTitle: 'Next: connect your tool',
    nextBody: 'Use the integration recipes for SDKs and coding tools, then use the API reference when you need streaming, Responses, Anthropic Messages, or stream continuity.',
  },
  integrations: {
    eyebrow: 'INTEGRATIONS',
    title: 'Connect your tools.',
    intro: 'Every integration uses three values: an ExoRoute base URL, an ExoRoute gateway key, and a combo alias. Choose the protocol your tool uses and copy the matching recipe.',
    connectionTitle: 'Shared connection settings',
    connectionBody: 'Use loopback for a local process. For a remote deployment, use the HTTPS URL of your reverse proxy. Do not expose the plain HTTP ExoRoute listener to the internet.',
    connectionFields: [
      { label: 'OpenAI-compatible base URL', value: 'http://127.0.0.1:8686/v1' },
      { label: 'Anthropic SDK base URL', value: 'http://127.0.0.1:8686' },
      { label: 'Anthropic raw HTTP path', value: 'http://127.0.0.1:8686/v1/messages' },
      { label: 'API key', value: 'The key generated under Dashboard → API keys' },
      { label: 'Model', value: 'A combo alias returned by GET /v1/models' },
    ],
    compatibilityNote: 'If a client asks for “API type”, choose OpenAI-compatible for /v1/chat/completions or /v1/responses, and Anthropic-compatible for /v1/messages. The Anthropic Python SDK takes the origin http://127.0.0.1:8686 and adds /v1/messages itself. Raw HTTP clients need the full path.',
    guides: [
      {
        id: 'curl',
        title: 'cURL',
        badge: 'HTTP',
        summary: 'The quickest way to check a key, an alias, streaming, or a reverse-proxy path.',
        fields: [
          { label: 'Base URL', value: 'http://127.0.0.1:8686/v1' },
          { label: 'Header', value: 'Authorization: Bearer <EXOROUTE_API_KEY>' },
          { label: 'Model', value: 'Your combo alias' },
        ],
        steps: [
          'Replace the key and model alias in the sample.',
          'If you do not know which aliases are enabled, call /v1/models first.',
          'Add "stream": true to the JSON body to receive SSE events.',
        ],
        code: {
          label: 'Chat Completions',
          language: 'sh',
          code: String.raw`curl http://127.0.0.1:8686/v1/chat/completions \
  -H "Authorization: Bearer $EXOROUTE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"coding-model","messages":[{"role":"user","content":"Explain Rust ownership."}]}'`,
        },
      },
      {
        id: 'python-openai',
        title: 'OpenAI SDK · Python',
        badge: 'OPENAI',
        summary: 'Use the official OpenAI client for Chat Completions or Responses through one gateway endpoint.',
        fields: [
          { label: 'Package', value: 'pip install openai' },
          { label: 'base_url', value: 'http://127.0.0.1:8686/v1' },
          { label: 'api_key', value: 'EXOROUTE_API_KEY' },
        ],
        steps: [
          'Install the OpenAI Python SDK in your virtual environment.',
          'Read the gateway key from an environment variable, not from source control.',
          'Pass the combo alias as model. The SDK does not need to know the upstream provider.',
        ],
        code: {
          label: 'Python',
          language: 'python',
          code: String.raw`import os
from openai import OpenAI

client = OpenAI(
    api_key=os.environ["EXOROUTE_API_KEY"],
    base_url="http://127.0.0.1:8686/v1",
)

response = client.chat.completions.create(
    model="coding-model",
    messages=[{"role": "user", "content": "Explain Rust ownership in one sentence."}],
)
print(response.choices[0].message.content)`,
        },
      },
      {
        id: 'node-openai',
        title: 'OpenAI SDK · Node.js',
        badge: 'OPENAI',
        summary: 'Use the official JavaScript client in a server, script, or TypeScript app.',
        fields: [
          { label: 'Package', value: 'npm install openai' },
          { label: 'baseURL', value: 'http://127.0.0.1:8686/v1' },
          { label: 'apiKey', value: 'EXOROUTE_API_KEY' },
        ],
        steps: [
          'Keep the gateway key in the process environment or a secret manager.',
          'Set baseURL to ExoRoute in the client constructor. Do not use a provider URL.',
          'Use the same client for Chat Completions or Responses, depending on your SDK version.',
        ],
        code: {
          label: 'Node.js / TypeScript',
          language: 'typescript',
          code: String.raw`import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.EXOROUTE_API_KEY,
  baseURL: "http://127.0.0.1:8686/v1",
});

const response = await client.chat.completions.create({
  model: "coding-model",
  messages: [{ role: "user", content: "List three Rust ownership rules." }],
});

console.log(response.choices[0]?.message?.content);`,
        },
      },
      {
        id: 'python-anthropic',
        title: 'Anthropic SDK · Python',
        badge: 'MESSAGES',
        summary: 'Send Anthropic Messages through ExoRoute when your combo routes to a Claude-compatible target.',
        fields: [
          { label: 'Package', value: 'pip install anthropic' },
          { label: 'base_url', value: 'http://127.0.0.1:8686' },
          { label: 'api_key', value: 'EXOROUTE_API_KEY' },
        ],
        steps: [
          'Use the Anthropic client and Messages API, not an OpenAI Chat Completions payload.',
          'Set max_tokens. The Messages API requires it.',
          'Keep thinking blocks and tool history when you continue a Claude conversation, unless your provider configuration handles them.',
        ],
        code: {
          label: 'Python',
          language: 'python',
          code: String.raw`import os
from anthropic import Anthropic

client = Anthropic(
    api_key=os.environ["EXOROUTE_API_KEY"],
    base_url="http://127.0.0.1:8686",
)

message = client.messages.create(
    model="claude-route",
    max_tokens=256,
    messages=[{"role": "user", "content": "Explain a Rust lifetime."}],
)
print(message.content[0].text)`,
        },
        note: 'The combo still chooses the upstream model. The model name your client sends can be an alias such as claude-route.',
      },
      {
        id: 'cursor',
        title: 'Cursor',
        badge: 'EDITOR',
        summary: 'Point Cursor at the OpenAI-compatible gateway so model switching and fallback stay in ExoRoute.',
        fields: [
          { label: 'Provider', value: 'OpenAI / OpenAI-compatible' },
          { label: 'Base URL', value: 'http://127.0.0.1:8686/v1' },
          { label: 'API key', value: 'Your ExoRoute gateway key' },
          { label: 'Model', value: 'Your combo alias, for example coding-model' },
        ],
        steps: [
          'Open Cursor Settings → Models and add an OpenAI-compatible model.',
          'Paste the ExoRoute base URL with /v1 and enter the gateway key.',
          'Use the combo alias exactly as GET /v1/models returns it.',
          'Send a small chat or edit request first. Check Requests in the dashboard before you use Cursor for larger tasks.',
        ],
        note: 'Cursor setting names change between releases. The four values above are the contract. Do not paste a provider key into Cursor.',
      },
      {
        id: 'continue',
        title: 'Continue',
        badge: 'IDE',
        summary: 'Configure an OpenAI-compatible model in Continue with a project or user config YAML file.',
        fields: [
          { label: 'Provider', value: 'openai' },
          { label: 'apiBase', value: 'http://127.0.0.1:8686/v1' },
          { label: 'apiKey', value: 'Your ExoRoute gateway key' },
          { label: 'model', value: 'Your combo alias' },
        ],
        steps: [
          'Open the Continue configuration and add a model entry.',
          'If the config supports environment variables, keep the key out of committed files.',
          'Set apiBase to the /v1 endpoint. Do not add /chat/completions.',
        ],
        code: {
          label: 'config.yaml',
          language: 'yaml',
          code: String.raw`models:
  - name: ExoRoute coding
    provider: openai
    model: coding-model
    apiBase: http://127.0.0.1:8686/v1
    apiKey: \${EXOROUTE_API_KEY}`,
        },
        note: 'Continue config keys can change between versions. Keep the provider, base URL, key, and model mapping the same as in this example.',
      },
      {
        id: 'cline-roo',
        title: 'Cline / Roo Code',
        badge: 'CODING AGENT',
        summary: 'Use the OpenAI Compatible provider for agentic coding, and limit the gateway key to this client.',
        fields: [
          { label: 'API provider', value: 'OpenAI Compatible' },
          { label: 'Base URL', value: 'http://127.0.0.1:8686/v1' },
          { label: 'API key', value: 'Your ExoRoute gateway key' },
          { label: 'Model ID', value: 'Your combo alias' },
        ],
        steps: [
          'Open the extension provider settings and select OpenAI Compatible.',
          'Enter the gateway base URL, key, and combo alias.',
          'Start with a small, bounded task and confirm the request appears in the ExoRoute dashboard.',
          'Keep backups, migrations, deployments, and destructive tasks under your normal review and approval. Routing through ExoRoute does not make them safe.',
        ],
        note: 'If the extension asks for an organization or project ID, leave it empty unless your upstream requires one.',
      },
    ],
    troubleshootingTitle: 'When an integration does not connect',
    troubleshooting: [
      { title: '401 or 403', body: 'Use the ExoRoute gateway key from API keys. Provider keys belong only in Providers; never send them from the client.' },
      { title: '404 model or route', body: 'Call GET /v1/models and copy an enabled combo alias. An upstream model ID is not a valid client model name.' },
      { title: 'Connection refused', body: 'Check that ExoRoute runs on the expected host and port. A loopback listener is unreachable from other machines unless a reverse proxy forwards to it.' },
      { title: 'Streaming looks wrong', body: 'Use the endpoint for the protocol and let the SDK parse SSE. Do not send Anthropic Messages to an adapter that only supports Chat Completions.' },
    ],
  },
  reference: {
    eyebrow: 'API REFERENCE',
    title: 'What your client can call.',
    intro: 'Send the gateway API key with every model request. Client model names are combo aliases and the provider/model aliases that the gateway exposes.',
    endpointTitle: 'Endpoints',
    endpointHeaders: ['Method', 'Path', 'Protocol', 'Use it for'],
    endpoints: [
      { method: 'POST', path: '/v1/chat/completions', protocol: 'OpenAI Chat', description: 'Chat requests. Streams server-sent events when stream is true.' },
      { method: 'POST', path: '/v1/responses', protocol: 'OpenAI Responses', description: 'Responses API requests, for clients that keep response items.' },
      { method: 'POST', path: '/v1/messages', protocol: 'Anthropic Messages', description: 'Messages, tools, content blocks, and streaming in the Anthropic format.' },
      { method: 'GET', path: '/v1/models', protocol: 'Gateway catalog', description: 'Lists the enabled combo and provider/model aliases this key can use.' },
      { method: 'GET', path: '/v1/streams/{stream_id}', protocol: 'SSE replay', description: 'Resumes a retained stream when stream continuity is enabled.' },
      { method: 'DELETE', path: '/v1/streams/{stream_id}', protocol: 'SSE control', description: 'Stops a retained background stream.' },
    ],
    authTitle: 'Authentication',
    authBody: 'Gateway API routes require an ExoRoute API key, sent as a Bearer token. Admin sessions and provider credentials are separate authentication boundaries. Never use them in a client tool.',
    authCode: {
      label: 'Required request headers',
      language: 'http',
      code: String.raw`Authorization: Bearer <EXOROUTE_API_KEY>
Content-Type: application/json`,
    },
    modelTitle: 'Model resolution',
    modelBody: 'A combo is the stable model name your clients use. It can point to several provider targets, chosen by priority or round-robin. Change credentials and fallbacks in the dashboard without updating each client.',
    modelCode: {
      label: 'Discover enabled names with curl',
      language: 'sh',
      code: String.raw`curl http://127.0.0.1:8686/v1/models \
  -H "Authorization: Bearer $EXOROUTE_API_KEY"`,
    },
    environmentTitle: 'Runtime configuration',
    environmentBody: 'These values configure the gateway process. They are not client settings, so keep them on the host that runs ExoRoute.',
    environmentHeaders: ['Variable', 'Typical value', 'Purpose'],
    environmentRows: [
      { name: 'EXOROUTE_HOST', value: '127.0.0.1', description: 'Listener bind address. Keep loopback unless a supported deployment boundary is in place.' },
      { name: 'EXOROUTE_PORT', value: '8686', description: 'HTTP port for the dashboard and gateway.' },
      { name: 'EXOROUTE_DATA_DIR', value: '~/.exoroute', description: 'Directory for the private .env file and local data.' },
      { name: 'EXOROUTE_DATABASE_PATH', value: 'exoroute.sqlite3', description: 'SQLite database file path, resolved by the data directory rules.' },
      { name: 'EXOROUTE_MASTER_KEY', value: 'generated / stable', description: 'Encryption key for stored provider credentials. Keep it with the installation.' },
    ],
    safetyTitle: 'Operational boundaries',
    safetyItems: [
      'For remote access, put ExoRoute behind a TLS reverse proxy. The built-in listener is plain HTTP and binds to loopback by default.',
      'Store provider secrets only in the dashboard or the protected data directory. Never commit .env, provider keys, gateway keys, or EXOROUTE_MASTER_KEY.',
      'Run one ExoRoute process per database file, on a local filesystem. Do not open the same database from several processes or a network filesystem.',
      'Combo aliases are routing settings, not access control. Use separate gateway keys for different workloads.',
      'Streaming continuity is bounded. A client can resume a retained stream after it disconnects, but the stream does not survive a gateway restart.',
    ],
  },
};

const vietnamese: DocsCopy = {
  ...english,
  shell: {
    ...english.shell,
    documentation: 'Tài liệu',
    backToDashboard: 'Về dashboard',
    signIn: 'Đăng nhập admin',
    menu: 'Điều hướng tài liệu',
    closeMenu: 'Đóng điều hướng tài liệu',
    themeLight: 'Chuyển sang giao diện sáng',
    themeDark: 'Chuyển sang giao diện tối',
    localFirst: 'Gateway local-first',
    publicDocs: 'Tài liệu công khai',
    copy: 'Sao chép',
    copied: 'Đã sao chép',
    copyFailed: 'Không thể sao chép',
  },
  nav: {
    docs: { label: 'Tổng quan', description: 'ExoRoute làm gì và các thành phần kết nối ra sao.' },
    'docs-overview': { label: 'Tổng quan', description: 'ExoRoute làm gì và các thành phần kết nối ra sao.' },
    'docs-quickstart': { label: 'Bắt đầu nhanh', description: 'Cài đặt, cấu hình và gửi request đầu tiên.' },
    'docs-integrations': { label: 'Tích hợp', description: 'Kết nối SDK, editor, CLI và các client.' },
    'docs-reference': { label: 'Tham chiếu API', description: 'Endpoint, xác thực, model và giới hạn.' },
  },
  home: {
    ...english.home,
    eyebrow: 'TÀI LIỆU EXOROUTE',
    title: 'Một gateway local cho mọi model bạn sử dụng.',
    intro: 'Định tuyến traffic tương thích OpenAI và Anthropic qua một endpoint có kiểm soát, kết hợp provider với fallback, và giữ credential phía sau gateway của bạn.',
    primaryCta: 'Bắt đầu nhanh',
    secondaryCta: 'Cấu hình tích hợp',
    badges: ['Tương thích OpenAI', 'Tương thích Anthropic', 'Local-first', 'Có fallback'],
    cards: [
      { page: 'docs-quickstart', title: 'Bắt đầu nhanh', description: 'Từ cài đặt mới đến request gateway được xác minh trong vài phút.', cta: 'Cài đặt và chạy' },
      { page: 'docs-integrations', title: 'Tích hợp', description: 'Cấu hình mẫu cho SDK, Cursor, Continue, Cline và Roo Code.', cta: 'Kết nối công cụ' },
      { page: 'docs-reference', title: 'API reference', description: 'Dùng đúng endpoint, protocol, header xác thực và model alias.', cta: 'Đọc reference' },
    ],
    architectureTitle: 'Đường đi của request luôn rõ ràng',
    architectureIntro: 'Client chỉ cần một base URL và một ExoRoute key. ExoRoute chọn target của combo, chuyển protocol khi cần và ghi log cục bộ.',
    flow: [
      { label: 'Công cụ của bạn', description: 'SDK, editor, CLI hoặc curl gửi request chuẩn.' },
      { label: 'ExoRoute', description: 'Xác thực gateway key, resolve combo và áp dụng retry có giới hạn.' },
      { label: 'Providers', description: 'Credential và model upstream đã cấu hình nhận request đã chuyển đổi.' },
    ],
    securityTitle: 'Giữ ranh giới bảo mật rõ ràng',
    securityBody: 'Listener mặc định chỉ bind loopback. Khi truy cập từ xa, terminate TLS tại reverse proxy rồi forward về ExoRoute qua loopback. Không đưa provider credential hoặc EXOROUTE_MASTER_KEY vào client tool.',
  },
  quickstart: {
    ...english.quickstart,
    eyebrow: 'BẮT ĐẦU NHANH',
    title: 'Cài một lần, định tuyến mọi nơi.',
    intro: 'Thiết lập nhỏ nhất nhưng đầy đủ: một process ExoRoute, một provider, một combo alias, một gateway key và một request được xác minh.',
    steps: [
      { ...english.quickstart.steps[0], title: 'Cài ExoRoute', body: 'Dùng npm launcher khi máy có Node.js 18+. Launcher tải binary Rust đúng nền tảng và kiểm tra SHA-256.', note: 'npm launcher khởi chạy binary Rust; không compile Rust trên máy client.' },
      { ...english.quickstart.steps[1], title: 'Mở dashboard local', body: 'Mở http://127.0.0.1:8686. Đổi mật khẩu lần đầu, sau đó vào Providers để thêm credential upstream.', note: 'Mật khẩu admin và EXOROUTE_MASTER_KEY nằm trong ~/.exoroute/.env. Không dán chúng vào SDK hoặc editor.' },
      { ...english.quickstart.steps[2], title: 'Tạo model alias', body: 'Trong Combos, tạo alias ổn định như coding-model rồi thêm một hoặc nhiều target provider. Dùng priority cho fallback xác định hoặc round-robin để chia tải.' },
      { ...english.quickstart.steps[3], title: 'Tạo gateway key', body: 'Vào API keys, tạo client key và copy ngay. Secret chỉ hiển thị lúc tạo; key này tách biệt với mọi provider credential.' },
    ],
    requestTitle: 'Gửi request đầu tiên',
    requestBody: 'Dùng combo alias ở bước trước. API key là gateway key của ExoRoute, không phải key OpenAI, Anthropic hay provider.',
    checklistTitle: 'Trước khi kết nối công cụ',
    checklist: [
      'GET /v1/models trả về combo alias bạn định dùng.',
      'Base URL của client kết thúc bằng /v1, trừ khi tool yêu cầu origin riêng.',
      'Authorization header chứa ExoRoute gateway key.',
      'Trường model dùng combo alias, không dùng upstream model ID chưa cấu hình.',
      'Deploy từ xa phải dùng HTTPS ở reverse proxy và giữ ExoRoute bind loopback.',
    ],
    nextTitle: 'Tiếp theo: kết nối công cụ',
    nextBody: 'Dùng công thức tích hợp cho SDK và coding tool, sau đó xem API reference khi cần streaming, Responses, Anthropic Messages hoặc stream continuity.',
  },
  integrations: {
    ...english.integrations,
    eyebrow: 'TÍCH HỢP',
    title: 'Kết nối các công cụ bạn đang dùng.',
    intro: 'Mỗi tích hợp dùng ba giá trị: ExoRoute base URL, ExoRoute gateway key và combo alias. Chọn protocol mà công cụ dùng, rồi sao chép công thức tương ứng.',
    connectionTitle: 'Cấu hình kết nối dùng chung',
    connectionBody: 'Tiến trình chạy cục bộ dùng loopback. Với triển khai từ xa, dùng URL HTTPS của reverse proxy. Không mở listener HTTP thuần của ExoRoute ra internet.',
    compatibilityNote: 'Nếu client hỏi “API type”, chọn OpenAI-compatible cho /v1/chat/completions hoặc /v1/responses, và Anthropic-compatible cho /v1/messages. Anthropic Python SDK nhận origin http://127.0.0.1:8686 và tự thêm /v1/messages. Client HTTP thô cần đường dẫn đầy đủ.',
    troubleshootingTitle: 'Khi tích hợp không kết nối được',
  },
  reference: {
    ...english.reference,
    title: 'Những gì client có thể gọi.',
    intro: 'Gửi gateway API key trong mọi request model. Tên model phía client là combo alias và các alias provider/model mà gateway công khai.',
    endpointTitle: 'Endpoint',
    endpointHeaders: ['Phương thức', 'Đường dẫn', 'Protocol', 'Dùng cho'],
    authTitle: 'Xác thực',
    authBody: 'Các route API của gateway yêu cầu ExoRoute API key, gửi dưới dạng Bearer token. Phiên admin và credential của provider là các ranh giới xác thực riêng. Không dùng chúng trong công cụ client.',
    modelTitle: 'Resolve model',
    modelBody: 'Combo là tên model ổn định mà client dùng. Combo có thể trỏ tới nhiều target provider, được chọn theo priority hoặc round-robin. Đổi credential và fallback trong dashboard mà không cần cập nhật từng client.',
    environmentTitle: 'Cấu hình runtime',
    environmentBody: 'Các giá trị này cấu hình tiến trình gateway. Chúng không phải cài đặt client, nên hãy giữ trên máy chạy ExoRoute.',
    environmentHeaders: ['Biến', 'Giá trị điển hình', 'Mục đích'],
    safetyTitle: 'Ranh giới vận hành',
    safetyItems: [
      'Khi truy cập từ xa, đặt ExoRoute sau TLS reverse proxy. Listener tích hợp là HTTP thuần và mặc định bind loopback.',
      'Chỉ lưu secret của provider trong dashboard hoặc thư mục dữ liệu được bảo vệ. Không commit .env, provider key, gateway key hoặc EXOROUTE_MASTER_KEY.',
      'Chạy một tiến trình ExoRoute cho mỗi tệp cơ sở dữ liệu, trên filesystem cục bộ. Không mở cùng cơ sở dữ liệu từ nhiều tiến trình hoặc network filesystem.',
      'Combo alias là cấu hình định tuyến, không phải kiểm soát truy cập. Dùng gateway key riêng cho từng workload khác nhau.',
      'Stream continuity có giới hạn. Client có thể tiếp tục một stream được giữ lại sau khi ngắt kết nối, nhưng stream không tồn tại qua lần khởi động lại gateway.',
    ],
  },
};

// Examples are written against the default loopback gateway. When the dashboard is
// served from another origin (for example a domain behind a reverse proxy), every
// example shows that origin instead.
const LOOPBACK_ORIGIN = 'http://127.0.0.1:8686';
const LOOPBACK_HOST = '127.0.0.1:8686';

function replaceGatewayAddress<T>(value: T, origin: string, host: string): T {
  if (typeof value === 'string') return value.split(LOOPBACK_ORIGIN).join(origin).split(LOOPBACK_HOST).join(host) as T;
  if (Array.isArray(value)) return value.map((item) => replaceGatewayAddress(item, origin, host)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceGatewayAddress(item, origin, host)])) as T;
  }
  return value;
}

export function docsCopy(locale: Locale): DocsCopy {
  const base = locale === 'en' ? english : locale === 'vi' ? localizeDocsCopy(vietnamese, locale) : localizeDocsCopy(english, locale);
  const origin = gatewayOrigin();
  if (origin === LOOPBACK_ORIGIN) return base;
  return replaceGatewayAddress(base, origin, defaultGatewayAddress());
}
