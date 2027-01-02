import { fireEvent, screen } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import claudeLogo from '../../../../assets/models/claude.svg?url';
import openRouterLogo from '../../../../assets/providers/openrouter.webp?url';
import DashboardRequestsPage from '../../../src/features/requests/DashboardRequestsPage';
import { overviewApi, providerApi, requestApi, statisticsApi } from '../../../src/lib/api';
import type { RequestLog } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const row: RequestLog = {
  id: 'req-1',
  request_id: 'req-1',
  model: 'anthropic/claude',
  provider_id: 'p-anthropic',
  api_key_name: 'Main key',
  route_alias: 'claude-route',
  client_protocol: 'anthropic',
  status: 500,
  duration_ms: 5000,
  input_tokens: 1200,
  output_tokens: 80,
  cached_tokens: 200,
  cost_micro_usd: 4200,
  error: 'provider exploded',
  created_at: new Date().toISOString(),
};

const subqRow: RequestLog = {
  id: 'req-subq',
  request_id: 'req-subq',
  model: 'subq-savant-1.4',
  provider_id: 'p-subq',
  client_protocol: 'chat_completions',
  status: 200,
  duration_ms: 120,
  created_at: new Date().toISOString(),
};

function setup(rows: RequestLog[] = [row, subqRow]) {
  vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation(async () => {});
  vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: rows, next_cursor: null, page_size: 50 });
  vi.spyOn(providerApi, 'providers').mockResolvedValue([
    { id: 'p-anthropic', name: 'Model relay', adapter_id: 'openrouter' } as never,
    { id: 'p-subq', name: 'SubQ', adapter_id: 'subq' } as never,
  ]);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());
  return render(DashboardRequestsPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('requests detail drawer', () => {
  test('opens with four tabs and a reconstructed request panel', async () => {
    setup();
    const target = await screen.findByText('anthropic/claude');
    await fireEvent.click(target.closest('tr') as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.querySelectorAll('[role="tab"]').length).toBe(4);
    expect(dialog.querySelector('.json-block')).not.toBeNull();
    expect(dialog.textContent).toContain('provider exploded');
  });

  test('switches to response, details and timing panels', async () => {
    setup();
    await fireEvent.click((await screen.findByText('anthropic/claude')).closest('tr') as HTMLElement);
    const dialog = await screen.findByRole('dialog');

    await fireEvent.click(screen.getByRole('tab', { name: 'Response' }));
    expect(dialog.querySelector('.error-box')?.textContent).toContain('provider exploded');

    await fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
    expect(dialog.querySelectorAll('table').length).toBe(2);

    await fireEvent.click(screen.getByRole('tab', { name: 'Timing' }));
    expect(dialog.querySelector('.timing-stack')).not.toBeNull();
  });

  test('stat cards own their surface without a nested metrics frame', async () => {
    const { container } = setup();
    await screen.findByText('anthropic/claude');
    const cards = container.querySelectorAll('.stats-card');
    expect(cards.length).toBe(8);
    expect(container.querySelector('.metrics')).toBeNull();
    for (const card of cards) {
      expect(card.parentElement?.classList.contains('grid')).toBe(true);
      expect(card.parentElement?.classList.contains('grid-cols-1')).toBe(true);
      expect(card.parentElement?.classList.contains('min-[721px]:grid-cols-2')).toBe(true);
      expect(card.parentElement?.classList.contains('min-[1081px]:grid-cols-4')).toBe(true);
      expect(card.parentElement?.classList.contains('metrics')).toBe(false);
    }
  });

  test('keeps the model family logo separate from the provider logo', async () => {
    setup();
    const model = await screen.findByText('anthropic/claude');
    const row = model.closest('tr');
    expect(row?.querySelector('.req-model img')?.getAttribute('src')).toBe(claudeLogo);
    expect(row?.querySelector('.req-provider img')?.getAttribute('src')).toBe(openRouterLogo);
    expect(row?.querySelector('.req-provider')?.textContent?.trim()).toBe('Model relay');
  });

  test('shows the SubQ logo on SubQ model rows', async () => {
    setup();
    const target = await screen.findByText('subq-savant-1.4');
    const logo = target.closest('tr')?.querySelector('img.req-model-logo');
    expect(decodeURIComponent(logo?.getAttribute('src') ?? '')).toContain("aria-label='SubQ'");
  });

  test('lists each attempt of a failed-over request', async () => {
    setup([{ ...row, status: 200, error: null, first_output_ms: 4000, attempt_log: [
      { provider_id: 'p-subq', model: 'first', upstream_protocol: 'messages', status: 502, at_ms: 1000, error: 'upstream down' },
      { provider_id: 'p-anthropic', model: 'second', upstream_protocol: 'messages', status: 200, at_ms: 5000 },
    ] }]);
    await fireEvent.click((await screen.findByText('anthropic/claude')).closest('tr') as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    await fireEvent.click(screen.getByRole('tab', { name: 'Timing' }));
    const steps = dialog.querySelectorAll('ol li');
    expect(steps.length).toBe(2);
    expect(steps[0].textContent).toContain('SubQ');
    expect(steps[0].textContent).toContain('upstream down');
    expect(steps[1].textContent).toContain('Model relay');
  });
});
