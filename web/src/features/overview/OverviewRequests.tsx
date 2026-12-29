import { createMemo, createSignal, For, Show } from 'solid-js';
import { formatCount, formatTokenCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPage } from '../../lib/navigation';
import type { RequestLog } from '../../lib/types';
import RequestDetailDrawerSolid from '../../components/ui/RequestDetailDrawer';
import { filterRequests, type RequestFilter } from './overview.data';

interface OverviewRequestsSolidProps {
  tr: Translate;
  locale: Locale;
  requests: RequestLog[];
  totalRequests?: number;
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
  const latency = (request: RequestLog) => request.duration_ms == null
    ? '—'
    : request.duration_ms >= 1000
      ? `${(request.duration_ms / 1000).toFixed(2)} s`
      : `${formatCount(request.duration_ms, props.locale)} ms`;

  return (
    <>
      <section class="panel">
        <div class="sec-head">
          <div>
            <h2>{props.tr('Recent requests')}</h2>
            <p>{props.tr('Latest gateway traffic.')}</p>
          </div>
          <button class="text-link" type="button" onClick={() => props.onNavigate('requests')}>{props.tr('View all')}</button>
        </div>
        <div class="filters">
          <div class="seg" role="group" aria-label={props.tr('Filter by status')}>
            <For each={[
              { key: 'all', label: props.tr('All') },
              { key: 'success', label: props.tr('Success') },
              { key: 'errors', label: props.tr('Errors') },
            ] as const}>{(pill) => (
              <button type="button" aria-pressed={status() === pill.key} onClick={() => setStatus(pill.key)}>{pill.label}</button>
            )}</For>
          </div>
          <input
            class="input field--inline"
            type="search"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            aria-label={props.tr('Filter by model')}
            placeholder={props.tr('Filter by model')}
          />
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">{props.tr('Status')}</th>
                <th scope="col">{props.tr('Model')}</th>
                <th scope="col">{props.tr('Combo')}</th>
                <th scope="col" class="num">{props.tr('Tokens')}</th>
                <th scope="col" class="num">{props.tr('Latency')}</th>
                <th scope="col">{props.tr('Cache')}</th>
              </tr>
            </thead>
            <tbody>
              <For each={visible()}>{(request, index) => (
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
                  <td><span class={`code code--${outcome(request)}`}>{statusText(request)}</span></td>
                  <td class="mono">{request.model}</td>
                  <td class="mono">{request.route_alias ?? '—'}</td>
                  <td class="num">{formatTokenCount(request.input_tokens, props.locale)} / {formatTokenCount(request.output_tokens, props.locale)}</td>
                  <td class="num">{latency(request)}</td>
                  <td>{(request.cached_tokens ?? 0) > 0 ? props.tr('Cache hit') : '—'}</td>
                </tr>
              )}</For>
              <Show when={!visible().length}>
                <tr>
                  <td colSpan={6} class="empty">
                    {totalRequests() === 0 ? props.tr('No requests recorded yet') : props.tr('No requests match your filter')}
                  </td>
                </tr>
              </Show>
            </tbody>
          </table>
        </div>
      </section>
      <RequestDetailDrawerSolid row={selected()} tr={props.tr} locale={props.locale} onClose={() => setSelected(null)} />
    </>
  );
}
