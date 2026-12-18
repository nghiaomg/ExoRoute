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

