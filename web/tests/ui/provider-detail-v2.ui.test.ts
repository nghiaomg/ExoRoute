import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProviderDetailRoutePage from '../../src/features/providers/ProviderDetailRoutePage.svelte';
import { providerApi, statisticsApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';
import type { Provider, ProviderPreset } from '../../src/lib/types';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const provider: Provider = {
  id: 'openai', adapter_id: 'openai', name: 'OpenAI', base_url: 'https://api.openai.com/v1',
  enabled: true, auth_type: 'bearer', preferred_protocol: 'chat_completions',
  supported_protocols: ['chat_completions'], model_prefix: 'openai', api_key_count: 2,
  invalid_api_key_count: 0, model_count: 4,
};
const preset: ProviderPreset = {
  id: 'openai', adapter_id: 'openai', name: 'OpenAI', description: '', category: 'cloud_api', labels: [],
  default_base_url: 'https://api.openai.com/v1', default_logo_url: null, default_model_prefix: 'openai',
  default_auth_type: 'bearer', supported_auth_types: ['bearer'], default_preferred_protocol: 'chat_completions',
  default_supported_protocols: ['chat_completions'], protocol_selectable: true,
  capabilities: { api_keys: true, oauth_accounts: false, model_discovery: true, usage_limits: false, api_key_usage: false, response_stream: 'unsupported', local_dynamic_model_discovery: false, model_catalog_authoritative: false, event_stream_response: false, auth_panel: null },
};

function setup() {
  vi.spyOn(providerApi, 'providers').mockResolvedValue([provider]);
  vi.spyOn(providerApi, 'providerPresets').mockResolvedValue([preset]);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue({
    providers: { rows: [{ provider: 'openai', requests: 1200, successes: 1188, success_rate: 99, average_latency_ms: 320, input_tokens: 1000, output_tokens: 200 }], truncated: false },
  } as never);
  return render(ProviderDetailRoutePage, { props: { tr, locale: 'en', page: 'provider-detail:openai', onNavigate: vi.fn() } });
}

afterEach(() => vi.restoreAllMocks());

describe('v2 provider detail', () => {
  test('renders sketch header, metrics and six tabs', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'OpenAI' })).toBeTruthy();
    expect(document.querySelectorAll('dl.metrics > .metric').length).toBe(4);
    expect(document.querySelectorAll('.tabs-bar [role="tab"]').length).toBe(6);
    expect(document.querySelector('.kv')).not.toBeNull();
    expect(document.querySelector('.bars.health-bars')).not.toBeNull();
    expect(document.querySelector('.code-block')).not.toBeNull();
  });

  test('switches detail tabs', async () => {
    setup();
    await screen.findByRole('heading', { name: 'OpenAI' });
    await fireEvent.click(screen.getByRole('tab', { name: 'API keys' }));
    expect(screen.getByRole('button', { name: '+ Add API key' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByRole('button', { name: 'Provider settings' })).toBeTruthy();
  });
});
