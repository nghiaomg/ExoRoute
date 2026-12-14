import type { Translate } from './format';
import type { UpstreamProtocol } from './types/protocols';

export type ProviderAuthType = 'none' | 'bearer' | 'header' | 'codex_oauth' | 'antigravity_oauth' | 'azure_api_key' | 'vertex_service_account';
export type ComboStrategyLabel = 'priority' | 'round_robin';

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

export function protocolBadgeClass(value?: string | null): string {
  if (!value) return '';
  const p = value.toLowerCase().trim();
  if (p === 'chat_completions' || p === 'chat') return 'protocol-chat';
  if (p === 'messages' || p === 'anthropic') return 'protocol-messages';
  if (p === 'responses') return 'protocol-responses';
  return '';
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

const STRATEGY_LABELS: Record<ComboStrategyLabel, (tr: Translate) => string> = {
  priority: (tr) => tr('Ordered fallback'),
  round_robin: (tr) => tr('Round robin fallback'),
};

export function labelStrategy(value: string, tr: Translate): string {
  const label = STRATEGY_LABELS[value as ComboStrategyLabel];
  return label ? label(tr) : value.replaceAll('_', ' ');
}
