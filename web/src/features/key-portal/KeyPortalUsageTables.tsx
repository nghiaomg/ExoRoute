import { For, Show, createSignal } from 'solid-js';
import { formatCostMicroUsd, formatCount, formatRequestTime, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { KeyPortalModelRow, KeyPortalRequestRow } from '../../lib/api/endpoints/keyPortal';
import { copyText } from '../../lib/browser/clipboard';

const RECENT_REQUESTS_SHOWN = 20;

const textAction = 'border-0 bg-transparent p-0 text-xs text-muted underline-offset-4 hover:text-ink hover:underline';

interface KeyPortalUsageTablesProps {
  tr: Translate;
  locale: Locale;
  view: 'models' | 'requests';
  models: KeyPortalModelRow[];
  recent: KeyPortalRequestRow[];
}

const th = 'border-b border-rule px-3 py-2 text-left text-xs font-medium text-muted whitespace-nowrap';
const thNum = `${th} text-right`;
const td = 'border-b border-rule px-3 py-2.5 text-sm text-ink whitespace-nowrap';
const tdNum = `${td} text-right tabular-nums`;
const tdMono = `${td} text-[13px] [font-family:var(--mono)]`;

function statusTone(status: number): string {
  if (status >= 200 && status < 300) return 'text-ok';
  if (status >= 500) return 'text-fail';
  return 'text-warn';
}

export default function KeyPortalUsageTables(props: KeyPortalUsageTablesProps) {
  const shown = () => props.recent.slice(0, RECENT_REQUESTS_SHOWN);
  const [copiedModel, setCopiedModel] = createSignal<string | null>(null);
  const copyModel = async (model: string) => {
    if (!(await copyText(model))) {
      setCopiedModel(null);
      return;
    }
    setCopiedModel(model);
    setTimeout(() => setCopiedModel((current) => (current === model ? null : current)), 1500);
  };
  return <div class="grid gap-8">
    <Show when={props.view === 'models'}>
    <section class="grid gap-3" aria-labelledby="key-portal-models-title">
      <h2 id="key-portal-models-title" class="m-0 text-base font-semibold text-ink">{props.tr('Model breakdown')}</h2>
      <div class="overflow-x-auto">
        <table class="w-full border-collapse">
          <thead>
            <tr>
              <th class={th}>{props.tr('Model')}</th>
              <th class={th}>{props.tr('Provider')}</th>
              <th class={thNum}>{props.tr('Requests')}</th>
              <th class={thNum}>{props.tr('Failed')}</th>
              <th class={thNum}>{props.tr('Input tokens')}</th>
              <th class={thNum}>{props.tr('Output tokens')}</th>
              <th class={thNum}>{props.tr('Cached tokens')}</th>
              <th class={thNum}>{props.tr('Average Latency')}</th>
              <th class={thNum}>{props.tr('Cost')}</th>
              <th class={thNum}><span class="sr-only">{props.tr('Actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            <For each={props.models}>{(row) => <tr>
              <td class={tdMono}>{row.model}</td>
              <td class={`${td} text-muted`}>{row.provider || '—'}</td>
              <td class={tdNum}>{formatCount(row.requests, props.locale)}</td>
              <td class={`${tdNum} ${row.failed > 0 ? 'text-fail' : 'text-muted'}`}>{formatCount(row.failed, props.locale)}</td>
              <td class={tdNum}>{formatCount(row.input_tokens, props.locale)}</td>
              <td class={tdNum}>{formatCount(row.output_tokens, props.locale)}</td>
              <td class={tdNum}>{formatCount(row.cached_tokens, props.locale)}</td>
              <td class={tdNum}>{Math.round(row.avg_latency_ms)} ms</td>
              <td class={tdNum}>{formatCostMicroUsd(row.cost_micro_usd, props.locale)}</td>
              <td class={`${tdNum} pr-0`}>
                <button type="button" class={textAction} aria-label={`${props.tr('Copy model ID')}: ${row.model}`} onClick={() => void copyModel(row.model)}>
                  {copiedModel() === row.model ? props.tr('Copied') : props.tr('Copy')}
                </button>
              </td>
            </tr>}</For>
          </tbody>
        </table>
      </div>
      <Show when={props.models.length === 0}>
        <p class="m-0 text-sm text-muted">{props.tr('No usage recorded yet.')}</p>
      </Show>
    </section>
    </Show>

    <Show when={props.view === 'requests'}>
    <section class="grid gap-3" aria-labelledby="key-portal-recent-title">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="key-portal-recent-title" class="m-0 text-base font-semibold text-ink">{props.tr('Recent requests')}</h2>
        <Show when={props.recent.length > RECENT_REQUESTS_SHOWN}>
          <p class="m-0 text-xs text-muted">{props.tr('Showing the latest {shown} of {total} recent requests. Export JSON for the full range.', { shown: RECENT_REQUESTS_SHOWN, total: props.recent.length })}</p>
        </Show>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full border-collapse">
          <thead>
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
            <For each={shown()}>{(row) => <tr>
              <td class={`${td} text-muted`}>{formatRequestTime(row.timestamp, props.locale)}</td>
              <td class={tdMono}>{row.model}</td>
              <td class={`${td} text-[13px] font-medium [font-family:var(--mono)] ${statusTone(row.status_code)}`}>{row.status_code}</td>
              <td class={tdNum}>{formatCount(row.input_tokens + row.output_tokens, props.locale)}</td>
              <td class={tdNum}>{row.latency_ms} ms</td>
              <td class={tdNum}>{formatCostMicroUsd(row.cost_micro_usd, props.locale)}</td>
            </tr>}</For>
          </tbody>
        </table>
      </div>
      <Show when={props.recent.length === 0}>
        <p class="m-0 text-sm text-muted">{props.tr('No requests yet.')}</p>
      </Show>
    </section>
    </Show>
  </div>;
}
