import { fireEvent, screen, waitFor, within } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import DashboardRequestsPage from '../../../src/features/requests/DashboardRequestsPage';
import { overviewApi, providerApi, requestApi, statisticsApi } from '../../../src/lib/api';
import type { RequestLiveRow, RequestLog, RequestLogPage } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const HIDDEN_COLUMNS_KEY = 'exoroute:requests:hidden_columns';

function page(requests: RequestLog[] = []): RequestLogPage {
  return { requests, next_cursor: null, page_size: 50 };
}

const baseRow: RequestLog = {
  id: 'log-1',
  model: 'openai/gpt-5',
  route_alias: 'combo/served-model',
  provider_id: 'p-1',
  api_key_name: 'Main key',
  // The page filters rows outside its default 24-hour window, so the fixture
  // must carry a fresh timestamp rather than a pinned date.
  created_at: new Date(Date.now() - 60_000).toISOString(),
  status: 200,
  duration_ms: 120,
  input_tokens: 100,
  output_tokens: 20,
};

function row(overrides: Partial<RequestLog>): RequestLog {
  return { ...baseRow, ...overrides };
}

function provider(id: string, name: string) {
  return {
    id,
    name,
    adapter_id: 'generic',
    base_url: 'http://127.0.0.1:9/v1',
    enabled: true,
    auth_type: 'none',
    preferred_protocol: 'chat_completions',
    supported_protocols: ['chat_completions'],
  };
}

function mockApi(requests: RequestLog[]): void {
  vi.spyOn(requestApi, 'requests').mockResolvedValue(page(requests));
  vi.spyOn(providerApi, 'providers').mockResolvedValue([provider('p-1', 'OpenAI')]);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());
  vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation(async () => {});
}

function renderPage(requests: RequestLog[] = []): ReturnType<typeof render> {
  mockApi(requests);
  return render(DashboardRequestsPage, {
    props: { tr, locale: 'en', onConnectionChange: () => {} },
  });
}

function headers(): Array<string | undefined> {
  return Array.from(document.querySelectorAll('table thead th')).map((th) => th.textContent?.trim());
}
function chipIn(row: Element | null | undefined, title: string): Element | undefined {
  return Array.from(row?.querySelectorAll('span[title]') ?? []).find((el) => el.getAttribute('title') === title);
}
function chipText(row: Element | null | undefined, title: string): string | undefined {
  return chipIn(row, title)?.textContent?.trim();
}

async function openHideMenu(): Promise<void> {
  const trigger = document.querySelector('.req-vis-trigger') as HTMLElement;
  await fireEvent.click(trigger);
  await waitFor(() => expect(document.querySelector('.req-vis-dropdown')).not.toBeNull());
}

async function toggleCheckbox(name: string): Promise<void> {
  const checkbox = screen.getByRole('checkbox', { name }) as HTMLInputElement;
  await fireEvent.click(checkbox);
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanupSolid();
  vi.restoreAllMocks();
});

describe('requests proxy chip', () => {
  test('renders proxy_name, falls back to proxy_id, and stays absent without proxy fields', async () => {
    const { container } = renderPage([
      row({ id: 'log-named', proxy_id: 'proxy-1', proxy_name: 'EU egress' }),
      row({ id: 'log-id-only', model: 'openai/gpt-4o', proxy_id: 'proxy-2', proxy_name: null }),
      row({ id: 'log-direct', model: 'anthropic/claude' }),
    ]);

    const namedRow = (await screen.findByText('openai/gpt-5')).closest('tr');
    expect(chipText(namedRow, 'EU egress')).toBe('EU egress');
    expect(chipIn(namedRow, 'EU egress')?.getAttribute('title')).toBe('EU egress');

    const idOnlyRow = screen.getByText('openai/gpt-4o').closest('tr');
    expect(chipText(idOnlyRow, 'proxy-2')).toBe('proxy-2');

    const directRow = screen.getByText('anthropic/claude').closest('tr');
    expect(chipIn(directRow, 'proxy-2') ?? chipIn(directRow, 'EU egress')).toBeUndefined();
    expect(chipIn(container, 'EU egress')).not.toBeUndefined();
  });

  test('live SSE rows render the proxy chip too', async () => {
    const liveRow: RequestLiveRow = {
      live: true,
      live_id: 'live-proxy',
      started_at_ms: Date.now(),
      model: 'live/proxy-model',
      created_at: new Date().toISOString(),
      proxy_id: 'proxy-9',
      proxy_name: 'Pool A',
    };
    vi.spyOn(requestApi, 'requests').mockResolvedValue(page([]));
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());
    vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation((onEvent) => {
      // Real SSE events land after the subscribing effect has settled; emitting
      // synchronously here would write state from inside the $effect and trip
      // Svelte's update-depth guard.
      queueMicrotask(() => {
        onEvent({ type: 'snapshot', requests: [liveRow], truncated: false, limit: 50, active_count: 1 });
      });
      return Promise.resolve();
    });
    render(DashboardRequestsPage, {
      props: { tr, locale: 'en', onConnectionChange: () => {} },
    });

    await waitFor(() => {
      const liveTr = Array.from(document.querySelectorAll('tbody tr')).find((node) => node.textContent?.includes('live/proxy-model'));
      expect(chipText(liveTr, 'Pool A')).toBe('Pool A');
    });
  });
});

describe('requests column settings', () => {
  test('toggling Provider and Key hides and restores their columns, updating the badge', async () => {
    renderPage([row({})]);
    await screen.findByText('openai/gpt-5');

    expect(headers()).toContain('Provider');
    expect(headers()).toContain('Key');

    await openHideMenu();
    await toggleCheckbox('Provider');
    expect(headers()).not.toContain('Provider');
    // The Key column is untouched by the Provider toggle.
    expect(screen.queryByText('Main key')).not.toBeNull();

    await toggleCheckbox('Key');
    expect(headers()).not.toContain('Key');
    expect(screen.queryByText('Main key')).toBeNull();

    expect(document.querySelector('.req-vis-badge')?.textContent).toBe('2');
    // The menu stays open so several columns can be toggled in one pass.
    expect(document.querySelector('.req-vis-dropdown')).not.toBeNull();

    await toggleCheckbox('Provider');
    await toggleCheckbox('Key');
    expect(headers()).toContain('Provider');
    expect(headers()).toContain('Key');
    expect(screen.getByText('Main key')).not.toBeNull();
    expect(document.querySelector('.req-vis-badge')).toBeNull();
  });

  test('the Combo toggle hides only the combo chip while its cell and columns remain', async () => {
    renderPage([row({})]);
    await screen.findByText('openai/gpt-5');

    expect(chipText(screen.getByText('openai/gpt-5').closest('tr'), 'combo/served-model')).toBe('combo/served-model');
    expect(document.querySelectorAll('table thead th').length).toBe(8);

    await openHideMenu();
    await toggleCheckbox('Combo');

    const updatedRow = screen.getByText('openai/gpt-5').closest('tr');
    expect(chipIn(updatedRow, 'combo/served-model')).toBeUndefined();
    // Combo is a chip inside the model cell, not a column: nothing disappears.
    expect(document.querySelectorAll('table thead th').length).toBe(8);
    expect(updatedRow?.textContent).toContain('openai/gpt-5');
    expect(headers()).toContain('Provider');
    expect(headers()).toContain('Key');

    await toggleCheckbox('Combo');
    expect(chipText(screen.getByText('openai/gpt-5').closest('tr'), 'combo/served-model')).toBe('combo/served-model');
  });

  test('the proxy chip is never hidden by the visibility toggles', async () => {
    renderPage([row({ proxy_id: 'proxy-1', proxy_name: 'EU egress' })]);
    await screen.findByText('openai/gpt-5');

    await openHideMenu();
    await toggleCheckbox('Provider');
    await toggleCheckbox('Key');
    await toggleCheckbox('Combo');

    const rowEl = screen.getByText('openai/gpt-5').closest('tr');
    expect(chipText(rowEl, 'EU egress')).toBe('EU egress');
    // Only the always-present columns remain: Time, Status, Model, Latency, Tokens, Cost.
    expect(document.querySelectorAll('table thead th').length).toBe(6);
  });

  test('the hidden-columns choice persists across remount and garbage falls back to defaults', async () => {
    const first = renderPage([row({})]);
    await screen.findByText('openai/gpt-5');
    await openHideMenu();
    await toggleCheckbox('Provider');
    expect(JSON.parse(localStorage.getItem(HIDDEN_COLUMNS_KEY) ?? '{}').hidden.provider).toBe(true);
    first.unmount();

    mockApi([row({})]);
    const second = render(DashboardRequestsPage, {
      props: { tr, locale: 'en', onConnectionChange: () => {} },
    });
    await waitFor(() => expect(screen.queryByText('openai/gpt-5')).not.toBeNull());
    expect(headers()).not.toContain('Provider');
    expect(headers()).toContain('Key');
    expect(document.querySelector('.req-vis-badge')?.textContent).toBe('1');
    second.unmount();

    // Stored garbage must not hide anything the user never asked to hide.
    localStorage.setItem(HIDDEN_COLUMNS_KEY, 'not-json');
    mockApi([row({})]);
    render(DashboardRequestsPage, {
      props: { tr, locale: 'en', onConnectionChange: () => {} },
    });
    await waitFor(() => expect(screen.queryByText('openai/gpt-5')).not.toBeNull());
    expect(headers()).toContain('Provider');
    expect(headers()).toContain('Key');
    expect(document.querySelectorAll('table thead th').length).toBe(8);
  });

  test('reorders columns, retains the order on reload, and restores defaults', async () => {
    const first = renderPage([row({})]);
    await screen.findByText('openai/gpt-5');
    await openHideMenu();
    await fireEvent.click(screen.getByRole('button', { name: 'Provider: Move up' }));
    await toggleCheckbox('Tokens');
    expect(headers()).toEqual(['Model', 'Time', 'Provider', 'Status', 'Key', 'Latency', 'Cost']);
    first.unmount();

    renderPage([row({})]);
    await screen.findByText('openai/gpt-5');
    expect(headers()).toEqual(['Model', 'Time', 'Provider', 'Status', 'Key', 'Latency', 'Cost']);
    await openHideMenu();
    await fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(headers()).toEqual(['Model', 'Time', 'Status', 'Provider', 'Key', 'Latency', 'Tokens', 'Cost']);
  });

  test('uses the same visibility choices in mobile cards', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      matches: query === '(max-width: 720px)', media: query, onchange: null,
      addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(),
      removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
    const { container } = renderPage([row({})]);
    const mobile = within(container.querySelector('.req-mobile-list') as HTMLElement);
    expect(await mobile.findByText('Main key')).toBeTruthy();
    await openHideMenu();
    await toggleCheckbox('Key');
    await toggleCheckbox('Tokens');
    await toggleCheckbox('Combo');
    expect(mobile.queryByText('Main key')).toBeNull();
    expect(mobile.queryByText('Input')).toBeNull();
    expect(mobile.queryByText('combo/served-model')).toBeNull();
    expect(mobile.getByText('openai/gpt-5')).toBeTruthy();
  });

  test('Escape and outside click close the menu', async () => {
    renderPage([row({})]);
    await screen.findByText('openai/gpt-5');

    await openHideMenu();
    await fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(document.querySelector('.req-vis-dropdown')).toBeNull());
    expect(document.activeElement).toBe(document.querySelector('.req-vis-trigger'));

    await openHideMenu();
    await fireEvent.click(document.body);
    await waitFor(() => expect(document.querySelector('.req-vis-dropdown')).toBeNull());
    expect(document.querySelector('.req-vis-trigger')?.getAttribute('aria-expanded')).toBe('false');
  });

  test('seeding storage with both columns hidden collapses the empty-state colspan', async () => {
    localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify({ provider: true, key: true, combo: false }));
    renderPage([]);
    await waitFor(() => expect(document.querySelector('.empty-state')).not.toBeNull());
    expect(headers()).not.toContain('Provider');
    expect(headers()).not.toContain('Key');
    expect(document.querySelector('table td[colspan]')?.getAttribute('colspan')).toBe('6');
  });
});
