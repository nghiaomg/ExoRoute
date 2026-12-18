import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const componentPath = resolve(process.cwd(), 'src/features/overview/OverviewRequests.svelte');
const read = () => readFileSync(componentPath, 'utf8');

describe('overview recent requests layout (M86)', () => {
  test('renders status, model, tokens and latency from the shared row shape', () => {
    const component = read();
    expect(component).toContain('Recent Requests');
    expect(component).toContain('Filter by model');
    expect(component).toContain('Cache hit');
    expect(component).toContain('formatTokenCount');
  });

  test('status pill, tabular numbers and right-aligned cells stay in global CSS', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/overview-control-center.css'), 'utf8');
    expect(css).toContain('.recent-row');
    expect(css).toContain('.cache-badge');
    expect(css).toContain('tabular-nums');
  });

  test('latency over one second renders as grouped seconds, not raw ms', () => {
    const component = read();
    expect(component).toContain('duration_ms >= 1000');
    expect(component).toContain('(r.duration_ms / 1000).toFixed(2)');
    expect(component).toContain("formatCount(r.duration_ms, locale)");
  });

  test('View all carries the local status/model filter into the Requests page', () => {
    const component = read();
    expect(component).toContain('pendingRequestFilter.set');
    expect(component).toContain("status === 'errors'");
    expect(component).toContain("status: 'failure'");
    expect(component).toContain('onclick={viewAll}');
  });

  test('zero important overrides', () => {
    expect(read()).not.toContain('!important');
  });
});
