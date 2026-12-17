<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import { formatCompactTokenTotal, formatCount } from '../../lib/format';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPage } from '../../lib/navigation';
  import type { RequestLog, RequestStatistics } from '../../lib/types';

  interface Props {
    tr: Translate;
    locale: Locale;
    stats: RequestStatistics;
    recent: RequestLog[];
    onNavigate: (page: DashboardPage) => void;
  }
  let { tr, locale, stats, recent, onNavigate }: Props = $props();

  type TopModelRow = {
    key: string;
    model: string;
    provider: string;
    rank: number;
    requests: number;
    share: number;
    tokens: number;
    latencyMs: number | null;
  };

  const latencySamples = $derived.by(() => {
    const samples = new Map<string, { total: number; count: number }>();
    for (const request of recent) {
      if (!request.model || request.duration_ms == null || !Number.isFinite(request.duration_ms)) continue;
      const key = `${request.model}u0000${request.provider_id ?? ''}`;
      const sample = samples.get(key) ?? { total: 0, count: 0 };
      sample.total += request.duration_ms;
      sample.count += 1;
      samples.set(key, sample);
    }
    return samples;
  });

  const rows = $derived.by<TopModelRow[]>(() => {
    const total = stats.model_breakdown.reduce((sum, row) => sum + row.requests, 0);
    return [...stats.model_breakdown]
      .sort((a, b) => b.requests - a.requests)
      .slice(0, 8)
      .map((row, index) => {
        const key = `${row.model}u0000${row.provider ?? ''}`;
        const sample = latencySamples.get(key);
        const share = total > 0 ? (row.requests / total) * 100 : 0;
        return {
          key: `${key}u0000${index}`,
          model: row.model,
          provider: row.provider ?? '',
          rank: index + 1,
          requests: row.requests,
          share: Math.round(Math.min(100, Math.max(0, share)) * 10) / 10,
          tokens: row.input_tokens + row.output_tokens,
          latencyMs: sample && sample.count > 0 ? Math.round(sample.total / sample.count) : null,
        };
      });
  });

  const viewRequests = () => onNavigate('requests');
</script>

<section class="recent-card overview-card" data-accent="violet" aria-label={tr('Top models')}>
  <div class="card-title-row">
    <h2>{tr('Top models')}</h2>
    <Button class="mini-add top-models-action" type="button" onclick={viewRequests}>{tr('View requests')}</Button>
  </div>
  <div class="model-head" aria-hidden="true">
    <span class="model-col">{tr('Model')}</span>
    <span class="requests-col">{tr('Requests')}</span>
    <span class="share-col">{tr('Share')}</span>
    <span class="tokens-col">{tr('Tokens')}</span>
    <span class="latency-col">{tr('Avg latency')}</span>
  </div>
  <div class="model-list">
    {#if !rows.length}<p class="card-subtitle">{tr('No requests recorded yet')}</p>{/if}
    {#each rows as row (row.key)}
      <button type="button" class="model-row" onclick={viewRequests} aria-label={tr('Open requests for {model}', { model: row.model })}>
        <span class="model-name">
          <span class="rank-badge" aria-hidden="true">{row.rank}</span>
          <span class="model-text">
            <strong title={row.model}>{row.model}</strong>
            <span class="provider-badge">{row.provider || tr('Unassigned')}</span>
          </span>
        </span>
        <span class="metric metric-requests tabular-nums">{formatCount(row.requests, locale)}</span>
        <span class="share">
          <span class="share-track" aria-hidden="true"><i style={`width:${row.share}%`}></i></span>
          <span class="share-value tabular-nums">{Math.round(row.share)}%</span>
        </span>
        <span class="metric metric-tokens tabular-nums">{formatCompactTokenTotal(row.tokens, locale)}</span>
        <span class="metric metric-latency tabular-nums">{row.latencyMs === null ? '—' : `${formatCount(row.latencyMs, locale)} ms`}</span>
      </button>
    {/each}
  </div>
</section>

<style>
  .model-head,
  .model-row {
    display: grid;
    grid-template-columns: minmax(0, 1.7fr) 72px minmax(100px, 1fr) 68px 78px;
    align-items: center;
    gap: 6px;
    padding: 0 2px;
  }
  .model-head {
    margin: 8px 0 2px;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .model-head span {
    white-space: nowrap;
    text-align: right;
  }
  .model-head .model-col {
    text-align: left;
  }
  .model-list {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .model-row {
    padding: 8px 6px;
    border-top: 1px solid var(--border-subtle, var(--line));
    font-size: var(--text-sm);
    background: transparent;
    border-inline: 0;
    border-bottom: 0;
    width: 100%;
    text-align: left;
    cursor: pointer;
    transition: background-color 0.16s ease, border-color 0.16s ease;
  }
  .model-row:first-child {
    border-top: 0;
  }
  .model-row:hover,
  .model-row:focus-visible {
    background: var(--surface-sunken);
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .model-name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .rank-badge {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-md, 8px);
    border: 1px solid var(--line);
    background: var(--surface-sunken);
    color: var(--muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    flex: 0 0 22px;
  }
  .model-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .model-name strong {
    font-size: var(--text-base);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink);
    font-weight: 600;
    text-align: left;
  }
  .provider-badge {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .metric {
    color: var(--ink);
    text-align: right;
  }
  .share {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    min-width: 0;
  }
  .share-track {
    display: block;
    width: 64px;
    height: 6px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--surface-sunken);
    flex: 0 0 64px;
  }
  .share-track i {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
  }
  .share-value {
    color: var(--muted);
    font-size: var(--text-sm);
    text-align: right;
    flex: 0 0 auto;
  }
  :global(.top-models-action) {
    border-radius: var(--radius-md, 8px);
    min-height: 32px;
    padding: 0 8px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--accent-strong);
  }
</style>
