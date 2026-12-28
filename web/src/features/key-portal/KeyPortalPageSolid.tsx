import { For, Show, onMount } from 'solid-js';
import type { KeyPortalSession } from '../../lib/api/keyPortal';
import { formatCount, formatCostMicroUsd, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { createKeyPortalStore, KEY_PORTAL_RANGES } from './key-portal.store';

interface Props {
  tr: Translate;
  locale?: Locale;
  session: KeyPortalSession;
  onSignOut: () => void;
}

export default function KeyPortalPageSolid(props: Props) {
  const store = createKeyPortalStore(() => props.tr);
  const locale = () => props.locale ?? 'en';
  onMount(() => { store.mount(); });

  function statusTone(status: number): string {
    return status >= 200 && status < 300 ? 'badge--ok' : status >= 500 ? 'badge--fail' : 'badge--warn';
  }

  return (
    <>
      <header class="flex min-h-14 items-center gap-3 border-b border-[var(--rule)] bg-[var(--surface)] px-6 py-2.5">
        <span class="inline-flex items-center gap-2 text-sm font-semibold tracking-[-0.02em] text-[var(--ink)]"><span class="docs-brand-mark">EX</span>ExoRoute <small class="text-[11px] font-medium text-[var(--ink-2)]">{props.tr('Key portal')}</small></span>
        <span class="flex-1"></span>
        <button class="btn btn--sm" type="button" onClick={props.onSignOut}>{props.tr('Sign out')}</button>
      </header>

      <main class="mx-auto grid max-w-[1200px] gap-[18px] px-6 pb-9 pt-7">
        <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div class="min-w-0"><h1 class="text-[26px] font-semibold tracking-[-0.02em]">{props.tr('Key portal')}</h1><p class="mt-1.5 text-[13px] text-[var(--ink-2)]">{props.session.key.name}</p><div class="mt-2.5 flex flex-wrap gap-1.5"><span class="chip mono">{props.session.key.prefix}…</span><span class="chip">{props.tr(props.session.key.enabled ? 'Enabled' : 'Disabled')}</span><Show when={props.session.key.max_cost_micro_usd != null}>{formatCostMicroUsd(props.session.key.spent_cost_micro_usd ?? 0, locale())} / {formatCostMicroUsd(props.session.key.max_cost_micro_usd!, locale())}</Show></div></div>
          <div class="flex flex-wrap items-center gap-2">
            <div class="seg" role="group" aria-label={props.tr('Time range')}><For each={KEY_PORTAL_RANGES}>{(option) => <button type="button" aria-pressed={store.range === option} onClick={() => store.pickRange(option)}>{props.tr(option)}</button>}</For></div>
            <button class="btn btn--sm" type="button" onClick={() => void store.exportJson(props.session.key.id)}>{props.tr('Export JSON')}</button>
            <button class="btn btn--sm" type="button" onClick={() => void store.load()}>{props.tr('Refresh')}</button>
          </div>
        </div>
        <Show when={store.errorMessage}>
          <div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button></div>
        </Show>
        <Show when={!store.errorMessage && store.loading && !store.stats}>
          <div class="metrics" aria-label={props.tr('Loading')}>{[0, 1, 2, 3].map(() => <div class="metric"><dt>{props.tr('Loading')}</dt><dd>—</dd></div>)}</div>
        </Show>
        <Show when={!store.errorMessage && store.stats}>{(stats) =>
          <>
            <dl class="metrics">
              <div class="metric"><dt>{props.tr('Requests')}</dt><dd>{formatCount(stats().summary.total_requests, locale())}</dd></div>
              <div class="metric"><dt>{props.tr('Tokens')}</dt><dd>{formatCount(stats().summary.total_tokens, locale())}</dd></div>
              <div class="metric"><dt>{props.tr('Cost')}</dt><dd>{stats().summary.total_cost_micro_usd == null ? '—' : '$' + (stats().summary.total_cost_micro_usd / 1e6).toFixed(2)}</dd></div>
              <div class="metric"><dt>{props.tr('Average Latency')}</dt><dd>{Math.round(stats().summary.avg_latency_ms)}<small>ms</small></dd></div>
              <Show when={props.session.key.max_cost_micro_usd != null}><div class="metric"><dt>{props.tr('Spend / cap')}</dt><dd>{formatCostMicroUsd(props.session.key.spent_cost_micro_usd ?? 0, locale())} / {formatCostMicroUsd(props.session.key.max_cost_micro_usd!, locale())}</dd></div></Show>
              <Show when={props.session.key.expires_at}><div class="metric"><dt>{props.tr('Expires')}</dt><dd>{props.session.key.expires_at}</dd></div></Show>
            </dl>
            <div class="grid grid-cols-2 items-start gap-4 max-[900px]:grid-cols-1">
              <section class="panel"><div class="sec-head"><div><h2>{props.tr('Model breakdown')}</h2></div></div><Show when={stats().models.length} fallback={<p class="px-3 py-[18px] text-center text-[12.5px] text-[var(--ink-2)]">{props.tr('No usage recorded yet.')}</p>}><div class="table-wrap"><table><tbody><For each={stats().models}>{(row) => <tr><td class="mono">{row.model}</td><td class="num">{formatCount(row.requests, locale())} · {formatCount(row.total_tokens, locale())}</td></tr>}</For></tbody></table></div></Show></section>
              <section class="panel"><div class="sec-head"><div><h2>{props.tr('Recent requests')}</h2></div></div><Show when={stats().recent_requests.length} fallback={<p class="px-3 py-[18px] text-center text-[12.5px] text-[var(--ink-2)]">{props.tr('No requests yet.')}</p>}><div class="table-wrap"><table><tbody><For each={stats().recent_requests}>{(row) => <tr><td><span class={`badge ${statusTone(row.status_code)}`}>{row.status_code}</span></td><td class="mono">{row.model}</td><td class="num">{Math.round(row.latency_ms)} ms</td></tr>}</For></tbody></table></div></Show></section>
            </div>
          </>
        }</Show>
      </main>
    </>
  );
}
