import { For, Show, onMount } from 'solid-js';
import type { KeyPortalSession } from '../../lib/api/keyPortal';
import { formatCostMicroUsd, formatCount, formatDate, formatPercent, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import KeyPortalEmptyState from './KeyPortalEmptyState';
import KeyPortalUsageTables from './KeyPortalUsageTables';
import { createKeyPortalStore, KEY_PORTAL_RANGES } from './key-portal.store';

const textAction = 'border-0 bg-transparent p-0 text-sm text-muted underline-offset-4 hover:text-ink hover:underline';
const rangeTab = 'border-0 border-b-2 border-transparent bg-transparent px-0 pb-1 text-sm text-muted aria-pressed:border-ink aria-pressed:font-semibold aria-pressed:text-ink';
const figureValue = 'm-0 text-3xl font-semibold tabular-nums tracking-tight text-ink';
const figureLabel = 'm-0 text-xs text-muted';
const figureSub = 'm-0 text-xs text-muted';

export interface Props {
  tr: Translate;
  locale?: Locale;
  session: KeyPortalSession;
  onSignOut: () => void;
}

export default function KeyPortalPageSolid(props: Props) {
  const store = createKeyPortalStore(() => props.tr);
  const locale = () => props.locale ?? 'en';
  const key = () => props.session.key;
  const cost = (micro: number | null | undefined) => formatCostMicroUsd(micro, locale());
  onMount(() => { store.mount(); });

  return (
    <div class="min-h-dvh text-ink">
      <header class="border-b border-rule">
        <div class="mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-6">
          <span class="inline-flex items-baseline gap-2 text-sm font-semibold tracking-tight">
            ExoRoute
            <span class="font-normal text-muted">{props.tr('Key portal')}</span>
          </span>
          <span class="flex-1" />
          <button class={textAction} type="button" onClick={props.onSignOut}>{props.tr('Sign out')}</button>
        </div>
      </header>

      <main class="mx-auto grid max-w-[1440px] gap-8 px-6 py-10">
        <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <div class="grid min-w-0 gap-2">
            <h1 class="m-0 text-3xl font-semibold tracking-tight">{key().name}</h1>
            <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
              <span class="text-ink [font-family:var(--mono)]">{key().prefix}…</span>
              <span class="inline-flex items-center gap-1.5">
                <span class={`size-2 rounded-full ${key().enabled ? 'bg-ok' : 'bg-fail'}`} aria-hidden="true" />
                {key().enabled ? props.tr('Enabled') : props.tr('Disabled')}
              </span>
              <span>{props.tr('Created')} {formatDate(key().created_at, locale())}</span>
              <span>{props.tr('Last used')} {key().last_used_at ? formatDate(key().last_used_at as string, locale()) : props.tr('Never')}</span>
              <Show when={key().expires_at}>
                <span>{props.tr('Expires')} {formatDate(key().expires_at as string, locale())}</span>
              </Show>
              <Show when={key().max_cost_micro_usd != null}>
                <span>{props.tr('Spend {spent} of {cap} cap', { spent: cost(key().spent_cost_micro_usd ?? 0), cap: cost(key().max_cost_micro_usd) })}</span>
              </Show>
            </div>
          </div>
          <div class="flex items-center gap-5">
            <div class="flex items-center gap-4" role="group" aria-label={props.tr('Time range')}>
              <For each={KEY_PORTAL_RANGES}>{(option) => <button type="button" class={rangeTab} aria-pressed={store.range === option} onClick={() => store.pickRange(option)}>{props.tr(option)}</button>}</For>
            </div>
            <button class={textAction} type="button" onClick={() => void store.exportJson(key().id)}>{props.tr('Export JSON')}</button>
            <button class={textAction} type="button" onClick={() => void store.load()}>{props.tr('Refresh')}</button>
          </div>
        </div>

        <Show when={store.errorMessage}>
          <div class="flex flex-wrap items-center justify-between gap-3 border-l-2 border-fail bg-fail-bg px-4 py-3 text-sm text-fail" role="alert">
            <span>{store.errorMessage}</span>
            <button class={textAction} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button>
          </div>
        </Show>

        <Show when={!store.errorMessage && store.loading && !store.stats}>
          <p class="m-0 text-sm text-muted" role="status">{props.tr('Loading')}</p>
        </Show>

        <Show when={!store.errorMessage && store.stats}>{(stats) => <>
          <dl class="m-0 grid grid-cols-2 border-y border-rule md:grid-cols-5">
            <div class="grid content-start gap-1.5 border-rule px-5 py-5 max-md:odd:border-r md:border-r md:first:pl-0 md:last:border-r-0">
              <dt class={figureLabel}>{props.tr('Requests')}</dt>
              <dd class={figureValue}>{formatCount(stats().summary.total_requests, locale())}</dd>
              <Show when={stats().summary.total_requests > 0}>
                <dd class="m-0 mt-2 flex h-1 w-full overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                  <span class="block h-full bg-ok" style={{ width: `${(stats().summary.success_requests / stats().summary.total_requests) * 100}%` }} />
                  <span class="block h-full bg-fail" style={{ width: `${(stats().summary.failed_requests / stats().summary.total_requests) * 100}%` }} />
                </dd>
              </Show>
              <dd class={figureSub}>{props.tr('{ok} succeeded · {failed} failed', { ok: formatCount(stats().summary.success_requests, locale()), failed: formatCount(stats().summary.failed_requests, locale()) })}</dd>
            </div>
            <div class="grid content-start gap-1.5 border-rule px-5 py-5 max-md:even:border-l md:border-r">
              <dt class={figureLabel}>{props.tr('Success rate')}</dt>
              <dd class={figureValue}>{stats().summary.total_requests > 0 ? formatPercent(stats().summary.success_rate, locale()) : '—'}</dd>
              <dd class={figureSub}>{store.range}</dd>
            </div>
            <div class="grid content-start gap-1.5 border-rule px-5 py-5 max-md:border-t md:border-r">
              <dt class={figureLabel}>{props.tr('Tokens')}</dt>
              <dd class={figureValue}>{formatCount(stats().summary.total_tokens, locale())}</dd>
              <dd class={figureSub}>{props.tr('{input} in · {output} out', { input: formatCount(stats().summary.input_tokens, locale()), output: formatCount(stats().summary.output_tokens, locale()) })}</dd>
            </div>
            <div class="grid content-start gap-1.5 border-rule px-5 py-5 max-md:border-t md:border-r">
              <dt class={figureLabel}>{props.tr('Average Latency')}</dt>
              <dd class={figureValue}>{Math.round(stats().summary.avg_latency_ms)} ms</dd>
            </div>
            <div class="grid content-start gap-1.5 border-rule px-5 py-5 max-md:border-t max-md:even:border-l">
              <dt class={figureLabel}>{props.tr('Cost')}</dt>
              <dd class={figureValue}>{cost(stats().summary.total_cost_micro_usd)}</dd>
            </div>
          </dl>

          <Show
            when={stats().summary.total_requests > 0}
            fallback={<KeyPortalEmptyState tr={props.tr} rangeLabel={props.tr(store.range)} />}
          >
            <KeyPortalUsageTables tr={props.tr} locale={locale()} models={stats().models} recent={stats().recent_requests} />
          </Show>
        </>}</Show>
      </main>
    </div>
  );
}
