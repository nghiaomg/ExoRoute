<script lang="ts">
  import { createTrafficChartStore, ranges } from './traffic-chart.store.svelte';
  import { formatCount, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { Provider, TrafficPoint } from '../../lib/types';

  let { tr, locale, providers, revision }: {
    tr: Translate; locale: Locale; providers: Provider[]; revision: Date | null;
  } = $props();
  const id = $props.id();
  const metrics = ['requests', 'tokens'] as const;
  const colors = ['#4085d9', '#26a58d', '#a16add', '#de8844', '#d6577c', '#719c36', '#5d72d1', '#a37c58'];
  let metric = $state<keyof TrafficPoint>('requests');
  let selected = $state<number | null>(null);
  const store = createTrafficChartStore(() => revision, () => (selected = null));
  const series = $derived(store.series);
  const range = $derived(store.range);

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
    if (!series || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const last = series.starts.length - 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
      : Math.max(0, Math.min(last, index + (event.key === 'ArrowLeft' ? -1 : 1)));
    selected = next;
    (event.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(`[data-bucket="${next}"]`)?.focus();
  }

  const providerNames = $derived(new Map(providers.map(({ id, name }) => [id, name])));
  const segments = $derived((series?.[metric] ?? []).map((segment, i) => ({
    ...segment,
    label: segment.model === null ? tr('Other') : `${segment.model} - ${segment.provider ? providerNames.get(segment.provider) ?? segment.provider : tr('Unknown')}`,
    color: segment.model === null ? 'var(--ink-2)' : colors[i % colors.length],
  })));
  const totals = $derived(series?.starts.map((_, i) => segments.reduce((sum, segment) => sum + segment.points[i][metric], 0)) ?? []);
  const scale = $derived(Math.max(4, Math.ceil(Math.max(0, ...totals) / 4) * 4));
  const timeFormatter = $derived(new Intl.DateTimeFormat(locale,
    range === '1H' || range === '24H' ? { hour: 'numeric', minute: '2-digit' }
      : range === 'CUSTOM' && store.custom && store.custom.end - store.custom.start <= 86400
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
    <div class="seg traffic-ranges" role="group" aria-label={tr('Time range')}>
      {#each ranges as key (key)}<button type="button" aria-pressed={range === key} onclick={() => (store.range = key)}>{key}</button>{/each}
      <button type="button" aria-pressed={range === 'CUSTOM'} onclick={() => (store.range = 'CUSTOM')}>{tr('Custom')}</button>
    </div>
    {#if range === 'CUSTOM'}
      <form class="traffic-custom" onsubmit={(event) => { event.preventDefault(); store.applyCustom(); }}>
        <label class="field"><span>{tr('Start date')}</span><input class="input" type="datetime-local" bind:value={store.from} required /></label>
        <label class="field"><span>{tr('End date')}</span><input class="input" type="datetime-local" bind:value={store.to} required /></label>
        <button class="btn btn--sm" type="submit">{tr('Apply')}</button>
      </form>
      {#if store.invalid}<p class="form-error" role="alert">{tr('Select a past range between one minute and 90 days.')}</p>{/if}
    {/if}
    {#if range === 'CUSTOM' && !store.custom}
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
            <button type="button" class="traffic-column" data-bucket={i} tabindex={(selected ?? 0) === i ? 0 : -1} onkeydown={(event) => navigateBuckets(event, i)} aria-label={label} title={label} aria-pressed={selected === i} onclick={() => (selected = selected === i ? null : i)}>
              {#each segments as segment, j (j)}
                <span aria-hidden="true" style:background={segment.color} style:height={`${segment.points[i][metric] / scale * 100}%`}></span>
              {/each}
            </button>
          {/each}
        </div>
        <div class="traffic-x" aria-hidden="true">{#each ticks as i (i)}<span>{timeFormatter.format(series.starts[i] * 1000)}</span>{/each}</div>
      </div>
      {#if selected !== null}<p class="small" aria-live="polite">{detailFormatter.format(series.starts[selected] * 1000)} · {formatCount(totals[selected], locale)} {tr(metric === 'requests' ? 'Requests' : 'Tokens')}</p>{/if}
      <ul class="traffic-legend">
        {#each segments as segment, index (index)}
          <li><span class="traffic-swatch" style:background={segment.color}></span><span>{segment.label}</span>{#if selected !== null}<strong>{formatCount(segment.points[selected][metric], locale)}</strong>{/if}</li>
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
  .traffic-ranges { justify-self: start; flex-wrap: wrap; max-width: 100%; }
  .traffic-custom { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
  .traffic-chart { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px; }
  .traffic-y { display: flex; flex-direction: column; justify-content: space-between; text-align: end; }
  .traffic-y, .traffic-x { font-size: 11px; color: var(--ink-2); }
  .traffic-columns { height: 190px; display: flex; gap: 1px; border-bottom: 1px solid var(--rule); background: repeating-linear-gradient(to top, transparent 0 calc(25% - 1px), var(--rule) calc(25% - 1px) 25%); }
  .traffic-column { display: flex; flex: 1 1 0; flex-direction: column-reverse; min-width: 0; border: 0; padding: 0; background: transparent; cursor: pointer; }
  .traffic-column:hover, .traffic-column[aria-pressed='true'] { background: var(--rule); }
  .traffic-column:focus-visible { outline: 2px solid var(--accent); z-index: 1; }
  .traffic-column span { display: block; width: 100%; flex-shrink: 0; }
  .traffic-x { grid-column: 2; display: flex; justify-content: space-between; }
  .traffic-legend { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 0; padding: 0; list-style: none; font-size: 12px; }
  .traffic-legend li { display: flex; align-items: baseline; gap: 5px; overflow-wrap: anywhere; }
  .traffic-swatch { flex: 0 0 8px; width: 8px; height: 8px; border-radius: 2px; }
</style>
