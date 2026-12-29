import { For, Show, onMount } from 'solid-js';
import type { KeyPortalSession } from '../../lib/api/keyPortal';
import { formatCount, formatCostMicroUsd, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { createKeyPortalStore, KEY_PORTAL_RANGES } from './key-portal.store';
import { buttonClass } from '../../components/ui/button-classes';

const smButton = buttonClass('default', 'sm');
const brandMark = 'grid size-7 place-items-center rounded-[8px] bg-solid text-[11px] font-bold text-[var(--solid-ink)] [font-family:var(--mono)] [line-height:normal]';
const chip = 'inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border border-rule bg-surface-2 px-[7px] py-0.5 text-[11px] text-ink-2';
const seg = 'inline-flex max-w-full flex-wrap overflow-hidden rounded-[8px] border border-rule bg-surface [&>button+button]:border-l [&>button+button]:border-rule';
const segButton = 'h-[30px] border-0 bg-transparent px-3 text-[13px] text-ink-2 hover:text-ink aria-pressed:bg-solid aria-pressed:text-[var(--solid-ink)]';
const panel = 'min-w-0 max-w-full';
const secHead = 'mb-4 flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-4 gap-y-2';
const secTitle = 'text-[16px] font-semibold';
const tableWrap = 'w-full min-w-0 max-w-full overflow-x-auto';
const monoCell = '[font-family:var(--mono)] text-[13px]';
const numCell = 'text-right tabular-nums';
const banner = 'flex items-start gap-2.5 rounded-[9px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-[13px] py-[11px] text-[12.5px] leading-[1.5] text-fail';
const badgeBase = 'inline-flex items-center gap-[5px] rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[1.55] whitespace-nowrap';
const badgeOk = `${badgeBase} border-[color-mix(in_srgb,var(--ok)_28%,var(--rule))] bg-ok-bg text-ok`;
const badgeWarn = `${badgeBase} border-[color-mix(in_srgb,var(--warn)_30%,var(--rule))] bg-warn-bg text-warn`;
const badgeFail = `${badgeBase} border-[color-mix(in_srgb,var(--fail)_30%,var(--rule))] bg-fail-bg text-fail`;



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
    return status >= 200 && status < 300 ? badgeOk : status >= 500 ? badgeFail : badgeWarn;
  }

  return (
    <>
      <header class="flex min-h-14 items-center gap-3 border-b border-rule bg-surface px-6 py-2.5">
        <span class="inline-flex items-center gap-2 text-sm font-semibold tracking-[-0.02em] text-ink"><span class={brandMark}>EX</span>ExoRoute <small class="text-micro font-medium text-muted">{props.tr('Key portal')}</small></span>
        <span class="flex-1"></span>
        <button class={smButton} type="button" onClick={props.onSignOut}>{props.tr('Sign out')}</button>
      </header>

      <main class="mx-auto grid max-w-300 gap-4.5 px-6 pb-9 pt-7">
        <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div class="min-w-0"><h1 class="text-[26px] font-semibold tracking-[-0.02em]">{props.tr('Key portal')}</h1><p class="mt-1.5 text-body text-muted">{props.session.key.name}</p><div class="mt-2.5 flex flex-wrap gap-1.5"><span class={`${chip} [font-family:var(--mono)]`}>{props.session.key.prefix}…</span><span class={chip}>{props.tr(props.session.key.enabled ? 'Enabled' : 'Disabled')}</span><Show when={props.session.key.max_cost_micro_usd != null}>{formatCostMicroUsd(props.session.key.spent_cost_micro_usd ?? 0, locale())} / {formatCostMicroUsd(props.session.key.max_cost_micro_usd!, locale())}</Show></div></div>
          <div class="flex flex-wrap items-center gap-2">
            <div class={seg} role="group" aria-label={props.tr('Time range')}><For each={KEY_PORTAL_RANGES}>{(option) => <button type="button" class={segButton} aria-pressed={store.range === option} onClick={() => store.pickRange(option)}>{props.tr(option)}</button>}</For></div>
            <button class={smButton} type="button" onClick={() => void store.exportJson(props.session.key.id)}>{props.tr('Export JSON')}</button>
            <button class={smButton} type="button" onClick={() => void store.load()}>{props.tr('Refresh')}</button>
          </div>
        </div>
        <Show when={store.errorMessage}>
          <div class={banner} role="alert"><div class="min-w-0"><p class="opacity-90">{store.errorMessage}</p></div><button class={smButton} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button></div>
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
              <section class={panel}><div class={secHead}><div><h2 class={secTitle}>{props.tr('Model breakdown')}</h2></div></div><Show when={stats().models.length} fallback={<p class="px-3 py-4.5 text-center text-[12.5px] text-muted">{props.tr('No usage recorded yet.')}</p>}><div class={tableWrap}><table><tbody><For each={stats().models}>{(row) => <tr><td class={monoCell}>{row.model}</td><td class={numCell}>{formatCount(row.requests, locale())} · {formatCount(row.total_tokens, locale())}</td></tr>}</For></tbody></table></div></Show></section>
              <section class={panel}><div class={secHead}><div><h2 class={secTitle}>{props.tr('Recent requests')}</h2></div></div><Show when={stats().recent_requests.length} fallback={<p class="px-3 py-4.5 text-center text-[12.5px] text-muted">{props.tr('No requests yet.')}</p>}><div class={tableWrap}><table><tbody><For each={stats().recent_requests}>{(row) => <tr><td><span class={statusTone(row.status_code)}>{row.status_code}</span></td><td class={monoCell}>{row.model}</td><td class={numCell}>{Math.round(row.latency_ms)} ms</td></tr>}</For></tbody></table></div></Show></section>
            </div>
          </>
        }</Show>
      </main>
    </>
  );
}
