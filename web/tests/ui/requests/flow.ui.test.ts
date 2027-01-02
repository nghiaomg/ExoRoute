import { fireEvent, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardRequestsPage from '../../../src/features/requests/DashboardRequestsPage';
import { comboApi, overviewApi, providerApi, requestApi, statisticsApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import type { RequestLiveEvent } from '../../../src/lib/types';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const ids = ['p1', 'p2', 'p3', 'p4', 'p5'];

function setup(combos: unknown[] = []) {
  vi.spyOn(comboApi, 'combos').mockResolvedValue(combos as never);
  let emit: (event: RequestLiveEvent) => void = () => {};
  vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation(async (onEvent) => { emit = onEvent; });
  const requests = vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
  vi.spyOn(providerApi, 'providers').mockResolvedValue(ids.map((id) => ({ id, name: `Provider ${id}`, adapter_id: 'generic', enabled: true }) as never));
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({
    total_requests: 150,
    providers: {
      truncated: false,
      rows: ids.map((id, index) => ({
        provider: id, requests: 50 - index * 10, successes: 50 - index * 10, success_rate: 100, average_latency_ms: 120,
        input_tokens: 0, output_tokens: 0, cost_micro_usd: null, cost_reported_micro_usd: 0, cost_events: 0, missing_cost_events: 0,
      })),
    },
  }));
  const view = render(DashboardRequestsPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
  const node = (id: string) => view.container.querySelector<HTMLElement>(`[data-node="${id}"]`);
  const start = (providerId: string, liveId: string) => emit({ type: 'started', request: { live: true, live_id: liveId, started_at_ms: Date.now(), model: 'm', provider_id: providerId, created_at: new Date().toISOString() } });
  return { ...view, requests, node, start, emit: (event: RequestLiveEvent) => emit(event) };
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); localStorage.clear(); });

describe('requests flow diagram', () => {
  test('comes before the stats, which come before the request log', async () => {
    const { container } = setup();
    const diagram = container.querySelector('.request-flow')!;
    const stats = container.querySelector('.stats-card')!;
    const log = container.querySelector('.requests-log-panel')!;
    expect(diagram.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(stats.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('selecting a provider node filters the requests and the gateway clears it', async () => {
    const { node, requests } = setup();
    await waitFor(() => expect(node('p:p1')?.textContent).toContain('Provider p1'));
    fireEvent.click(node('p:p1')!);
    await waitFor(() => expect(requests).toHaveBeenLastCalledWith(expect.objectContaining({ provider_id: 'p1' }), expect.anything()));
    expect(node('p:p1')!.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(node('gateway')!);
    await waitFor(() => expect(requests).toHaveBeenLastCalledWith(expect.objectContaining({ provider_id: undefined }), expect.anything()));
  });

  test('extra providers are folded into one node that expands', async () => {
    const { node, container } = setup();
    await waitFor(() => expect(node('more')?.textContent).toBe('Show 2 more'));
    expect(container.querySelectorAll('[data-node^="p:"]').length).toBe(3);
    fireEvent.click(node('more')!);
    await waitFor(() => expect(container.querySelectorAll('[data-node^="p:"]').length).toBe(5));
    expect(container.querySelectorAll('.request-flow-edge').length).toBe(6);
  });

  test('live streams re-rank the slots without remounting nodes that stay on top', async () => {
    const { node, start } = setup();
    await waitFor(() => expect(node('p:p1')?.textContent).toContain('Provider p1'));
    const first = node('p:p1')!;
    const top = first.style.top;
    start('p5', 'a');
    start('p5', 'b');
    await waitFor(() => expect(node('p:p5')?.style.top).toBe(top));
    expect(node('p:p1')).toBe(first);
    expect(first.style.top).not.toBe(top);
    expect(node('p:p3')).toBeNull();
    expect(node('more')?.textContent).toBe('Show 2 more');
  });

  test('edges are marked as streaming only where a stream is in flight, including folded providers', async () => {
    const { node, start, container } = setup();
    await waitFor(() => expect(node('p:p1')?.textContent).toContain('Provider p1'));
    const active = (id: string) => container.querySelector(`[data-edge="${id}"]`)?.getAttribute('data-active');
    expect(active('p:p1')).toBeNull();
    expect(active('more')).toBeNull();
    for (const [index, id] of ids.slice(0, 4).entries()) start(id, `s${index}`);
    await waitFor(() => expect(active('more')).toBe('true'));
    expect(active('p:p1')).toBe('true');
    expect(active('gateway')).toBe('true');
  });

  test('dragging moves the gateway but never a ranked provider, and reset restores it', async () => {
    const { node, container } = setup();
    await waitFor(() => expect(node('p:p1')).not.toBeNull());
    const canvas = container.querySelector('.request-flow-canvas')!;
    const pointer = (type: string, clientX: number) => Object.assign(new MouseEvent(type, { bubbles: true, button: 0, clientX }), { pointerId: 1 });
    const drag = (target: HTMLElement) => {
      fireEvent(target, pointer('pointerdown', 0));
      fireEvent(canvas, pointer('pointermove', 60));
      fireEvent(canvas, pointer('pointerup', 60));
      fireEvent.click(target);
    };
    const providerLeft = node('p:p1')!.style.left;
    drag(node('p:p1')!);
    expect(node('p:p1')!.style.left).toBe(providerLeft);
    expect(node('p:p1')!.getAttribute('aria-pressed')).toBe('false');
    const gatewayLeft = node('gateway')!.style.left;
    drag(node('gateway')!);
    expect(node('gateway')!.style.left).not.toBe(gatewayLeft);
    fireEvent.click(container.querySelector('[aria-label="Reset view"]')!);
    expect(node('gateway')!.style.left).toBe(gatewayLeft);
  });

  test('shows a combo between the gateway and its providers and marks the failover', async () => {
    const combos = [{ id: 'c1', name: 'fast', strategy: 'priority', accepted_protocols: [], targets: [{ provider_id: 'p1', model: 'm', priority: 0, enabled: true }, { provider_id: 'p2', model: 'm', priority: 1, enabled: true }] }];
    const { node, container, emit } = setup(combos);
    await waitFor(() => expect(node('p:p1')?.textContent).toContain('Provider p1'));
    emit({ type: 'started', request: { live: true, live_id: 'f', started_at_ms: Date.now(), route_alias: 'fast', model: 'm', provider_id: 'p1', created_at: new Date().toISOString() } });
    await waitFor(() => expect(node('c:c1')?.textContent).toContain('fast'));
    const edge = (to: string) => container.querySelector(`[data-from="c:c1"][data-edge="${to}"]`);
    expect(edge('p:p1')?.getAttribute('data-active')).toBe('true');
    emit({ type: 'updated', live_id: 'f', provider_id: 'p2', latest_log_id: null });
    await waitFor(() => expect(edge('p:p1')?.getAttribute('data-failed')).toBe('true'));
    expect(edge('p:p2')?.getAttribute('data-active')).toBe('true');
    expect(container.querySelector('.request-flow-failovers')?.textContent).toContain('fast: Provider p1 → Provider p2');
  });
});
