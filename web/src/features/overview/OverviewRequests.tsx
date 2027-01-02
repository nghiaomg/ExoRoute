import { createMemo, createSignal, For, Show } from 'solid-js';
import { formatCostMicroUsd, formatCount, formatDate, formatTokenCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPage } from '../../lib/navigation/navigation';
import type { Provider, RequestLog } from '../../lib/types';
import RequestDetailDrawerSolid from '../../components/ui/RequestDetailDrawer';
import { filterRequests, type RequestFilter } from './overview.data';

const INPUT = 'h-[34px] w-full rounded-[8px] border border-rule bg-surface px-2.5 py-0 text-ink outline-0 transition-[border-color] duration-[120ms] ease-[ease] focus:border-ink placeholder:text-ink-3';
const SEG = 'inline-flex max-w-full flex-wrap overflow-hidden rounded-[8px] border border-rule bg-surface';
const SEG_BUTTON = 'h-[30px] border-0 bg-transparent px-3 text-body text-muted hover:text-ink [&+button]:border-l [&+button]:border-rule aria-pressed:bg-solid aria-pressed:text-[var(--solid-ink)]';
const PANEL = 'min-w-0 max-w-full';
const SEC_HEAD = 'mb-4 flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-4 gap-y-2';
const SEC_TITLE = 'text-[15px] font-semibold';
const SEC_SUB = 'mt-0.5 text-body text-muted';
const TEXT_LINK = 'border-0 bg-transparent p-0 text-body text-ink underline-offset-[3px] hover:underline';
const FILTERS = 'mb-3 flex min-w-0 max-w-full flex-wrap items-center gap-2.5 [&>*]:min-w-0 [&>*]:max-w-full';
const TABLE_WRAP = 'w-full min-w-0 max-w-full overflow-x-auto';
const MONO = 'font-[family-name:var(--mono)] text-[13px]';
const VISIBLE_ROWS = 10;

interface OverviewRequestsSolidProps {
  tr: Translate;
  locale: Locale;
  requests: RequestLog[];
  totalRequests?: number;
  providers?: Provider[];
  onNavigate: (page: DashboardPage) => void;
}

export default function OverviewRequestsSolid(props: OverviewRequestsSolidProps) {
  const [status, setStatus] = createSignal<RequestFilter>('all');
  const [query, setQuery] = createSignal('');
  const [selected, setSelected] = createSignal<RequestLog | null>(null);
  const visible = createMemo(() => filterRequests(props.requests, status(), query()));
  const totalRequests = () => props.totalRequests ?? props.requests.length;
  const rowKey = (request: RequestLog, index: number) => `${request.id ?? request.request_id ?? ''}:${request.created_at}:${index}`;
  const statusText = (request: RequestLog) => request.status ? String(request.status) : '…';
  const outcome = (request: RequestLog) => request.status != null && request.status >= 200 && request.status < 300 ? 'ok' : 'fail';
  const providerNames = createMemo(() => new Map((props.providers ?? []).map((provider) => [provider.id, provider.name])));
  const providerName = (request: RequestLog) => request.provider_id ? providerNames().get(request.provider_id) ?? request.provider_id : null;
  const latency = (request: RequestLog) => request.duration_ms == null
    ? '—'
    : request.duration_ms >= 1000
      ? `${(request.duration_ms / 1000).toFixed(2)} s`
      : `${formatCount(request.duration_ms, props.locale)} ms`;

  return (
    <>
      <section class={PANEL}>
        <div class={SEC_HEAD}>
          <div>
            <h2 class={SEC_TITLE}>{props.tr('Recent requests')}</h2>
            <p class={SEC_SUB}>{props.tr('Latest gateway traffic.')}</p>
          </div>
          <button class={TEXT_LINK} type="button" onClick={() => props.onNavigate('requests')}>{props.tr('View all')}</button>
        </div>
        <div class={FILTERS}>
          <div class={SEG} role="group" aria-label={props.tr('Filter by status')}>
            <For each={[
              { key: 'all', label: props.tr('All') },
              { key: 'success', label: props.tr('Success') },
              { key: 'errors', label: props.tr('Errors') },
            ] as const}>{(pill) => (
              <button class={SEG_BUTTON} type="button" aria-pressed={status() === pill.key} onClick={() => setStatus(pill.key)}>{pill.label}</button>
            )}</For>
          </div>
          <input
            class={`${INPUT} min-w-[160px] max-w-full flex-[0_1_260px]`}
            type="search"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            aria-label={props.tr('Filter by model')}
            placeholder={props.tr('Filter by model')}
          />
        </div>
        <div class={`${TABLE_WRAP} stack-table`}>
          <table>
            <thead>
              <tr>
                <th scope="col">{props.tr('Time')}</th>
                <th scope="col">{props.tr('Status')}</th>
                <th scope="col">{props.tr('Model')}</th>
                <th scope="col">{props.tr('Provider')}</th>
                <th scope="col" class="text-right tabular-nums">{props.tr('Tokens (in / out)')}</th>
                <th scope="col" class="text-right tabular-nums">{props.tr('Cost')}</th>
                <th scope="col" class="text-right tabular-nums">{props.tr('Latency')}</th>
              </tr>
            </thead>
            <tbody>
              <For each={visible().slice(0, VISIBLE_ROWS)}>{(request, index) => (
                <tr
                  data-clickable
                  data-row-key={rowKey(request, index())}
                  tabIndex={0}
                  onClick={() => setSelected(request)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setSelected(request);
                    }
                  }}
                >
                  <td data-label={props.tr('Time')} class="stack-wide whitespace-nowrap tabular-nums">{formatDate(request.created_at, props.locale)}</td>
                  <td data-label={props.tr('Status')}><span class={`inline-block min-w-9 font-[family-name:var(--mono)] text-[13px] font-medium ${outcome(request) === 'ok' ? 'text-ink-2' : 'text-fail'}`}>{statusText(request)}</span></td>
                  <td class={`${MONO} stack-wide break-all`}>{request.model}</td>
                  <td data-label={props.tr('Provider')}>{providerName(request) ?? '—'}</td>
                  <td data-label={props.tr('Tokens (in / out)')} class="text-right tabular-nums">
                    {formatTokenCount(request.input_tokens, props.locale)} / {formatTokenCount(request.output_tokens, props.locale)}
                    <Show when={(request.cached_tokens ?? 0) > 0}><span class="block text-xs text-muted">{props.tr('Cached')} {formatTokenCount(request.cached_tokens ?? 0, props.locale)}</span></Show>
                  </td>
                  <td data-label={props.tr('Cost')} class="text-right tabular-nums">{formatCostMicroUsd(request.cost_micro_usd, props.locale)}</td>
                  <td data-label={props.tr('Latency')} class="text-right tabular-nums">{latency(request)}</td>
                </tr>
              )}</For>
              <Show when={!visible().length}>
                <tr>
                  <td colSpan={7} class="stack-wide px-0 py-5 text-center text-muted">
                    {totalRequests() === 0 ? props.tr('No requests recorded yet') : props.tr('No requests match your filter')}
                  </td>
                </tr>
              </Show>
            </tbody>
          </table>
        </div>
      </section>
      <RequestDetailDrawerSolid row={selected()} providerName={selected() ? providerName(selected()!) ?? undefined : undefined} tr={props.tr} locale={props.locale} onClose={() => setSelected(null)} />
    </>
  );
}
