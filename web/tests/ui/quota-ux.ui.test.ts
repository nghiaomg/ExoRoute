import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardQuotaPage from '../../src/features/quota/DashboardQuotaPage.svelte';
import { providerApi, quotaApi } from '../../src/lib/api';
import type { Provider, ProviderAdapterCapabilities } from '../../src/lib/types';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const caps: ProviderAdapterCapabilities = {
  api_keys: true, oauth_accounts: false, model_discovery: true, usage_limits: true,
  api_key_usage: false, api_key_auth_assist: false, model_catalog_authoritative: true,
  event_stream_response: false, auth_panel: null,
};

function  provider(id: string): Provider {
  return { id, adapter_id: id, name: id, base_url: `https://${id}.example.com`, enabled: true,
    api_key_count: 1, auth_type: 'bearer', preferred_protocol: 'chat_completions',
    supported_protocols: ['chat_completions'], capabilities: caps };
}

function  renderPage() {
  return render(DashboardQuotaPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
}

function  mockQuota(name: string, status: 'fresh' | 'stale', usedPercent: number) {
  vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('antigravity')]);
  vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({ accounts: [{
    key_id: 'key-1', name, status, fetched_at_ms: Date.now() - 60_000,
    snapshot: { limit_reached: false, quotas: [{ id: 'monthly', label: 'Monthly', used_percent: usedPercent, remaining_percent: 100 - usedPercent }] },
  }], next_cursor: null });
}

afterEach(() => vi.restoreAllMocks());

describe('quota UX', () => {
  test('renders an accessible progress ring instead of a plain percentage', async () => {
    mockQuota('Account A', 'fresh', 50);
    renderPage();
    await waitFor(() => expect(document.querySelector('.quota-ring')).toBeTruthy());
    const ring = document.querySelector('.quota-ring');
    expect(ring?.getAttribute('role')).toBe('progressbar');
    expect(ring?.getAttribute('aria-label')).toBe('50% remaining');
    expect(ring?.textContent).toContain('50%');
  });

  test('shows attention banners and explains fresh state', async () => {
    mockQuota('42-glances-decades+split2424407867f4@icloud.com', 'stale', 85);
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('.quota-attention-banner[role="status"]').length).toBeGreaterThan(0));
    expect(document.querySelector('.quota-attention-banner svg')).toBeTruthy();
    expect(document.querySelector('.account-badges .badge')?.getAttribute('title')).toContain('Last checked');
  });

  test('truncates the account name and copies the full value', async () => {
let  name = '42-glances-decades+split2424407867f4@icloud.com';
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    mockQuota(name, 'fresh', 10);
    renderPage();
    const truncated = await screen.findByText(/@icloud\.com$/);
    expect(truncated.textContent).not.toBe(name);
    await fireEvent.click(screen.getByRole('button', { name: `Copy: ${name}` }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(name);
  });

  test('uses a bounded, fully styled feature stylesheet', async () => {
    const css = await readFile('src/features/quota/quota-v2.css', 'utf8');
    expect(css).toContain('min-width: 0');
    expect(css).toContain('background: #fff3cd');
    expect(css).toContain('conic-gradient');
    expect(css).toContain('text-overflow: ellipsis');
  });

  test('renders an empty state when no provider reports quota', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({ accounts: [], next_cursor: null });
    renderPage();
    await waitFor(() => expect(document.body.textContent).toContain('No providers configured.'));
  });
});