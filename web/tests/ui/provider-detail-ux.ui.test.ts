import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProviderDetailHeader from '../../src/features/providers/ProviderDetailHeader.svelte';
import ProviderKeyList from '../../src/features/providers/ProviderKeyList.svelte';
import ProviderKeysCard from '../../src/features/providers/ProviderKeysCard.svelte';
import { providerApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';
import type { GatewayCombo, Provider, ProviderBreakdown, ProviderKey } from '../../src/lib/types';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const provider: Provider = {
  id: 'opencode', adapter_id: 'opencode_go', name: 'OpenCode Go',
  base_url: 'https://opencode.ai/inference/go/v1', enabled: true,
  auth_type: 'bearer', api_key_count: 1, model_count: 3,
  capabilities: {
    api_keys: true, oauth_accounts: false, model_discovery: true,
    usage_limits: false, api_key_usage: false, api_key_auth_assist: false,
    model_catalog_authoritative: false, event_stream_response: false, auth_panel: null,
  },
  preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions'],
};

const stats: ProviderBreakdown = {
  provider: 'opencode', requests: 10, successes: 10, success_rate: 100,
  average_latency_ms: 9193, input_tokens: 0, output_tokens: 0,
  cost_micro_usd: 0, cost_reported_micro_usd: 0, cost_events: 10, missing_cost_events: 0,
};

const combo: GatewayCombo = {
  id: 'combo-1', name: 'hy4-flash', strategy: 'lowest_latency', accepted_protocols: ['chat'],
  targets: [{ provider_id: 'opencode', model: 'hy4-flash', priority: 1, enabled: true }],
};

const keys: ProviderKey[] = [
  { id: 'key-1', name: 'Added key', credential_type: 'api_key', enabled: true, invalid: false, last_test_passed: true, created_at: '2026-01-01T00:00:00Z' },
  { id: 'key-2', name: 'Failed key', credential_type: 'api_key', enabled: true, invalid: false, last_test_passed: false, created_at: '2026-01-01T00:00:00Z' },
];

afterEach(() => vi.restoreAllMocks());

describe('provider detail UX', () => {
  test('toolbar buttons share the same visual treatment', async () => {
    vi.spyOn(providerApi, 'providerKeys').mockResolvedValue({ keys, next_cursor: null });
    render(ProviderKeysCard, { props: { provider, tr, locale: 'en', onProviderChanged: () => {} } });
    globalThis.add = await screen.findByRole('button', { name: 'Add API key' });
    globalThis.refresh = screen.getByRole('button', { name: 'Refresh keys' });
    expect(add.className).toContain('secondary-button');
    expect(refresh.className).toContain('secondary-button');
    expect(add.className).toContain('button-size-compact');
    expect(refresh.className).toContain('button-size-compact');
  });

  test('status badges carry semantic icons', () => {
    render(ProviderKeyList, { props: { keys, tr, locale: 'en', actions: { onRemove: () => {} } } });
    globalThis.status = screen.getByText('Ready');
    expect(status.querySelector('svg')).not.toBeNull();
    expect(screen.getByText('Test failed').querySelector('svg')).not.toBeNull();
  });

  test('built-in provider header protects deletion and explains latency', () => {
    render(ProviderDetailHeader, {
      props: {
        provider, tr, locale: 'en', combos: [combo], stats,
        onBack: () => {}, onToggle: async () => {}, onEdit: () => {},
        onManageKeys: () => {}, onDelete: () => {}, onNavigateToCombo: () => {},
      },
    });
    expect(document.querySelector('.detail-actions-divider')).toBeNull();
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Manage keys' }).className).toContain('secondary-button');
    expect(screen.getByRole('img', { name: /Latency covers the full upstream response/ })).toBeTruthy();
    globalThis.pill = screen.getByRole('button', { name: 'Open dependent combo hy4-flash' });
    expect(pill.querySelector('svg')).not.toBeNull();
    expect(pill.getAttribute('title')).toBe('Open dependent combo hy4-flash');
  });

  test('custom provider header keeps the delete icon and handler', async () => {
    const onDelete = vi.fn();
    render(ProviderDetailHeader, {
      props: {
        provider: { ...provider, adapter_id: 'generic', name: 'Custom provider' },
        tr, locale: 'en', combos: [], stats: null,
        onBack: () => {}, onToggle: async () => {}, onEdit: () => {},
        onManageKeys: () => {}, onDelete, onNavigateToCombo: () => {},
      },
    });
    expect(document.querySelector('.detail-actions-divider')).not.toBeNull();
    const remove = screen.getByRole('button', { name: 'Delete Custom provider' });
    expect(remove.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    await fireEvent.click(remove);
    expect(onDelete).toHaveBeenCalledOnce();
  });

  test('combo pills navigate to the dependent combo', async () => {
    globalThis.navigate = vi.fn();
    render(ProviderDetailHeader, {
      props: {
        provider, tr, locale: 'en', combos: [combo], stats,
        onBack: () => {}, onToggle: async () => {}, onEdit: () => {},
        onManageKeys: () => {}, onDelete: () => {}, onNavigateToCombo: navigate,
      },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Open dependent combo hy4-flash' }));
    expect(navigate).toHaveBeenCalledWith('combo-1');
  });
});
