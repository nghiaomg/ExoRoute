import assert from 'node:assert/strict';
import test from 'node:test';
import { flowEdgePath, flowLayout, flowProviders, visibleFlowProviders, NODE_HEIGHT } from '../src/features/requests/flow/request-flow.model';
import { fitView, zoomAt, MAX_SCALE, MIN_SCALE } from '../src/features/requests/flow/request-flow.viewport';
import type { ProviderBreakdown } from '../src/lib/types/statistics';

const row = (provider: string | null, requests: number): ProviderBreakdown => ({
  provider, requests, successes: requests, success_rate: 100, average_latency_ms: 200, input_tokens: 0, output_tokens: 0,
  cost_micro_usd: null, cost_reported_micro_usd: 0, cost_events: 0, missing_cost_events: 0,
});
const configured = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, name: id.toUpperCase(), enabled: id !== 'f' }));

test('providers are ranked by live streams, then traffic, and carry counts and share', () => {
  const providers = flowProviders({ rows: [row('a', 10), row('b', 30), row(null, 5)], configured, liveProviderIds: ['a', 'a', undefined, 'c'], totalRequests: 40 });
  assert.deepEqual(providers.map((p) => [p.id, p.requests, p.active]), [['a', 10, 2], ['c', 0, 1], ['b', 30, 0]]);
  assert.equal(providers[2].share, 75);
  assert.equal(providers[1].successRate, null);
});

test('with no traffic the enabled configured providers are shown', () => {
  const providers = flowProviders({ rows: [], configured, liveProviderIds: [], totalRequests: 0 });
  assert.deepEqual(providers.map((p) => p.id), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(providers[0].share, null);
});

test('the top three stream counts take the first slots and the rest fold into the fourth', () => {
  const live = ['e', 'e', 'e', 'd', 'd', 'c'];
  const providers = flowProviders({ rows: ['a', 'b', 'c', 'd', 'e'].map((id, i) => row(id, 50 - i)), configured, liveProviderIds: live, totalRequests: 240 });
  const collapsed = visibleFlowProviders(providers, false);
  assert.deepEqual(collapsed.shown.map((p) => p.id), ['e', 'd', 'c']);
  assert.equal(collapsed.hidden, 2);
  assert.deepEqual(visibleFlowProviders(providers, true).shown.map((p) => p.id), ['e', 'd', 'c', 'a', 'b']);
});

test('layout stacks targets around a centred source and edges join node sides', () => {
  const layout = flowLayout(['x', 'y', 'z', 'w']);
  assert.equal(layout.client.y, (layout.height - NODE_HEIGHT) / 2);
  assert.equal(layout.targets[0].y, 0);
  const path = flowEdgePath(layout.client, layout.gateway);
  assert.ok(path.startsWith(`M ${layout.client.width} ${layout.client.y + NODE_HEIGHT / 2} C`));
  assert.ok(path.endsWith(`${layout.gateway.x} ${layout.gateway.y + NODE_HEIGHT / 2}`));
});

test('zoom is bounded and keeps the pointed position still; fit never shrinks below readable', () => {
  const view = zoomAt({ x: 0, y: 0, scale: 1 }, 2, 100, 50);
  assert.equal(view.scale, MAX_SCALE);
  assert.equal((100 - view.x) / view.scale, 100);
  assert.equal(zoomAt(view, 0.01, 0, 0).scale, MIN_SCALE);
  assert.equal(fitView({ width: 1050, height: 400 }, 360).scale, 0.55);
  assert.equal(fitView({ width: 1050, height: 400 }, 2000).scale, 1);
});

test('narrow canvases stack targets below the gateway on a shared trunk', () => {
  const layout = flowLayout(['x', 'y'], true);
  assert.ok(layout.gateway.y > layout.client.y && layout.targets[0].y > layout.gateway.y);
  assert.equal(layout.height, layout.targets[1].y + NODE_HEIGHT);
  assert.ok(layout.width <= 300);
  assert.ok(flowEdgePath(layout.gateway, layout.targets[1], true).endsWith(`${layout.targets[1].x} ${layout.targets[1].y + NODE_HEIGHT / 2}`));
});
