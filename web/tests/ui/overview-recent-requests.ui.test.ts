import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const component = readFileSync(resolve(process.cwd(), 'src/features/overview/OverviewRequests.tsx'), 'utf8');

describe('overview recent requests layout', () => {
  test('uses a table layout for row alignment', () => {
    expect(component).toContain('<table>');
    expect(component).toContain('overflow-x-auto');
  });
  test('renders status badges with tabular numbers', () => {
    expect(component).toContain("outcome(request) === 'ok' ? 'text-ink-2' : 'text-fail'");
    expect(component).toContain('font-[family-name:var(--mono)]');
  });
  test('renders token and latency cells with tabular numbers', () => {
    expect(component).toContain('text-right tabular-nums');
    expect(component).toContain('const latency');
  });
  test('shows cached tokens and cost for each request', () => {
    expect(component).toContain("props.tr('Cost')");
    expect(component).toContain('formatCostMicroUsd(request.cost_micro_usd');
    expect(component).toContain("(request.cached_tokens ?? 0) > 0");
  });
  test('offers status filters and model search', () => {
    expect(component).toContain('Filter by status');
    expect(component).toContain('Filter by model');
  });
  test('offers view-all navigation', () => {
    expect(component).toContain('View all');
  });
  test('uses theme tokens instead of important overrides', () => {
    expect(component).not.toContain('!important');
    expect(component).toContain('aria-pressed:bg-solid');
  });
});
