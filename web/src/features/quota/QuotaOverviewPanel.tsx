import { For, Show } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import { formatCount, formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { ProviderQuotaOverviewRow } from '../../lib/types';

interface QuotaOverviewPanelProps {
  tr: Translate;
  locale: Locale;
  rows: ProviderQuotaOverviewRow[];
  loading: boolean;
  errorMessage: string;
  hasMore: boolean;
  onLoadMore: () => void;
  onRetry: () => void;
}

const HEAD_CLASS = 'px-3 py-2 text-left text-xs font-medium text-muted';
const CELL_CLASS = 'px-3 py-2 align-middle text-sm text-ink-2';
const HINT_CLASS = 'mt-0.5 text-xs text-muted';
const COLUMNS = 6;

function statusText(row: ProviderQuotaOverviewRow, tr: Translate): string {
  if (row.status === 'known') return tr('Known');
  if (row.status === 'unsupported') return tr('Unsupported');
  return tr('Unknown');
}

function statusHint(row: ProviderQuotaOverviewRow, tr: Translate): string | null {
  if (row.status === 'unknown') return tr('No reading yet. Refresh retries the check. If it stays empty, verify the provider keys and connection.');
  if (row.status === 'unsupported') return tr('Usage is not reported by this provider adapter.');
  return null;
}

function formatStamp(value: number | null, locale: Locale): string {
  return value === null ? '—' : formatDate(new Date(value).toISOString(), locale);
}

function attentionRank(row: ProviderQuotaOverviewRow): number {
  if (row.limit_reached_keys > 0) return 0;
  if (row.status === 'unknown') return 1;
  if (row.status === 'known') return 2;
  return 3;
}

export default function QuotaOverviewPanelSolid(props: QuotaOverviewPanelProps) {
  const sortedRows = () => [...props.rows].sort((a, b) => attentionRank(a) - attentionRank(b));
  const headroomText = (row: ProviderQuotaOverviewRow): string => (
    row.status !== 'known' || row.best_headroom_percent === null
      ? '—'
      : props.tr('{percent}% remaining', { percent: Math.round(row.best_headroom_percent) })
  );
  const keysAtLimitText = (row: ProviderQuotaOverviewRow): string => (
    row.status !== 'known' ? '—' : formatCount(row.limit_reached_keys, props.locale)
  );

  return (
    <section class="grid gap-3 rounded-xl border border-rule bg-surface p-4" aria-labelledby="quota-overview-title">
      <div class="grid gap-1">
        <h2 id="quota-overview-title" class="m-0 text-sm font-semibold text-ink">{props.tr('Quota across providers')}</h2>
        <p class="m-0 text-xs text-muted">{props.tr('Last known usage for each provider. Providers a Highest Quota combo uses refresh every five minutes, others every 15 minutes. Refresh updates all of them now.')}</p>
      </div>
      <Show when={props.errorMessage}>
        <div class="flex flex-wrap items-center gap-3 text-xs text-fail" role="alert">
          <p class="m-0">{props.errorMessage}</p>
          <button type="button" class={buttonClass('default', 'sm')} onClick={props.onRetry}>{props.tr('Retry')}</button>
        </div>
      </Show>
      <div class="overflow-x-auto">
        <table class="w-full min-w-[640px] border-collapse">
          <thead>
            <tr class="border-b border-rule">
              <th scope="col" class={HEAD_CLASS}>{props.tr('Provider')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Status')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Best key remaining')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Next reset')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Keys at limit')}</th>
              <th scope="col" class={HEAD_CLASS}>{props.tr('Last reading')}</th>
            </tr>
          </thead>
          <tbody>
            <Show when={props.loading && props.rows.length === 0}>
              <tr>
                <td colSpan={COLUMNS} class={CELL_CLASS} role="status">{props.tr('Loading quota providers…')}</td>
              </tr>
            </Show>
            <For each={sortedRows()}>{(row) => (
              <tr class="border-b border-rule last:border-b-0">
                <td class={CELL_CLASS}>{row.name}</td>
                <td class={CELL_CLASS}>
                  {statusText(row, props.tr)}
                  <Show when={statusHint(row, props.tr)}>
                    {(hint) => <p class={HINT_CLASS}>{hint()}</p>}
                  </Show>
                </td>
                <td class={CELL_CLASS}>{headroomText(row)}</td>
                <td class={CELL_CLASS}>{formatStamp(row.next_reset_at, props.locale)}</td>
                <td class={`${CELL_CLASS} ${row.limit_reached_keys > 0 && row.status === 'known' ? 'font-semibold text-warn' : ''}`}>{keysAtLimitText(row)}</td>
                <td class={CELL_CLASS}>{formatStamp(row.fetched_at_ms, props.locale)}</td>
              </tr>
            )}</For>
          </tbody>
        </table>
      </div>
      <Show when={!props.loading && props.rows.length === 0 && !props.errorMessage}>
        <p class="m-0 text-xs text-muted">{props.tr('No providers to show.')} {props.tr('Add a provider to start tracking quota.')}</p>
      </Show>
      <Show when={props.hasMore}>
        <div>
          <button type="button" class="rounded-md border border-rule px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-sunken disabled:opacity-60" disabled={props.loading} onClick={props.onLoadMore}>{props.tr('Load more')}</button>
        </div>
      </Show>
    </section>
  );
}
