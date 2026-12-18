import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, test } from 'vitest';
import OverviewTrendChart from '../../src/features/overview/OverviewTrendChart.svelte';
import { statisticsFixture } from './support/statistics';
import { trendPoints } from '../../src/features/overview/overview.data';
import type { RequestStatistics, Translate } from '../../src/lib/types';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

function statsWithSeries(requests: number[], failures: number[] = []): RequestStatistics {
  const points = requests.map((value, i) => ({
    start: `2026-11-07 ${String(i).padStart(2, '0')}:00:00`,
    requests: value,
    successes: value - (failures[i] ?? 0),
    failures: failures[i] ?? 0,
    input_tokens: value * 10,
    output_tokens: value * 5,
    average_latency_ms: 100 + i * 10,
    cost_micro_usd: null,
    cost_reported_micro_usd: 0,
    cost_events: 0,
    missing_cost_events: 0,
  }));
  return statisticsFixture({ series: { points, bucket_seconds: 3600, truncated: false } });
}

function renderChart(stats: RequestStatistics) {
  return render(OverviewTrendChart, { props: { tr, locale: 'en', stats } });
}

describe('OverviewTrendChart', () => {
  test('pointer move over any part of the plot activates the nearest bar', async () => {
    const { container } = renderChart(statsWithSeries([10, 20, 30]));
    const svg = container.querySelector<SVGSVGElement>('.trend-svg');
    expect(svg).toBeTruthy();
    // jsdom has no layout: stub the plot box so clientX maps into viewBox px.
    svg!.getBoundingClientRect = () =>
      ({ x: 0, y: 0, left: 0, top: 0, right: 480, bottom: 150, width: 480, height: 150, toJSON: () => ({}) }) as DOMRect;
    const ev = new MouseEvent('pointermove', { bubbles: true }); Object.defineProperty(ev, 'clientX', { value: 470 }); svg!.dispatchEvent(ev); await new Promise((r) => setTimeout(r, 0));
    expect(container.querySelector('.hover-readout')!.textContent).toContain('30');
    expect(svg!.querySelector('.segment.active-segment')?.getAttribute('aria-label')).toContain('30');
    await fireEvent.pointerLeave(svg!);
    expect(container.querySelector('.hover-readout')!.textContent).toBe('');
  });

  test('no capped height and a measured viewBox: the plot fills the card width', () => {
    const { container } = renderChart(statsWithSeries([10, 20, 30]));
    const svg = container.querySelector('.trend-svg');
    expect(svg).toBeTruthy();
    // 480 is the jsdom fallback: bind:clientWidth reports 0 without layout,
    // so vbW must keep the fallback instead of collapsing to a 0-wide viewBox.
    expect(svg!.getAttribute('viewBox')).toBe('0 0 480 150');
    expect(svg!.getAttribute('preserveAspectRatio')).toBe('none');
    expect(container.querySelector('.trend-wrap')).toBeTruthy();
  });

  test('requests stack successes under failures with a legend', () => {
    const { container } = renderChart(statsWithSeries([10, 20, 30], [1, 2, 3]));
    const segments = container.querySelectorAll('.segment');
    // Two stacked segments per bucket, not a single line/area series.
    expect(segments.length).toBe(6);
    expect(container.querySelector('.trend-svg .area')).toBeNull();
    expect(container.querySelector('.trend-svg .line')).toBeNull();
    expect(container.querySelector('.chart-legend')!.textContent).toContain('Successful');
    expect(container.querySelector('.chart-legend')!.textContent).toContain('Errors');
    // Segment heights follow the values: peak bucket (30) is taller than the first (10).
    const heights = [...segments].map((s) => Number(s.getAttribute('height')));
    const firstTotal = heights[0] + heights[1];
    const lastTotal = heights[4] + heights[5];
    expect(lastTotal).toBeGreaterThan(firstTotal);
  });

  test('metric pills switch the stacked series', async () => {
    const { container } = renderChart(statsWithSeries([10, 20, 30]));
    await fireEvent.click(screen.getByRole('button', { name: 'Tokens' }));
    expect(screen.getByRole('button', { name: 'Tokens' }).getAttribute('aria-pressed')).toBe('true');
    // tokens = input + output = 15x requests, so the last point reads 450.
    expect(container.querySelector('.trend-svg')!.getAttribute('aria-label')).toContain('450');
    expect(container.querySelector('.chart-legend')!.textContent).toContain('Input tokens');
    expect(container.querySelector('.chart-legend')!.textContent).toContain('Output tokens');
    await fireEvent.click(screen.getByRole('button', { name: 'Latency' }));
    // Latency is a single series: one bar per bucket and no stacked legend.
    expect(container.querySelectorAll('.segment').length).toBe(3);
    expect(container.querySelector('.chart-legend')).toBeNull();
  });

  test('single point renders one stacked bar without a broken outline', () => {
    const { container } = renderChart(statsWithSeries([7]));
    expect(container.querySelectorAll('.segment').length).toBe(2);
    expect(container.querySelector('.trend-svg .area')).toBeNull();
    expect(container.querySelector('.trend-svg .line')).toBeNull();
  });


  test('requests and tokens stack by model when the snapshot carries layers', async () => {
    const stats = statisticsFixture({
      series: {
        points: [
          { start: '2026-11-07 00:00:00', requests: 10, successes: 9, failures: 1, input_tokens: 100, output_tokens: 50, average_latency_ms: 100, cost_micro_usd: null, cost_reported_micro_usd: 0, cost_events: 0, missing_cost_events: 0 },
          { start: '2026-11-07 01:00:00', requests: 20, successes: 18, failures: 2, input_tokens: 200, output_tokens: 100, average_latency_ms: 110, cost_micro_usd: null, cost_reported_micro_usd: 0, cost_events: 0, missing_cost_events: 0 },
        ],
        models: [[8, 12], [2, 6], [0, 2]],
        model_labels: ['openai/gpt-5', 'anthropic/claude', ''],
        model_tokens: [[120, 180], [30, 90], [0, 30]],
        model_latency_ms_num: [[800, 1320], [200, 660], [0, 220]],
        bucket_seconds: 3600,
        truncated: false,
      },
    });
    const { container } = renderChart(stats);
    // Three model layers per bucket, busiest first, folded remainder last.
    expect(container.querySelectorAll('.segment').length).toBe(6);
    const legend = container.querySelector('.chart-legend')!.textContent;
    expect(legend).toContain('openai/gpt-5');
    expect(legend).toContain('anthropic/claude');
    expect(legend).toContain('Other models');
    expect(legend).not.toContain('Successful');
    await fireEvent.click(screen.getByRole('button', { name: 'Tokens' }));
    expect(container.querySelectorAll('.segment').length).toBe(6);
    await fireEvent.click(screen.getByRole('button', { name: 'Latency' }));
    // Latency stacks too, as request-weighted contributions: three layers
    // per bucket summing back to the bucket mean (100 and 110 ms).
    expect(container.querySelectorAll('.segment').length).toBe(6);
    expect(container.querySelector('.chart-legend')!.textContent).toContain('openai/gpt-5');
    const latencySegments = [...container.querySelectorAll('.segment')].map((s) => Number(s.getAttribute('height')));
    const firstMeanHeight = latencySegments[0] + latencySegments[1] + latencySegments[2];
    const secondMeanHeight = latencySegments[3] + latencySegments[4] + latencySegments[5];
    expect(firstMeanHeight).toBeLessThan(secondMeanHeight);
    expect(firstMeanHeight / secondMeanHeight).toBeCloseTo(100 / 110, 5);
  });
  test('empty series shows the empty state', () => {
    const { container } = renderChart(statisticsFixture());
    expect(container.querySelector('.chart-empty')!.textContent).toContain('No data in this window');
    expect(container.querySelector('.trend-svg')).toBeNull();
  });

  test.each([
    ['1d', 24],
    ['7d', 7],
    ['30d', 30],
  ] as const)('range %s renders one column per backend bucket (%s columns)', (range, count) => {
    const requests = Array.from({ length: count }, (_v, i) => i + 1);
    const points = trendPoints(statsWithSeries(requests), 'requests');
    expect(points).toHaveLength(count);
    expect(points.map((point) => point.requests)).toEqual(requests);
    expect(points[0].requests).toBe(1);
    expect(points[count - 1].requests).toBe(count);
    void range;
  });

  test('24 hourly buckets stay 24 columns instead of folding to 12', () => {
    const points = trendPoints(statsWithSeries(Array.from({ length: 24 }, (_v, i) => i + 1)), 'requests');
    expect(points).toHaveLength(24);
  });
});
