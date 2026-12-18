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

  const bars = $derived<Bar[]>(points.map((point) => {
    const segments: Segment[] = metric === 'requests'
      ? [
          { label: tr('Successful'), value: point.successes, color: 'var(--chart-good)' },
          { label: tr('Errors'), value: point.failures, color: 'var(--chart-critical)' },
        ]
      : metric === 'tokens'
        ? [
            { label: tr('Input tokens'), value: point.inputTokens, color: 'var(--accent)' },
            { label: tr('Output tokens'), value: point.outputTokens, color: 'var(--info)' },
          ]
        : [{ label: tr('Latency'), value: point.latencyMs, color: 'var(--accent)' }];
    return { point, segments, total: segments.reduce((sum, s) => sum + s.value, 0), label: point.label };
  }));
  const totals = $derived(bars.map((bar) => bar.total));
  const peak = $derived(Math.max(1, ...totals));
  const legend = $derived(bars[0]?.segments ?? []);
  const H = 150; const PAD = 8;

  let width = $state(480);
  const vbW = $derived(width > 0 ? width : 480);
  const slot = $derived(bars.length > 0 ? (vbW - PAD * 2) / bars.length : vbW - PAD * 2);
  const barW = $derived(Math.max(2, Math.min(64, slot * 0.62)));
  function barX(i: number): number { return PAD + slot * i + (slot - barW) / 2; }
  function segY(value: number, below: number): number { return H - PAD - ((below + value) / peak) * (H - PAD * 2); }
  function segH(value: number): number { return (value / peak) * (H - PAD * 2); }
  const active = $derived(hover != null ? bars[hover] : null);

  function onPointerMove(event: PointerEvent & { currentTarget: SVGSVGElement }): void {
    if (bars.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const px = ((event.clientX - rect.left) / rect.width) * vbW;
    const t = bars.length <= 1 ? 0 : (px - PAD) / Math.max(1, vbW - PAD * 2);
    hover = Math.max(0, Math.min(bars.length - 1, Math.round(t * (bars.length - 1))));
  }
  function unit(m: 'requests' | 'tokens' | 'latency'): string { return m === 'latency' ? 'ms' : m === 'tokens' ? tr('Tokens') : tr('requests'); }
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
    <div class="chart-foot"><span>{bars[0].label}</span><span class="hover-readout">{#if active}{active.label} · {#each active.segments as seg, si (si)}{#if si > 0} + {/if}{seg.label} <strong>{formatCount(seg.value, locale)} {unit(metric)}</strong>{/each} = <strong>{formatCount(active.total, locale)} {unit(metric)}</strong>{/if}</span><span>{bars[bars.length - 1].label}</span></div>
  {/if}
</section>
