import { fireEvent, screen } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import OverviewRequests from '../../../src/features/overview/OverviewRequests';
import type { Translate } from '../../../src/lib/format';
import type { RequestLog } from '../../../src/lib/types';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const log = (id: string, overrides: Partial<RequestLog>): RequestLog => ({
  id, request_id: id, model: `model-${id}`, status: 200, duration_ms: 420,
  input_tokens: 120, output_tokens: 80, created_at: '2026-09-15 07:14:00', ...overrides,
});
const requests = [
  log('ok', { cached_tokens: 64, cost_micro_usd: 125_000, duration_ms: 1500 }),
  log('failed', { status: 502 }),
];
const rows = () => [...document.querySelectorAll('tbody tr')].map((row) => row.textContent ?? '');

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('overview recent requests', () => {
  test('a row shows cost, cached tokens and latency', () => {
    renderSolid(OverviewRequests, { tr, locale: 'en', requests, onNavigate: vi.fn() });
    const row = rows().find((text) => text.includes('model-ok'));
    expect(row).toContain('1.50 s');
    expect(row).toContain('64');
    expect(row).toMatch(/\$0\.125/);
  });

  test('the status filter keeps only matching requests', async () => {
    renderSolid(OverviewRequests, { tr, locale: 'en', requests, onNavigate: vi.fn() });
    expect(rows()).toHaveLength(2);
    await fireEvent.click(screen.getByRole('button', { name: 'Errors' }));
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain('model-failed');
  });

  test('the model search narrows the list', async () => {
    renderSolid(OverviewRequests, { tr, locale: 'en', requests, onNavigate: vi.fn() });
    await fireEvent.input(screen.getByPlaceholderText('Filter by model'), { target: { value: 'model-ok' } });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain('model-ok');
  });

  test('view all opens the requests page', async () => {
    const onNavigate = vi.fn();
    renderSolid(OverviewRequests, { tr, locale: 'en', requests, onNavigate });
    await fireEvent.click(screen.getByRole('button', { name: 'View all' }));
    expect(onNavigate).toHaveBeenCalledWith('requests');
  });
});
