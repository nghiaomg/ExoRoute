import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardQuotaPageSolid from '../../src/features/quota/DashboardQuotaPage';
import { providerApi, quotaApi } from '../../src/lib/api';
import type { Provider, ProviderAdapterCapabilities } from '../../src/lib/types';
import type { Translate } from '../../src/lib/format';
import { cleanupSolid, renderSolid } from './ui-test-utils';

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
  const container = renderSolid(DashboardQuotaPageSolid, { tr, locale: 'en', onConnectionChange: () => {} });
  (container.querySelector('#quota-tab-by-provider') as HTMLButtonElement).click();
  return container;
}

function  mockQuota(name: string, status: 'fresh' | 'stale', usedPercent: number) {
  vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('antigravity')]);
  vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({ accounts: [{
    key_id: 'key-1', name, status, fetched_at_ms: Date.now() - 60_000,
    snapshot: { limit_reached: false, quotas: [{ id: 'monthly', label: 'Monthly', used_percent: usedPercent, remaining_percent: 100 - usedPercent }] },
  }], next_cursor: null });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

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
const  name = '42-glances-decades+split2424407867f4@icloud.com';
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    mockQuota(name, 'fresh', 10);
    renderPage();
    const truncated = await screen.findByText(/@icloud\.com$/);
    expect(truncated.textContent).not.toBe(name);
    await fireEvent.click(screen.getByRole('button', { name: `Copy: ${name}` }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(name);
  });

  test('uses a bounded, fully styled feature stylesheet', async () => {
    const css = await readFile('src/features/quota/quota.css', 'utf8');
    expect(css).toContain('min-width: 0');
    expect(css).toContain('background: var(--warn-bg)');
    expect(css).toContain('grid-template-columns: repeat(4, minmax(0, 1fr))');
    expect(css).toContain('conic-gradient');
    const card = await readFile('src/features/quota/QuotaProviderCard.tsx', 'utf8');
    expect(card).toContain('text-ellipsis');
  });

  test('shows four provider cards and reveals matching accounts inside collapsed cards', async () => {
    const providers = Array.from({ length: 4 }, (_, i) => provider(`provider-${i}`));
    vi.spyOn(providerApi, 'providers').mockResolvedValue(providers);
    vi.spyOn(quotaApi, 'providerUsage').mockImplementation(async (id) => ({
      accounts: ['Primary', 'Backup'].map((name) => ({
        key_id: `${id}-${name}`,
        name: `${id} ${name}`,
        status: 'fresh',
        snapshot: {
          limit_reached: false,
          quotas: [{ id: 'monthly', label: 'Monthly', used_percent: 40, remaining_percent: 60 }],
        },
      })),
      next_cursor: null,
    }));
    const container = renderPage();
    await waitFor(() => expect(container.querySelectorAll('.quota-grid > article')).toHaveLength(4));

    await fireEvent.click(screen.getByRole('button', { name: 'Expand', exact: true }));
    expect(screen.getAllByRole('button', { name: 'View details' })).toHaveLength(8);
    await fireEvent.click(screen.getByRole('button', { name: 'Collapse', exact: true }));
    expect(screen.queryByRole('button', { name: 'View details' })).toBeNull();

    const search = screen.getByRole('searchbox');
    await fireEvent.input(search, { target: { value: 'provider-2 Backup' } });
    expect(container.querySelectorAll('.quota-grid > article')).toHaveLength(1);
    expect(screen.getByText('provider-2 Backup')).toBeTruthy();
    expect(screen.queryByText('provider-2 Primary')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect((await screen.findByRole('dialog')).getAttribute('aria-labelledby')).toBe('quota-detail-title');
    await fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }));

    await fireEvent.input(search, { target: { value: 'no-such-provider' } });
    expect(screen.getByText('No matching providers')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(container.querySelectorAll('.quota-grid > article')).toHaveLength(4);
  });

  test('renders an empty state when no provider reports quota', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(quotaApi, 'providerUsage').mockResolvedValue({ accounts: [], next_cursor: null });
    renderPage();
    await waitFor(() => expect(document.body.textContent).toContain('No providers configured.'));
  });
});
