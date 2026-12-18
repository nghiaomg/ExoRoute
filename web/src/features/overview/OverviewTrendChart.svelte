<script lang="ts">
  import type { Translate } from '../../lib/format';
  import { formatCount } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import { trendPoints } from './overview.data';
  import type { TrendPoint } from './overview.data';
  import type { RequestStatistics } from '../../lib/types';
  interface Props { tr: Translate; locale: Locale; stats: RequestStatistics | null }
  let { tr, locale, stats }: Props = $props();
  let metric = $state<'requests' | 'tokens' | 'latency'>('requests');
  let hover = $state<number | null>(null);
  const points = $derived(stats ? trendPoints(stats, metric) : []);

  type Segment = { label: string; value: number; color: string };
  type Bar = { point: TrendPoint; segments: Segment[]; total: number; label: string };

  // Stack order is bottom-to-top, busiest model at the base so the stack
  // reads as its total height first and the dominant model anchors it. When
  // the snapshot carries per-model layers, every metric stacks by model.
  // Latency layers are request-weighted contributions (summed duration /
  // bucket requests), so the segments still sum to the bucket mean instead
  // of summing per-model means, which would lie. Snapshots without layers
  // (older rows, empty scan) keep the aggregate stacks: success/error and
  // input/output; latency then falls back to one average bar.
  // Fixed categorical palette for model layers; the last slot folds every
  // remaining model into one muted segment so the stack depth stays bounded.
  const MODEL_COLORS = ['var(--accent)', 'var(--info)', 'var(--chart-good)', 'var(--chart-warning)', '#7c3aed', '#0d9488', '#db2777', '#65a30d'];
  function modelSegments(point: TrendPoint, values: number[]): Segment[] {
    const labels = point.byModel?.labels ?? [];
    return values.map((value, i) => ({
      label: labels[i] ? labels[i] : tr('Other models'),
      value,
      color: i < MODEL_COLORS.length ? MODEL_COLORS[i] : 'var(--muted)',
    }));
  }
  const bars = $derived<Bar[]>(points.map((point) => {
    // Latency contributions are weighted by requests: each layer draws
    // duration_sum / bucket_requests, so the stack sums to the bucket mean.
    const latencyValues = point.byModel && point.requests > 0
      ? point.byModel.latencyNumerator.map((num) => num / point.requests)
      : [];
    const segments: Segment[] = point.byModel && (metric !== 'latency' || latencyValues.length > 0)
      ? modelSegments(point, metric === 'requests' ? point.byModel.requests : metric === 'tokens' ? point.byModel.tokens : latencyValues)
        : metric === 'requests'
          ? [
              { label: tr('Successful'), value: point.successes, color: 'var(--chart-good)' },
              { label: tr('Errors'), value: point.failures, color: 'var(--chart-critical)' },
            ]
          : metric === 'tokens'
            ? [
                { label: tr('Input tokens'), value: point.inputTokens, color: 'var(--accent)' },
                { label: tr('Output tokens'), value: point.outputTokens, color: 'var(--info)' },
              ]
            : [{ label: tr('Average latency'), value: point.latencyMs, color: 'var(--accent)' }];
    return { point, segments, total: segments.reduce((sum, s) => sum + s.value, 0), label: point.label };
  }));
  const totals = $derived(bars.map((bar) => bar.total));
  const peak = $derived(Math.max(1, ...totals));
  const legend = $derived(bars[0]?.segments ?? []);
  const H = 150; const PAD = 8;
  // Measured like Sparkline: the viewBox spans the real card width instead
  // of letterboxing a fixed viewport. 480 is the pre-layout/jsdom fallback.
  let width = $state(480);
  const vbW = $derived(width > 0 ? width : 480);
  const slot = $derived(bars.length > 0 ? (vbW - PAD * 2) / bars.length : vbW - PAD * 2);
  const barW = $derived(Math.max(2, Math.min(64, slot * 0.62)));
  function barX(i: number): number { return PAD + slot * i + (slot - barW) / 2; }
  function segY(value: number, below: number): number { return H - PAD - ((below + value) / peak) * (H - PAD * 2); }
  function segH(value: number): number { return (value / peak) * (H - PAD * 2); }
  const active = $derived(hover != null ? bars[hover] : null);
  // Hover anywhere on the plot, not only on the bars themselves: map the
  // pointer's horizontal position to the nearest bucket. Touch drag scrubs
  // the same way; touch-action: pan-y in CSS keeps vertical scrolling intact.
  function onPointerMove(event: PointerEvent & { currentTarget: SVGSVGElement }): void {
    if (bars.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const px = ((event.clientX - rect.left) / rect.width) * vbW;
    const t = bars.length <= 1 ? 0 : (px - PAD) / Math.max(1, vbW - PAD * 2);
    hover = Math.max(0, Math.min(bars.length - 1, Math.round(t * (bars.length - 1))));
  }
  function unit(m: 'requests' | 'tokens' | 'latency'): string { return m === 'latency' ? 'ms' : m === 'tokens' ? tr('Tokens') : tr('requests'); }
  function visibleSegments(bar: Bar): Segment[] {
    const positive = bar.segments.filter((seg) => seg.value > 0);
    return positive.length > 0 ? positive : bar.segments;
  }
  function segmentText(barIdx: number, seg: Segment): string {
    const bar = bars[barIdx];
    return `${bar.label}: ${seg.label} ${formatCount(seg.value, locale)} ${unit(metric)}`;
  }
</script>
<section class="chart-card overview-card" data-accent="blue" aria-label={tr('Traffic & token trend')}>
  <div class="chart-head"><h2>{tr('Traffic & token trend')}</h2><div class="metric-pills" role="group">
    {#each [{ k: 'requests', l: tr('Requests') }, { k: 'tokens', l: tr('Tokens') }, { k: 'latency', l: tr('Latency') }] as m (m.k)}
      <button type="button" aria-pressed={metric === m.k} class:active={metric === m.k} onclick={() => { metric = m.k as typeof metric; hover = null; }}>{m.l}</button>
    {/each}
  </div></div>
  {#if points.length === 0}<p class="chart-empty">{tr('No data in this window')}</p>
  {:else}
    <div class="trend-wrap" bind:clientWidth={width}>
      <svg class="trend-svg" viewBox={`0 0 ${vbW} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${tr('Traffic & token trend')}: ${formatCount(totals[totals.length - 1], locale)} ${unit(metric)}`} onpointermove={onPointerMove} onpointerleave={() => (hover = null)}>
      {#each bars as bar, i (i)}
        {#each bar.segments as seg, si (si)}
          {@const below = bar.segments.slice(0, si).reduce((sum, s) => sum + s.value, 0)}
          <rect class="segment" class:active-segment={hover === i} x={barX(i)} y={segY(seg.value, below)} width={barW} height={segH(seg.value)} fill={seg.color} tabindex="0" role="button" aria-label={segmentText(i, seg)} onmouseenter={() => (hover = i)} onfocus={() => (hover = i)} onmouseleave={() => (hover = null)} onblur={() => (hover = null)}><title>{segmentText(i, seg)}</title></rect>
        {/each}
      {/each}
      {#if active}
        <rect class="bar-outline" x={barX(hover ?? 0)} y={segY(active.total, 0)} width={barW} height={segH(active.total)} />
      {/if}
    </svg>
    </div>
    {#if legend.length > 1}
      <ul class="chart-legend">{#each legend as seg (seg.label)}<li><i style={`background:${seg.color}`}></i><span>{seg.label}</span></li>{/each}</ul>
    {/if}
    <div class="chart-foot"><span>{bars[0].label}</span><span class="hover-readout">{#if active}{active.label} · {#each visibleSegments(active) as seg, si (si)}{#if si > 0} + {/if}{seg.label} <strong>{formatCount(seg.value, locale)} {unit(metric)}</strong>{/each} = <strong>{formatCount(active.total, locale)} {unit(metric)}</strong>{/if}</span><span>{bars[bars.length - 1].label}</span></div>
  {/if}
</section>
<style>
  .chart-card { display:grid; gap: 6px; width:100%; padding: 10px 12px; border:1px solid var(--line); border-radius:14px; background:var(--surface); min-width:0; }
  .chart-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap: 6px; }
  .chart-head h2 { margin: 0; font-size: 13px; color:var(--ink); }
  .metric-pills { display:inline-flex; gap: 2px; padding: 2px; border:1px solid var(--line); border-radius:999px; background:var(--surface-sunken); }
  .metric-pills button { border:0; border-radius:999px; padding: 4px 8px; background:transparent; color:var(--muted); font-size: 13px; cursor:pointer; }
  .metric-pills button.active { background:var(--brand-gradient); color:var(--brand-on-gradient,#fff); }
  .metric-pills button:focus-visible, .segment:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .trend-wrap { min-width:0; }
  .trend-svg { display:block; width:100%; height:150px; overflow:visible; touch-action:pan-y; cursor:crosshair; }
  .trend-svg .segment { cursor:pointer; }
  .trend-svg .segment.active-segment { stroke:var(--ink); stroke-width:1; }
  .trend-svg .bar-outline { fill:none; stroke:var(--accent); stroke-width:1.5; pointer-events:none; }
  .chart-legend { display:flex; flex-wrap:wrap; gap: 4px 10px; margin: 0; padding: 0; list-style:none; }
  .chart-legend li { display:flex; align-items:center; gap: 4px; color:var(--muted); font-size: 13px; }
  .chart-legend i { width:8px; height:8px; border-radius:2px; flex:0 0 8px; }
  .chart-foot { display:flex; justify-content:space-between; gap: 6px; min-height:18px; color:var(--muted); font-size: 13px; }
  .hover-readout strong { color:var(--ink); font-variant-numeric:tabular-nums; }
  .chart-empty { margin: 0; display:grid; place-items:center; min-height:150px; color:var(--muted); font-size: 13px; }
</style>
