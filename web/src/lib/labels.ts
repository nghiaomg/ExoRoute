import type { Translate } from './format';
import type { UpstreamProtocol } from './types/protocols';

type ProviderAuthType = 'none' | 'bearer' | 'header' | 'codex_oauth' | 'antigravity_oauth' | 'azure_api_key' | 'vertex_service_account';

const PROTOCOL_LABELS: Record<UpstreamProtocol, (tr: Translate) => string> = {
  chat_completions: (tr) => tr('Chat Completions'),
  responses: (tr) => tr('Responses'),
  messages: (tr) => tr('Messages'),
  google_generate_content: (tr) => tr('Google Generate Content'),
};

export function labelProtocol(value: string, tr: Translate): string {
  const label = PROTOCOL_LABELS[value as UpstreamProtocol];
  return label ? label(tr) : value.replaceAll('_', ' ');
}

const AUTH_LABELS: Record<ProviderAuthType, (tr: Translate) => string> = {
  none: (tr) => tr('None'),
  bearer: (tr) => tr('Bearer token'),
  header: (tr) => tr('Custom header'),
  codex_oauth: (tr) => tr('OpenAI Codex OAuth'),
  antigravity_oauth: (tr) => tr('Antigravity OAuth'),
  azure_api_key: (tr) => tr('Azure API key'),
  vertex_service_account: (tr) => tr('Service account key'),
};

export function labelAuthType(value: string, tr: Translate): string {
  const label = AUTH_LABELS[value as ProviderAuthType];
  return label ? label(tr) : value;
}
