<script lang="ts">
  import { createTrafficChartStore } from './traffic-chart.store.svelte';
  import { formatCount, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { Provider, TrafficPoint, TrafficRange } from '../../lib/types';

  let { tr, locale, providers, revision, selection, metric = $bindable('requests') }: {
    tr: Translate; locale: Locale; providers: Provider[]; revision: Date | null; selection: TrafficRange | null; metric?: keyof TrafficPoint;
  } = $props();
  const id = $props.id();
  const metrics = ['requests', 'tokens'] as const;
  const colors = ['#4085d9', '#26a58d', '#a16add', '#de8844', '#d6577c', '#719c36', '#5d72d1', '#a37c58'];
  let selected = $state<number | null>(null);
  let hovered = $state<number | null>(null);
  let focused = $state<number | null>(null);
  const store = createTrafficChartStore(() => selection, () => revision, () => {
    selected = null;
    hovered = null;
    focused = null;
  });
  const series = $derived(store.series);
  const range = $derived(selection && 'range' in selection ? selection.range : 'CUSTOM');

  function navigateTabs(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'requests'
      : event.key === 'End' ? 'tokens'
      : metric === 'requests' ? 'tokens' : 'requests';
    metric = next;
    (event.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(`[data-metric="${next}"]`)?.focus();
  }

  function navigateBuckets(event: KeyboardEvent, index: number): void {
    if (event.key === 'Escape') {
      selected = null;
      hovered = null;
      focused = null;
      return;
    }
    if (!series || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const last = series.starts.length - 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
      : Math.max(0, Math.min(last, index + (event.key === 'ArrowLeft' ? -1 : 1)));
    selected = null;
    (event.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(`[data-bucket="${next}"]`)?.focus();
  }

  const providerNames = $derived(new Map(providers.map(({ id, name }) => [id, name])));
  const segments = $derived((series?.[metric] ?? []).map((segment, i) => ({
    ...segment,
    label: segment.model === null ? tr('Other') : `${segment.model} - ${segment.provider ? providerNames.get(segment.provider) ?? segment.provider : tr('Unknown')}`,
    color: segment.model === null ? 'var(--ink-2)' : colors[i % colors.length],
  })));
  const totals = $derived(series?.starts.map((_, i) => segments.reduce((sum, segment) => sum + segment.points[i][metric], 0)) ?? []);
  const activeBucket = $derived(hovered ?? focused ?? selected);
  const detailBucket = $derived(activeBucket !== null && totals[activeBucket] > 0 ? activeBucket : null);
  const unit = $derived(tr(metric === 'requests' ? 'Requests' : 'Tokens'));
  const scale = $derived(Math.max(4, Math.ceil(Math.max(0, ...totals) / 4) * 4));
  const timeFormatter = $derived(new Intl.DateTimeFormat(locale,
    range === '1H' || range === '24H' ? { hour: 'numeric', minute: '2-digit' }
      : selection && 'start' in selection && selection.end - selection.start <= 86400
        ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
        : { month: 'short', day: 'numeric' }));
  const detailFormatter = $derived(new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }));
  const ticks = $derived(series ? [...new Set([0, Math.floor((series.starts.length - 1) / 2), series.starts.length - 1])] : []);
</script>

<section class="panel traffic" aria-label={tr('Requests over time')}>
  <div class="sec-head">
    <div><h2>{tr('Requests over time')}</h2><p>{tr('Traffic by model and provider from retained requests.')}</p></div>
    <div class="seg" role="tablist" aria-label={tr('Requests over time')}>
      {#each metrics as key (key)}
        <button type="button" role="tab" data-metric={key} id={`${id}-${key}`} aria-controls={`${id}-plot`} aria-selected={metric === key} tabindex={metric === key ? 0 : -1} onkeydown={navigateTabs} onclick={() => (metric = key)}>{tr(key === 'requests' ? 'Requests' : 'Tokens')}</button>
      {/each}
    </div>
  </div>
  <div class="traffic-body" role="tabpanel" id={`${id}-plot`} aria-labelledby={`${id}-${metric}`}>
    {#if !selection}
      <p class="small muted">{tr('Select a past range between one minute and 90 days.')}</p>
    {:else if store.loading}
      <p class="small muted" role="status">{tr('Loading')}</p>
    {:else if store.failed}
      <p class="small muted" role="alert">{tr('Could not load requests.')}</p>
      <button class="btn btn--sm" type="button" onclick={store.refresh}>{tr('Retry')}</button>
    {:else if series && segments.length}
      {#if series.truncated}<p class="small muted">{tr('Partial data')}</p>{/if}
      <div class="traffic-chart">
        <div class="traffic-y" aria-hidden="true">{#each [scale, scale * .75, scale / 2, scale / 4, 0] as tick (tick)}<span>{formatCount(tick, locale)}</span>{/each}</div>
        <div class="traffic-columns">
          {#each series.starts as start, i (start)}
            {@const label = `${detailFormatter.format(start * 1000)}: ${formatCount(totals[i], locale)} ${tr(metric === 'requests' ? 'Requests' : 'Tokens')}`}
            <button type="button" class="traffic-column" data-bucket={i} tabindex={(focused ?? selected ?? 0) === i ? 0 : -1} onkeydown={(event) => navigateBuckets(event, i)} aria-label={label} aria-describedby={detailBucket === i ? `${id}-detail` : undefined} aria-pressed={selected === i}
              onpointerenter={(event) => { if (event.pointerType !== 'touch') hovered = i; }}
              onpointerleave={() => (hovered = null)}
              onfocus={(event) => { if (event.currentTarget.matches(':focus-visible')) focused = i; }}
              onblur={() => (focused = null)}
              onclick={() => { focused = null; selected = selected === i ? null : i; }}>
              {#each segments as segment, j (j)}
                <span aria-hidden="true" style:background={segment.color} style:height={`${segment.points[i][metric] / scale * 100}%`}></span>
              {/each}
            </button>
          {/each}
          {#if detailBucket !== null}
            {@const bucket = detailBucket}
            <div class="traffic-detail" class:detail-start={bucket >= series.starts.length / 2} id={`${id}-detail`}>
              <table>
                <caption>{detailFormatter.format(series.starts[bucket] * 1000)}</caption>
                <thead><tr><th scope="col">{tr('Model')}</th><th scope="col">{unit}</th></tr></thead>
                <tbody>
                  {#each segments as segment, index (index)}
                    {#if segment.points[bucket][metric] > 0}
                      <tr>
                        <th scope="row"><span class="traffic-swatch" aria-hidden="true" style:background={segment.color}></span>{segment.label}</th>
                        <td>{formatCount(segment.points[bucket][metric], locale)}</td>
                      </tr>
                    {/if}
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
        <div class="traffic-x" aria-hidden="true">{#each ticks as i (i)}<span>{timeFormatter.format(series.starts[i] * 1000)}</span>{/each}</div>
      </div>
      <ul class="traffic-legend">
        {#each segments as segment, index (index)}
          <li><span class="traffic-swatch" style:background={segment.color}></span><span>{segment.label}</span></li>
        {/each}
      </ul>
    {:else}
      <p class="small muted">{tr('No data in this window')}</p>
    {/if}
  </div>
</section>

<style>
  .traffic { min-width: 0; }
  .traffic-body { display: grid; gap: 12px; padding: 0 16px 16px; }
  .traffic-chart { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px; }
  .traffic-y { display: flex; flex-direction: column; justify-content: space-between; text-align: end; }
  .traffic-y, .traffic-x { font-size: 11px; color: var(--ink-2); }
  .traffic-columns { position: relative; height: 190px; display: flex; gap: 1px; border-bottom: 1px solid var(--rule); background: repeating-linear-gradient(to top, transparent 0 calc(25% - 1px), var(--rule) calc(25% - 1px) 25%); }
  .traffic-column { display: flex; flex: 1 1 0; flex-direction: column-reverse; min-width: 0; border: 0; padding: 0; background: transparent; cursor: pointer; }
  .traffic-column:hover, .traffic-column[aria-pressed='true'] { background: var(--rule); }
  .traffic-column:focus-visible { outline: 2px solid var(--accent); z-index: 1; }
  .traffic-column span { display: block; width: 100%; flex-shrink: 0; }
  .traffic-detail { position: absolute; z-index: 2; inset-block-start: 4px; inset-inline-end: 4px; width: max-content; max-width: calc(100% - 8px); padding: 8px 10px; border: 1px solid var(--rule); border-radius: 8px; background: var(--surface); box-shadow: 0 4px 16px #0002; pointer-events: none; }
  .traffic-detail.detail-start { inset-inline: 4px auto; }
  .traffic-detail table { width: 100%; border-collapse: collapse; font-size: 11px; }
  .traffic-detail caption { margin-block-end: 4px; text-align: start; font-weight: 600; }
  .traffic-detail th, .traffic-detail td { padding: 3px 4px; border-bottom: 1px solid var(--rule); }
  .traffic-detail th { text-align: start; overflow-wrap: anywhere; }
  .traffic-detail tbody th { font-weight: 400; }
  .traffic-detail th:last-child, .traffic-detail td { text-align: end; }
  .traffic-detail td { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .traffic-detail .traffic-swatch { display: inline-block; margin-inline-end: 5px; }
  .traffic-x { grid-column: 2; display: flex; justify-content: space-between; }
  .traffic-legend { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 0; padding: 0; list-style: none; font-size: 12px; }
  .traffic-legend li { display: flex; align-items: baseline; gap: 5px; overflow-wrap: anywhere; }
  .traffic-swatch { flex: 0 0 8px; width: 8px; height: 8px; border-radius: 2px; }
</style>
