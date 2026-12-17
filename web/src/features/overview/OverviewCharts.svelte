<script lang="ts">
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import { formatCount, formatCompactTokenTotal } from '../../lib/format';
  import type { ProviderHealth } from './overview.data';
  import type { RequestStatistics } from '../../lib/types';
  interface Props { tr: Translate; locale: Locale; stats: RequestStatistics | null; health: ProviderHealth | null }
  let { tr, locale, stats, health }: Props = $props();
  const SIZE = 120; const STROKE = 16; const R = (SIZE - STROKE) / 2; const C = 2 * Math.PI * R;
  type Slice = { label: string; value: number; color: string; text: string };
  function total(s: Slice[]): number { return s.reduce((sum, x) => sum + x.value, 0); }
  /** Backend `cache_ratio` is already a 0–100 percentage; never scale it again. */
  function cachePercent(value: number): string {
    const bounded = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
    return `${Math.round(bounded * 10) / 10}%`;
  }
  function arcsFor(slices: Slice[]) {
    const t = total(slices);
    let offset = 0;
    return slices.map((slice) => {
      const share = t > 0 ? slice.value / t : 0;
      const dash = Math.max(0, share * C - 2);
      const arc = { ...slice, dash, offset, titleText: `${slice.label}: ${slice.text || slice.value}` };
      offset += share * C;
      return arc;
    });
  }
  const tokenSlices = $derived<Slice[]>(stats ? [
    { label: tr('Input tokens'), value: stats.input_tokens, color: 'var(--chart-cat-1)', text: formatCompactTokenTotal(stats.input_tokens, locale) },
    { label: tr('Output tokens'), value: stats.output_tokens, color: 'var(--chart-cat-2)', text: formatCompactTokenTotal(stats.output_tokens, locale) },
    { label: tr('Cached tokens'), value: stats.cached_tokens, color: 'var(--chart-cat-3)', text: formatCompactTokenTotal(stats.cached_tokens, locale) }
  ] : []);
  const statusSlices = $derived<Slice[]>(stats ? [
    { label: '2xx', value: stats.statuses.rows.filter((r) => r.status >= 200 && r.status < 300).reduce((s, r) => s + r.requests, 0), color: 'var(--chart-good)', text: '' },
    { label: '4xx', value: stats.statuses.rows.filter((r) => r.status >= 400 && r.status < 500).reduce((s, r) => s + r.requests, 0), color: 'var(--chart-warning)', text: '' },
    { label: '5xx', value: stats.statuses.rows.filter((r) => r.status >= 500 && r.status < 600).reduce((s, r) => s + r.requests, 0), color: 'var(--chart-critical)', text: '' }
  ] : []);
  const providerSlices = $derived<Slice[]>(health ? [
    { label: tr('Active'), value: health.active, color: 'var(--chart-good)', text: '' },
    { label: tr('Degraded'), value: health.degraded, color: 'var(--chart-warning)', text: '' },
    { label: tr('Disabled'), value: health.disabled, color: 'var(--muted)', text: '' }
  ] : []);
  const tokenArcs = $derived(arcsFor(tokenSlices));
  const statusArcs = $derived(arcsFor(statusSlices));
  const providerArcs = $derived(arcsFor(providerSlices));
</script>
{#snippet donut(label: string, arcs: ReturnType<typeof arcsFor>, center: string, sub: string)}
  <svg class="donut" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={label}>
    <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="var(--surface-sunken)" stroke-width={STROKE} />
    {#each arcs as arc (arc.label)}
      <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={arc.color} stroke-width={STROKE} stroke-dasharray={`${arc.dash} ${C}`} stroke-dashoffset={-arc.offset} transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}><title>{arc.titleText}</title></circle>
    {/each}
    <text x="50%" y="54%" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700" style="font-variant-numeric:tabular-nums">{center}</text>
    {#if sub}<text x="50%" y="68%" text-anchor="middle" fill="var(--muted)" font-size="11">{sub}</text>{/if}
  </svg>
{/snippet}
<section class="chart-grid" aria-label={tr('Token & cache distribution')}>
  <article class="mini-card"><h3>{tr('Token & cache distribution')}</h3><div class="mini-body">
    {@render donut(tr('Token & cache distribution'), tokenArcs, stats ? cachePercent(stats.cache_ratio) : '—', tr('Cache'))}
    <ul class="mini-legend">{#each tokenSlices as slice (slice.label)}<li><i style={`background:${slice.color}`}></i><span>{slice.label}</span><strong>{slice.text}</strong></li>{/each}</ul>
  </div></article>
  <article class="mini-card"><h3>{tr('HTTP status distribution')}</h3><div class="mini-body">
    {@render donut(tr('HTTP status distribution'), statusArcs, formatCount(total(statusSlices), locale), '')}
    <ul class="mini-legend">{#each statusSlices as slice (slice.label)}<li><i style={`background:${slice.color}`}></i><span>{slice.label}</span><strong>{formatCount(slice.value, locale)}</strong></li>{/each}</ul>
  </div></article>
  <article class="mini-card"><h3>{tr('Provider health breakdown')}</h3><div class="mini-body">
    {@render donut(tr('Provider health breakdown'), providerArcs, formatCount(total(providerSlices), locale), '')}
    <ul class="mini-legend">{#each providerSlices as slice (slice.label)}<li><i style={`background:${slice.color}`}></i><span>{slice.label}</span><strong>{formatCount(slice.value, locale)}</strong></li>{/each}</ul>
  </div></article>
</section>
<style>
  .chart-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap: 8px; }
  .mini-card { display:grid; gap: 6px; padding: 10px 12px; border:1px solid var(--line); border-radius:14px; background:var(--surface); min-width:0; }
  .mini-card h3 { margin: 0; font-size: 13px; color:var(--ink); }
  .mini-body { display:flex; align-items:center; gap: 8px; min-width:0; }
  .donut { width:110px; height:110px; flex:0 0 110px; }
  .mini-legend { display:grid; gap: 4px; margin: 0; padding: 0; list-style:none; min-width:0; flex:1; }
  .mini-legend li { display:flex; align-items:center; gap: 4px; min-width:0; color:var(--muted); font-size: 13px; }
  .mini-legend i { width:8px; height:8px; border-radius:2px; flex:0 0 8px; }
  .mini-legend span { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .mini-legend strong { color:var(--ink); font-variant-numeric:tabular-nums; }
  @media (max-width:1100px){ .chart-grid { grid-template-columns:1fr; } }
</style>
