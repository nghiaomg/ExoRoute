import { For, Show } from 'solid-js';
import { formatCostMicroUsd, formatCount, formatRequestTime, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { KeyPortalModelRow, KeyPortalRequestRow } from '../../lib/api/keyPortal';

export const RECENT_REQUESTS_SHOWN = 20;

export interface KeyPortalUsageTablesProps {
  tr: Translate;
  locale: Locale;
  models: KeyPortalModelRow[];
  recent: KeyPortalRequestRow[];
}

const th = 'px-3 py-2 text-left text-xs font-medium text-muted whitespace-nowrap';
const thNum = `${th} text-right`;
const td = 'px-3 py-2.5 text-sm text-ink whitespace-nowrap';
const tdNum = `${td} text-right tabular-nums`;
const tdMono = `${td} text-[13px] [font-family:var(--mono)]`;

function statusClass(status: number): string {
  if (status >= 200 && status < 300) return 'bg-ok-bg text-ok';
  if (status >= 500) return 'bg-fail-bg text-fail';
  return 'bg-warn-bg text-warn';
}

export default function KeyPortalUsageTables(props: KeyPortalUsageTablesProps) {
  const shown = () => props.recent.slice(0, RECENT_REQUESTS_SHOWN);
  return <div class="grid gap-6">
    <section class="grid gap-3 rounded-xl border border-rule bg-surface" aria-labelledby="key-portal-models-title">
      <h2 id="key-portal-models-title" class="m-0 px-4 pt-4 text-base font-semibold text-ink">{props.tr('Model breakdown')}</h2>
      <div class="overflow-x-auto">
        <table class="w-full border-collapse">
          <thead class="border-b border-rule">
            <tr>
              <th class={th}>{props.tr('Model')}</th>
              <th class={th}>{props.tr('Provider')}</th>
              <th class={thNum}>{props.tr('Requests')}</th>
              <th class={thNum}>{props.tr('Failed')}</th>
              <th class={thNum}>{props.tr('Tokens')}</th>
              <th class={thNum}>{props.tr('Average Latency')}</th>
              <th class={thNum}>{props.tr('Cost')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.models}>{(row) => <tr class="border-b border-rule last:border-b-0">
              <td class={tdMono}>{row.model}</td>
              <td class={td}>{row.provider}</td>
              <td class={tdNum}>{formatCount(row.requests, props.locale)}</td>
              <td class={`${tdNum} ${row.failed > 0 ? 'text-fail' : ''}`}>{formatCount(row.failed, props.locale)}</td>
              <td class={tdNum}>{formatCount(row.total_tokens, props.locale)}</td>
              <td class={tdNum}>{Math.round(row.avg_latency_ms)} ms</td>
              <td class={tdNum}>{formatCostMicroUsd(row.cost_micro_usd, props.locale)}</td>
            </tr>}</For>
          </tbody>
        </table>
      </div>
      <Show when={props.models.length === 0}>
        <p class="m-0 px-4 pb-4 text-sm text-muted">{props.tr('No usage recorded yet.')}</p>
      </Show>
    </section>

    <section class="grid gap-3 rounded-xl border border-rule bg-surface" aria-labelledby="key-portal-recent-title">
      <div class="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
        <h2 id="key-portal-recent-title" class="m-0 text-base font-semibold text-ink">{props.tr('Recent requests')}</h2>
        <Show when={props.recent.length > RECENT_REQUESTS_SHOWN}>
          <p class="m-0 text-xs text-muted">{props.tr('Showing the latest {shown} of {total} recent requests. Export JSON for the full range.', { shown: RECENT_REQUESTS_SHOWN, total: props.recent.length })}</p>
        </Show>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full border-collapse">
          <thead class="border-b border-rule">
            <tr>
              <th class={th}>{props.tr('Time')}</th>
              <th class={th}>{props.tr('Model')}</th>
              <th class={th}>{props.tr('Status')}</th>
              <th class={thNum}>{props.tr('Tokens')}</th>
              <th class={thNum}>{props.tr('Latency')}</th>
              <th class={thNum}>{props.tr('Cost')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={shown()}>{(row) => <tr class="border-b border-rule last:border-b-0">
              <td class={td}>{formatRequestTime(row.timestamp, props.locale)}</td>
              <td class={tdMono}>{row.model}</td>
              <td class={td}><span class={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium [font-family:var(--mono)] ${statusClass(row.status_code)}`}>{row.status_code}</span></td>
              <td class={tdNum}>{formatCount(row.input_tokens + row.output_tokens, props.locale)}</td>
              <td class={tdNum}>{row.latency_ms} ms</td>
              <td class={tdNum}>{formatCostMicroUsd(row.cost_micro_usd, props.locale)}</td>
            </tr>}</For>
          </tbody>
        </table>
      </div>
      <Show when={props.recent.length === 0}>
        <p class="m-0 px-4 pb-4 text-sm text-muted">{props.tr('No requests yet.')}</p>
      </Show>
    </section>
  </div>;
}
