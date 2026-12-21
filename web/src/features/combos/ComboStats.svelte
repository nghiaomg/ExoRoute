<script lang="ts">
  import { formatCount, formatPercent, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { RouteBreakdown } from '../../lib/types';

  let { usage, total, complete, tr, locale }: { usage: RouteBreakdown | null; total?: number; complete: boolean; tr: Translate; locale: Locale } = $props();
  const count = $derived(usage?.requests ?? (complete ? 0 : null));
</script>

<div class="combo-stats" class:combo-stats-detail={total === undefined}>
  <div><span>{tr('Attempts')}</span><strong>{count === null ? '—' : formatCount(count, locale)}</strong></div>
  <div><span>{tr('Success')}</span><strong>{formatPercent(usage?.requests ? usage.success_rate : null, locale)}</strong></div>
  <div><span>{tr('Latency')}</span><strong>{usage?.average_latency_ms == null ? '—' : tr('{ms} ms', { ms: formatCount(Math.round(usage.average_latency_ms), locale) })}</strong></div>
  {#if total !== undefined}
    <div><span>{tr('Share')}</span><strong>{formatPercent(complete && total && count !== null ? 100 * count / total : null, locale)}</strong></div>
  {/if}
</div>
