import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { ChevronRight } from 'lucide-solid';
import { formatCostMicroUsd, formatCount, parseUtcTimestamp, requestDurationMs, type Translate } from '../../lib/format';
import { getIntlLocale, type Locale } from '../../lib/i18n';
import { modelLogoSrc } from '../../lib/model-logo';
import { providerLogo } from '../../lib/provider-logo';
import { isLiveRequest, type Provider, type RequestLiveRow, type RequestLog } from '../../lib/types';
import { modelLogoSrc as subqModelLogo } from './model-logo-source';
import { requestIdentity } from './request.state';
import { REQUEST_COLUMNS, type RequestColumn, type RequestColumnLayout } from './request.visibility';

type Row = RequestLog | RequestLiveRow;

interface RequestRecordsProps {
  tr: Translate;
  locale: Locale;
  rows: Row[];
  providers: Provider[];
  layout: RequestColumnLayout;
  liveClock: number;
  onOpen: (row: Row) => void;
}

export default function RequestRecords(props: RequestRecordsProps) {
  const columns = createMemo(() => props.layout.order.filter((column) => !props.layout.hidden[column]));
  const minimumWidth = createMemo(() => 240 + columns().reduce((width, column) => width + REQUEST_COLUMNS[column].width, 0));
  const providersById = createMemo(() => new Map(props.providers.map((provider) => [provider.id, {
    name: provider.name,
    logo: providerLogo(provider.logo_url, provider.adapter_id, provider.id, provider.name),
  }])));
  const timeFormatter = createMemo(() => new Intl.DateTimeFormat(getIntlLocale(props.locale), { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  const dateFormatter = createMemo(() => new Intl.DateTimeFormat(getIntlLocale(props.locale), { dateStyle: 'medium' }));
  const secondsFormatter = createMemo(() => new Intl.NumberFormat(getIntlLocale(props.locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const [mobile, setMobile] = createSignal(false);
  const [tableWidth, setTableWidth] = createSignal(0);
  const [viewportHeight, setViewportHeight] = createSignal(0);
  const [tableHeight, setTableHeight] = createSignal(0);
  let scrollRegion!: HTMLDivElement;
  let table!: HTMLTableElement;
  const canScroll = () => tableWidth() > 0 && tableWidth() < minimumWidth();
  const shouldFocusRegion = () => canScroll() || tableHeight() > viewportHeight();

  createEffect(() => {
    if (!scrollRegion) return;
    if (shouldFocusRegion()) scrollRegion.tabIndex = 0;
    else scrollRegion.removeAttribute('tabindex');
  });

  onMount(() => {
    const media = window.matchMedia('(max-width: 720px)');
    const updateMedia = () => setMobile(media.matches);
    updateMedia();
    media.addEventListener('change', updateMedia);
    const resize = new ResizeObserver(() => {
      setTableWidth(scrollRegion.clientWidth);
      setViewportHeight(scrollRegion.clientHeight);
      setTableHeight(table.clientHeight);
    });
    resize.observe(scrollRegion);
    resize.observe(table);
    onCleanup(() => {
      media.removeEventListener('change', updateMedia);
      resize.disconnect();
    });
  });

  function rowKey(row: Row, index: number): string {
    return isLiveRequest(row) ? row.live_id : `${requestIdentity(row)}:${index}`;
  }

  function statusClass(row: Row): string {
    if (isLiveRequest(row)) return 'badge--warn';
    const status = row.status ?? 0;
    if (!status) return '';
    if (status >= 200 && status < 300) return 'badge--ok';
    if (status >= 400 && status < 500) return 'badge--warn';
    return 'badge--fail';
  }

  function durationLabel(row: Row): string {
    const ms = requestDurationMs(row, props.liveClock);
    if (ms === null) return '—';
    return ms >= 1000 ? `${secondsFormatter().format(ms / 1000)} s` : `${formatCount(ms, props.locale)} ms`;
  }

  function model(row: Row, desktop: boolean) {
    const modelName = row.model.slice(row.model.lastIndexOf('/') + 1);
    const logo = modelLogoSrc(modelName) ?? subqModelLogo(row.model) ?? modelLogoSrc(row.model);
    const proxy = row.proxy_name?.trim() || row.proxy_id?.trim();
    return <span class="req-model flex min-w-0 items-start gap-[8px]">
      <Show when={logo}>{(source) => <img class="req-model-logo h-[22px] w-[22px] shrink-0 object-contain" src={source()} alt="" loading="lazy" referrerpolicy="no-referrer" />}</Show>
      <span class="req-model-text grid min-w-0 flex-1 gap-1">
        <Show when={desktop} fallback={<strong class="block min-w-0 [overflow-wrap:anywhere]">{row.model}</strong>}>
          <button type="button" class="req-model-link flex w-full min-w-0 items-center justify-between gap-1 border-0 bg-transparent p-0.5 text-start text-ink hover:text-accent hover:underline" title={props.tr('Request details')} onClick={(event) => { event.stopPropagation(); props.onOpen(row); }}>
            <strong class="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={row.model}>{row.model}</strong><ChevronRight size={14} class="shrink-0 text-muted" aria-hidden="true" />
          </button>
        </Show>
        <Show when={row.request_id}><small class="req-id overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[11px] text-muted" title={row.request_id}>{row.request_id}</small></Show>
        <Show when={(row.route_alias && row.route_alias !== row.model && !props.layout.hidden.combo) || proxy || row.reasoning_effort}>
          <span class="req-model-tags flex min-w-0 flex-wrap gap-1">
            <Show when={row.route_alias && row.route_alias !== row.model && !props.layout.hidden.combo}><span class="chip max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-1.5 py-px" title={row.route_alias ?? undefined}>{row.route_alias}</span></Show>
            <Show when={row.reasoning_effort}><span class="chip max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-1.5 py-px" title={row.reasoning_effort ?? undefined}>{row.reasoning_effort}</span></Show>
            <Show when={proxy}><span class="chip max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-1.5 py-px" title={proxy ?? undefined}>{proxy}</span></Show>
          </span>
        </Show>
      </span>
    </span>;
  }

  function cell(column: RequestColumn, row: Row) {
    if (column === 'time') {
      const date = parseUtcTimestamp(row.created_at);
      return Number.isFinite(date.getTime())
        ? <time class="req-time grid gap-0.5 whitespace-nowrap" datetime={date.toISOString()}><span class="mono">{isLiveRequest(row) ? props.tr('now') : timeFormatter().format(date)}</span><small class="text-[11px] text-muted">{dateFormatter().format(date)}</small></time>
        : '—';
    }
    if (column === 'status') return <span class={`status-code badge ${statusClass(row)}`}>{isLiveRequest(row) ? props.tr('LIVE') : row.status || '—'}</span>;
    if (column === 'provider') {
      const provider = row.provider_id ? providersById().get(row.provider_id) : undefined;
      const label = provider?.name || row.provider_id || '—';
      return <span class="req-provider flex min-w-0 items-center gap-[7px]">
        <Show when={provider?.logo}>{(source) => <img class="req-provider-logo h-[18px] w-[18px] shrink-0 object-contain" src={source()} alt="" loading="lazy" referrerpolicy="no-referrer" />}</Show>
        <span class="req-truncate block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={label}>{label}</span>
      </span>;
    }
    if (column === 'key') return <span class="req-truncate block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={row.api_key_name ?? undefined}>{row.api_key_name || '—'}</span>;
    if (column === 'latency') return durationLabel(row);
    if (column === 'tokens') return <span class="req-token-values grid gap-0.5">
      <span class="flex items-baseline justify-between gap-1"><small class="text-[11px] text-muted">{props.tr('Input')}</small><strong class="font-semibold">{formatCount(row.input_tokens, props.locale)}</strong></span>
      <span class="flex items-baseline justify-between gap-1"><small class="text-[11px] text-muted">{props.tr('Output')}</small><strong class="font-semibold">{formatCount(row.output_tokens, props.locale)}</strong></span>
      <Show when={(row.cached_tokens ?? 0) > 0}><span class="flex items-baseline justify-between gap-1"><small class="text-[11px] text-muted">{props.tr('Cache')}</small><strong class="font-semibold">{formatCount(row.cached_tokens, props.locale)}</strong></span></Show>
    </span>;
    return formatCostMicroUsd(row.cost_micro_usd) || '—';
  }

  function mobileCard(row: Row) {
    return <>
      {model(row, false)}
      <Show when={columns().length}>
        <span class="req-mobile-fields grid w-full grid-cols-[repeat(auto-fit,minmax(min(100%,112px),1fr))] gap-x-[12px] gap-y-[8px] text-start">
          <For each={columns()}>{(column) => <span class="req-mobile-field grid min-w-0 content-start gap-0.5 text-xs"><small class="text-[11px] text-muted">{props.tr(REQUEST_COLUMNS[column].label)}</small><span>{cell(column, row)}</span></span>}</For>
        </span>
      </Show>
    </>;
  }

  function rowKeyDown(event: KeyboardEvent, row: Row): void {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    props.onOpen(row);
  }

  return <>
    <Show when={canScroll()}><p class="req-scroll-hint mb-1.5 mt-0 text-xs text-muted max-[720px]:hidden">{props.tr('Swipe horizontally to see more columns')}</p></Show>
    <div class="table-wrap req-table-wrap isolate max-h-[min(66vh,680px)] overflow-auto [scrollbar-width:none] max-[720px]:hidden" role="region" ref={scrollRegion} aria-label={props.tr(canScroll() ? 'Requests table, scroll horizontally' : 'Requests')}>
      <table class="req-table table-fixed! border-separate! border-spacing-0! text-[13px]!" ref={table} style={{ 'min-width': `${minimumWidth()}px` }}>
        <colgroup><col style={{ width: '240px' }} /><For each={columns()}>{(column) => <col style={{ width: `${REQUEST_COLUMNS[column].width}px` }} />}</For></colgroup>
        <thead><tr>
          <th class="req-pinned sticky start-0 top-0 z-[3] border-b border-ink bg-paper px-[10px]! py-[9px]! text-start! font-semibold!" scope="col">{props.tr('Model')}</th>
          <For each={columns()}>{(column) => <th class={`sticky top-0 z-[2] border-b border-ink bg-paper px-[10px]! py-[9px]! font-semibold! ${REQUEST_COLUMNS[column].numeric ? 'text-end! tabular-nums whitespace-nowrap' : 'text-start!'}`} scope="col">{props.tr(REQUEST_COLUMNS[column].label)}</th>}</For>
        </tr></thead>
        <tbody>
          <For each={props.rows} fallback={<tr><td colSpan={columns().length + 1} class="empty empty-state p-6 text-center text-muted">{props.tr('No requests match the current filters.')}</td></tr>}>
            {(row, index) => <tr data-clickable data-row-key={rowKey(row, index())} tabIndex={0} class="group cursor-pointer hover:bg-hover focus-within:bg-hover focus-visible:outline-2 focus-visible:outline-accent last:[&>th]:border-b-0 last:[&>td]:border-b-0" onClick={() => props.onOpen(row)} onKeyDown={(event) => rowKeyDown(event, row)}>
              <th class="req-pinned sticky start-0 z-[1] bg-paper px-[10px]! py-[9px]! text-start! font-normal group-hover:bg-hover" scope="row">{model(row, true)}</th>
              <For each={columns()}>{(column) => <td class={`px-[10px]! py-[9px]! ${REQUEST_COLUMNS[column].numeric ? 'text-end! tabular-nums whitespace-nowrap' : 'text-start!'}`}>{cell(column, row)}</td>}</For>
            </tr>}
          </For>
        </tbody>
      </table>
    </div>
    <Show when={mobile()}>
      <ul class="req-mobile-list m-0 grid min-w-0 list-none gap-[8px] p-0" aria-label={props.tr('Requests')}>
        <For each={props.rows} fallback={<li class="rounded-xl border border-[var(--rule)] bg-surface p-4 text-center text-[13px] text-muted">{props.tr('No requests match the current filters.')}</li>}>
          {(row, index) => <li data-row-key={rowKey(row, index())} class="min-w-0 overflow-hidden rounded-xl border border-[var(--rule)] bg-surface"><button type="button" class="flex w-full min-w-0 flex-col gap-1.5 p-3 text-start transition-colors active:bg-hover" onClick={() => props.onOpen(row)}>{mobileCard(row)}</button></li>}
        </For>
      </ul>
    </Show>
  </>;
}
