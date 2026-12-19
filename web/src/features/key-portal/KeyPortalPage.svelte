<script lang="ts">
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { KeyPortalSession } from '../../lib/api/keyPortal';
  import { formatCount, formatCostMicroUsd } from '../../lib/format';
  import { createKeyPortalStore, KEY_PORTAL_RANGES } from './key-portal.store.svelte';
  import './key-portal-v2.css';

  interface Props { tr: Translate; locale?: Locale; session: KeyPortalSession; onSignOut: () => void }
  let { tr, locale = 'en', session, onSignOut }: Props = $props();
  const store = createKeyPortalStore(() => tr);
  $effect(() => store.mount());
  function statusTone(status: number): string { return status >= 200 && status < 300 ? 'badge--ok' : status >= 500 ? 'badge--fail' : 'badge--warn'; }
</script>

<header class="portal-top">
  <span class="portal-brand"><span class="docs-brand-mark">EX</span>ExoRoute <small>{tr('Key portal')}</small></span>
  <span class="portal-spacer"></span>
  <button class="btn btn--sm" type="button" onclick={onSignOut}>{tr('Sign out')}</button>
</header>

<main class="portal-main">
  <div class="portal-head">
    <div><h1>{tr('Key portal')}</h1><p class="lede">{session.key.name}</p><div class="portal-chips"><span class="chip mono">{session.key.prefix}…</span><span class="chip">{tr(session.key.enabled ? 'Enabled' : 'Disabled')}</span>{#if session.key.max_cost_micro_usd != null}<span class="chip">{formatCostMicroUsd(session.key.spent_cost_micro_usd ?? 0, locale)} / {formatCostMicroUsd(session.key.max_cost_micro_usd, locale)}</span>{/if}</div></div>
    <div class="portal-toolbar">
      <div class="seg" role="group" aria-label={tr('Time range')}>{#each KEY_PORTAL_RANGES as option (option)}<button type="button" aria-pressed={store.range === option} onclick={() => store.pickRange(option)}>{tr(option)}</button>{/each}</div>
      <button class="btn btn--sm" type="button" onclick={() => void store.exportJson(session.key.id)}>{tr('Export JSON')}</button>
      <button class="btn btn--sm" type="button" onclick={store.load}>{tr('Refresh')}</button>
    </div>
  </div>
  {#if store.errorMessage}<div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={store.load}>{tr('Retry')}</button></div>
  {:else if store.loading && !store.stats}<div class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</div>
  {:else if store.stats}
    <dl class="metrics"><div class="metric"><dt>{tr('Requests')}</dt><dd>{formatCount(store.stats.summary.total_requests, locale)}</dd></div><div class="metric"><dt>{tr('Tokens')}</dt><dd>{formatCount(store.stats.summary.total_tokens, locale)}</dd></div><div class="metric"><dt>{tr('Cost')}</dt><dd>{store.stats.summary.total_cost_micro_usd == null ? '—' : '$' + (store.stats.summary.total_cost_micro_usd / 1e6).toFixed(2)}</dd></div><div class="metric"><dt>{tr('Average Latency')}</dt><dd>{Math.round(store.stats.summary.avg_latency_ms)}<small>ms</small></dd></div>{#if session.key.max_cost_micro_usd != null}<div class="metric"><dt>{tr('Spend / cap')}</dt><dd>{formatCostMicroUsd(session.key.spent_cost_micro_usd ?? 0, locale)} / {formatCostMicroUsd(session.key.max_cost_micro_usd, locale)}</dd></div>{/if}{#if session.key.expires_at}<div class="metric"><dt>{tr('Expires')}</dt><dd>{session.key.expires_at}</dd></div>{/if}</dl>
    <div class="portal-grid">
      <section class="panel"><div class="sec-head"><div><h2>{tr('Model breakdown')}</h2></div></div>{#if store.stats.models.length}<div class="table-wrap"><table><tbody>{#each store.stats.models as row (row.model)}<tr><td class="mono">{row.model}</td><td class="num">{formatCount(row.requests, locale)} · {formatCount(row.total_tokens, locale)}</td></tr>{/each}</tbody></table></div>{:else}<p class="portal-empty">{tr('No usage recorded yet.')}</p>{/if}</section>
      <section class="panel"><div class="sec-head"><div><h2>{tr('Recent requests')}</h2></div></div>{#if store.stats.recent_requests.length}<div class="table-wrap"><table><tbody>{#each store.stats.recent_requests as row (row.id)}<tr><td><span class="badge {statusTone(row.status_code)}">{row.status_code}</span></td><td class="mono">{row.model}</td><td class="num">{Math.round(row.latency_ms)} ms</td></tr>{/each}</tbody></table></div>{:else}<p class="portal-empty">{tr('No requests yet.')}</p>{/if}</section>
    </div>
  {/if}
</main>
