import { For, Show } from 'solid-js';
import { formatCount, formatDate, formatPercent, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { ProviderQuotaOverviewRow } from '../../lib/types';

export interface QuotaOverviewPanelProps {
  tr: Translate;
  locale: Locale;
  rows: ProviderQuotaOverviewRow[];
  loading: boolean;
  errorMessage: string;
  hasMore: boolean;
  onLoadMore: () => void;
}

const HEAD_CLASS = 'px-3 py-2 text-left text-micro font-semibold uppercase tracking-wide text-ink-3';
const CELL_CLASS = 'px-3 py-2 align-middle text-xs text-ink';

function statusText(row: ProviderQuotaOverviewRow, tr: Translate): string {
  if (row.status === 'known') return tr('Known');
  if (row.status === 'unsupported') return tr('Unsupported');
  return tr('Unknown');
}

function formatStamp(value: number | null, locale: Locale): string {
  return value === null ? '—' : formatDate(new Date(value).toISOString(), locale);
}

export default function QuotaOverviewPanelSolid(props: QuotaOverviewPanelProps) {
  return (
    <section class="grid gap-3 rounded-xl border border-rule bg-surface p-4" aria-labelledby="quota-overview-title">
      <div class="grid gap-1">
        <h2 id="quota-overview-title" class="m-0 text-sm font-semibold text-ink">{props.tr('Quota across providers')}</h2>
        <p class="m-0 text-xs text-muted">{props.tr('Cached usage readings for each provider. Providers that a Highest Quota combo routes to refresh every five minutes.')}</p>
      </div>
      <Show when={props.errorMessage}>
        <p role="alert" class="m-0 text-xs text-danger">{props.errorMessage}</p>
      </Show>
      <div class="overflow-x-auto">
        <table class="w-full min-w-[640px] border-collapse">
          <thead>
            <tr class="border-b border-rule">
              <th scope="col" class={HEAD_CLASS}>{props.tr('Provider')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Status')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Headroom')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Next reset')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Keys at limit')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Last reading')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.rows}>{(row) => (
              <tr class="border-b border-rule last:border-b-0">
                <td class={CELL_CLASS}>{row.name}</td>
                <td class={CELL_CLASS}>{statusText(row, props.tr)}</td>
                <td class={CELL_CLASS}>{row.best_headroom_percent === null ? props.tr('No usage reading yet') : formatPercent(row.best_headroom_percent, props.locale)}</td>
                <td class={CELL_CLASS}>{formatStamp(row.next_reset_at, props.locale)}</td>
                <td class={CELL_CLASS}>{formatCount(row.limit_reached_keys, props.locale)}</td>
                <td class={CELL_CLASS}>{formatStamp(row.fetched_at_ms, props.locale)}</td>
              </tr>
            )}</For>
          </tbody>
        </table>
      </div>
      <Show when={!props.loading && props.rows.length === 0 && !props.errorMessage}>
        <p class="m-0 text-xs text-muted">{props.tr('No providers to show.')}</p>
      </Show>
      <Show when={props.hasMore}>
        <div>
          <button type="button" class="rounded-md border border-rule px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-sunken disabled:opacity-60" disabled={props.loading} onClick={props.onLoadMore}>{props.tr('Load more')}</button>
        </div>
      </Show>
    </section>
  );
}
