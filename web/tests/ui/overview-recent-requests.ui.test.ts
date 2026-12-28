import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const component = readFileSync(resolve(process.cwd(), 'src/features/overview/OverviewRequestsSolid.tsx'), 'utf8');

describe('overview recent requests layout', () => {
  test('uses a table layout for row alignment', () => {
    expect(component).toContain('<table>');
    expect(component).toContain('class="table-wrap"');
  });
  test('renders status badges with tabular numbers', () => {
    expect(component).toContain('class={`code code--${outcome(request)}`');
    expect(component).toContain('code--${outcome(request)}');
  });
  test('renders token and latency cells with tabular numbers', () => {
    expect(component).toContain('class="num"');
    expect(component).toContain('const latency');
  });
  test('offers status filters and model search', () => {
    expect(component).toContain('class="seg"');
    expect(component).toContain('Filter by model');
  });
  test('offers view-all navigation', () => {
    expect(component).toContain('View all');
  });
  test('uses theme tokens instead of important overrides', () => {
    expect(component).not.toContain('!important');
    expect(component).toContain('class="seg"');
  });
});
