import { For, Show, onMount } from 'solid-js';
import type { KeyPortalSession } from '../../lib/api/keyPortal';
import { formatCostMicroUsd, formatCount, formatDate, formatPercent, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { buttonClass } from '../../components/ui/button-classes';
import KeyPortalEmptyState from './KeyPortalEmptyState';
import KeyPortalUsageTables from './KeyPortalUsageTables';
import { createKeyPortalStore, KEY_PORTAL_RANGES } from './key-portal.store';

const smButton = buttonClass('default', 'sm');
const segButton = 'h-8 border-0 bg-transparent px-3 text-sm text-muted hover:text-ink aria-pressed:bg-solid aria-pressed:text-[var(--solid-ink)]';
const banner = 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-4 py-3 text-sm text-fail';
const metricCard = 'grid min-w-0 content-start gap-1 rounded-xl border border-rule bg-surface p-4';
const metricLabel = 'text-xs font-medium text-muted';
const metricValue = 'text-2xl font-semibold tabular-nums tracking-tight text-ink';
const metricSub = 'text-xs text-muted';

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
  const rangeLabel = () => props.tr(store.range);
  onMount(() => { store.mount(); });

  const rangeLabelFor = (range: string) => props.tr(range);
  const cost = (micro: number | null | undefined) => formatCostMicroUsd(micro, locale());

  return (
    <div class="min-h-dvh text-ink">
      <header class="border-b border-rule bg-surface">
        <div class="mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-6">
          <span class="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
          <span class="grid size-7 place-items-center rounded-lg bg-solid text-[11px] font-bold text-[var(--solid-ink)]">EX</span>
          ExoRoute
          <span class="font-normal text-muted">{props.tr('Key portal')}</span>
        </span>
        <span class="flex-1" />
          <button class={smButton} type="button" onClick={props.onSignOut}>{props.tr('Sign out')}</button>
        </div>
      </header>

      <main class="mx-auto grid max-w-[1440px] gap-6 px-6 py-8">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="grid min-w-0 gap-2">
            <h1 class="m-0 text-2xl font-semibold tracking-tight">{key().name}</h1>
            <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
              <span class="rounded-md border border-rule bg-surface-2 px-2 py-0.5 text-xs text-ink [font-family:var(--mono)]">{key().prefix}…</span>
              <span class={`rounded-full px-2 py-0.5 text-xs font-medium ${key().enabled ? 'bg-ok-bg text-ok' : 'bg-fail-bg text-fail'}`}>
                {key().enabled ? props.tr('Enabled') : props.tr('Disabled')}
              </span>
              <span>{props.tr('Created')} {formatDate(key().created_at, locale())}</span>
              <span>· {props.tr('Last used')} {key().last_used_at ? formatDate(key().last_used_at as string, locale()) : props.tr('Never')}</span>
              <Show when={key().expires_at}>
                <span>· {props.tr('Expires')} {formatDate(key().expires_at as string, locale())}</span>
              </Show>
              <Show when={key().max_cost_micro_usd != null}>
                <span>· {props.tr('Spend {spent} of {cap} cap', { spent: cost(key().spent_cost_micro_usd ?? 0), cap: cost(key().max_cost_micro_usd) })}</span>
              </Show>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <div class="inline-flex overflow-hidden rounded-lg border border-rule bg-surface" role="group" aria-label={props.tr('Time range')}>
              <For each={KEY_PORTAL_RANGES}>{(option) => <button type="button" class={segButton} aria-pressed={store.range === option} onClick={() => store.pickRange(option)}>{rangeLabelFor(option)}</button>}</For>
            </div>
            <button class={smButton} type="button" onClick={() => void store.exportJson(key().id)}>{props.tr('Export JSON')}</button>
            <button class={smButton} type="button" onClick={() => void store.load()}>{props.tr('Refresh')}</button>
          </div>
        </div>

        <Show when={store.errorMessage}>
          <div class={banner} role="alert">
            <span>{store.errorMessage}</span>
            <button class={smButton} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button>
          </div>
        </Show>

        <Show when={!store.errorMessage && store.loading && !store.stats}>
          <p class="m-0 text-sm text-muted" role="status">{props.tr('Loading')}</p>
        </Show>

        <Show when={!store.errorMessage && store.stats}>{(stats) => <>
          <dl class="m-0 grid grid-cols-2 gap-3 md:grid-cols-4">
            <div class={metricCard}>
              <dt class={metricLabel}>{props.tr('Requests')}</dt>
              <dd class={metricValue}>{formatCount(stats().summary.total_requests, locale())}</dd>
              <dd class={metricSub}>{props.tr('{ok} succeeded · {failed} failed', { ok: formatCount(stats().summary.success_requests, locale()), failed: formatCount(stats().summary.failed_requests, locale()) })}</dd>
            </div>
            <div class={metricCard}>
              <dt class={metricLabel}>{props.tr('Success rate')}</dt>
              <dd class={metricValue}>{stats().summary.total_requests > 0 ? formatPercent(stats().summary.success_rate, locale()) : '—'}</dd>
              <dd class={metricSub}>{rangeLabel()}</dd>
            </div>
            <div class={metricCard}>
              <dt class={metricLabel}>{props.tr('Tokens')}</dt>
              <dd class={metricValue}>{formatCount(stats().summary.total_tokens, locale())}</dd>
              <dd class={metricSub}>{props.tr('{input} in · {output} out', { input: formatCount(stats().summary.input_tokens, locale()), output: formatCount(stats().summary.output_tokens, locale()) })}</dd>
            </div>
            <div class={metricCard}>
              <dt class={metricLabel}>{props.tr('Average Latency')}</dt>
              <dd class={metricValue}>{Math.round(stats().summary.avg_latency_ms)} ms</dd>
              <dd class={metricSub}>{props.tr('Cost')} {cost(stats().summary.total_cost_micro_usd)}</dd>
            </div>
          </dl>

          <Show
            when={stats().summary.total_requests > 0}
            fallback={<KeyPortalEmptyState tr={props.tr} rangeLabel={rangeLabel()} />}
          >
            <KeyPortalUsageTables tr={props.tr} locale={locale()} models={stats().models} recent={stats().recent_requests} />
          </Show>
        </>}</Show>
      </main>
    </div>
  );
}
