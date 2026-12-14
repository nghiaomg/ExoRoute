import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const component = readFileSync(
  resolve(process.cwd(), 'src/features/overview/OverviewRequests.svelte'),
  'utf8',
);

describe('overview recent requests layout (M86)', () => {
  test('uses fixed CSS grid columns for row alignment', () => {
    expect(component).toContain('grid-template-columns: 48px minmax(0, 1fr) auto 116px 72px');
    expect(component).toContain('align-items: center');
    expect(component).toContain('gap: 10px');
  });

  test('centers status badge in 44x24 pill with tabular-nums', () => {
    expect(component).toContain('display: inline-flex');
    expect(component).toContain('align-items: center');
    expect(component).toContain('justify-content: center');
    expect(component).toContain('width: 44px');
    expect(component).toContain('height: 24px');
    expect(component).toContain('border-radius: var(--radius-sm, 6px)');
    expect(component).toContain('font-variant-numeric: tabular-nums');
  });

  test('right-aligns tabular token and latency cells with nowrap', () => {
    expect(component).toContain('text-align: end');
    expect(component).toContain('white-space: nowrap');
    expect(component).toContain('tabular-nums');
  });

  test('flat 8px radius filter controls', () => {
    expect(component).toContain('border-radius: var(--radius-md, 8px)');
    expect(component).toContain('height: 32px');
  });

  test('contains cache hit, view all and filter by model', () => {
    expect(component).toContain('Cache hit');
    expect(component).toContain('View all');
    expect(component).toContain('Filter by model');
  });

  test('zero important overrides', () => {
    expect(component).not.toContain('!important');
  });
});
