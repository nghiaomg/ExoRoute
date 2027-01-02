import { chooseOption } from '../support/select-helpers';
import { fireEvent, screen } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardProxiesPageSolid from '../../../src/features/proxies/DashboardProxiesPage';
import { proxyApi } from '../../../src/lib/api/endpoints/proxies';
import type { GatewayProxy } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const proxies: GatewayProxy[] = [
  {
    id: 'proxy-a', name: 'Residential', strategy: 'priority', enabled: true,
    endpoints: [{ url: 'https://proxy-a.example', priority: 0, enabled: true }],
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', provider_count: 2,
  },
  {
    id: 'proxy-b', name: 'Backup', strategy: 'round_robin', enabled: false, endpoints: [],
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', provider_count: 1,
  },
];

/** StatsCard's KPI span is the element immediately before its heading. */
function statValue(heading: string): string {
  const metric = Array.from(document.querySelectorAll('dl.metrics .metric'))
    .find((node) => node.querySelector('dt')?.textContent?.trim() === heading);
  const value = metric?.querySelector('dd')?.textContent?.trim();
  if (value === null || value === undefined) throw new Error(`Stat card "${heading}" not found`);
  return value;
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('proxy overview cards', () => {
  test('summarizes configured proxies and filters to enabled groups', async () => {
    const trafficStats = vi.spyOn(proxyApi, 'trafficStats');
    vi.spyOn(proxyApi, 'proxies').mockResolvedValue(proxies);
    vi.spyOn(proxyApi, 'proxyOptions').mockResolvedValue({ proxies: [], next_cursor: null });

    renderSolid(DashboardProxiesPageSolid, { tr });

    expect(await screen.findByText('Total proxies')).toBeTruthy();
    expect(statValue('Total proxies')).toBe('2');
    expect(document.querySelector('dl.metrics .metric dt')?.textContent).toBeTruthy();
    expect(Array.from(document.querySelectorAll('dl.metrics .metric dt'), (n) => n.textContent?.trim())).toContain('Enabled');
    expect(statValue('Enabled')).toBe('1');
    expect(statValue('Endpoints')).toBe('1');
    expect(screen.queryByText('Network usage')).toBeNull();
    expect(trafficStats).not.toHaveBeenCalled();

    // Enabled-only filtering is now the status <select>, not a toggle button.
    chooseOption(screen.getByRole('combobox', { name: 'Filter by status' }), 'Enabled');
    expect(screen.getByText('Residential')).toBeTruthy();
    expect(screen.queryByText('Backup')).toBeNull();
  });

  test('bulk import validates endpoint lines and reports created proxy groups', async () => {
    vi.spyOn(proxyApi, 'proxies').mockResolvedValue(proxies);
    vi.spyOn(proxyApi, 'proxyOptions').mockResolvedValue({ proxies: [], next_cursor: null });
    const bulkCreate = vi.spyOn(proxyApi, 'bulkCreateProxies').mockResolvedValue({ ok: true, created: 2, ids: ['created-1', 'created-2'] });
    renderSolid(DashboardProxiesPageSolid, { tr });
    await screen.findByText('Residential');

    await fireEvent.click(screen.getByRole('button', { name: 'Bulk add' }));
    const list = screen.getByRole('textbox', { name: 'Proxy list' });
    await fireEvent.input(list, { target: { value: '10.0.0.1:8080\nhttps://proxy.example:8443' } });
    expect(screen.getByRole('button', { name: 'Create 2 proxies' }).disabled).toBe(false);
    await fireEvent.click(screen.getByRole('button', { name: 'Create 2 proxies' }));

    expect(bulkCreate).toHaveBeenCalledOnce();
    expect(await screen.findByText('Created 2 proxies.')).toBeTruthy();
  });

  test('proxy delete dialog confirms deletion and reloads the list', async () => {
    vi.spyOn(proxyApi, 'proxies').mockResolvedValue(proxies);
    vi.spyOn(proxyApi, 'proxyOptions').mockResolvedValue({ proxies: [], next_cursor: null });
    const deleteProxy = vi.spyOn(proxyApi, 'deleteProxy').mockResolvedValue(undefined);
    renderSolid(DashboardProxiesPageSolid, { tr });
    await screen.findByText('Residential');

    await fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    expect(await screen.findByRole('heading', { name: 'Delete proxy' })).toBeTruthy();
    expect(screen.getByText('Delete Residential? This cannot be undone.')).toBeTruthy();
    await fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!);
    expect(deleteProxy).toHaveBeenCalledWith('proxy-a');
    expect(await screen.findByText('Residential')).toBeTruthy();
  });
});
