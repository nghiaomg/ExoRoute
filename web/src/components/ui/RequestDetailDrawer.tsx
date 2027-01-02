import { createEffect, createSignal, For, Show, onCleanup } from 'solid-js';
import { copyText } from '../../lib/browser/clipboard';
import { noteDialogClosed, noteDialogOpened, showDashboardToast } from '../../lib/ui/dashboard-ui';
import { formatCostMicroUsd, formatCount, formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { modalLayer } from '../../lib/ui/modal-layer';
import { attemptSteps, curlCommand, detailGroups, outputTokensPerSecond, REQUEST_DRAWER_TABS, requestDocument, responseDocument, timingSegments, type RequestDrawerTab } from '../../lib/requests/request-detail';
import { isLiveRequest, type RequestLiveRow, type RequestLog } from '../../lib/types';
import '../../styles/dialog.css';
import './request-detail-drawer.css';
import { buttonClass } from './button-classes';
import CapturedContentPanel from './CapturedContentPanel';

const CLOSE_BUTTON = 'inline-flex min-h-[34px] items-center justify-center gap-[7px] rounded-control border border-transparent bg-transparent px-2.5 text-[12px] font-medium leading-none text-ink hover:bg-hover [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease]';
const DRAWER_TAB = 'cursor-pointer border-x-0 border-t-0 border-b-2 border-b-transparent bg-transparent px-[11px] py-2 -mb-px text-[12.5px] font-semibold text-ink-2 hover:text-ink aria-selected:border-b-ink aria-selected:text-ink';
const CHIP = 'inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border border-rule bg-surface-sunken px-[7px] py-0.5 text-micro text-ink-2';

interface RequestDetailDrawerSolidProps {
  row: RequestLog | RequestLiveRow | null;
  providerName?: string;
  providerNames?: ReadonlyMap<string, string>;
  tr: Translate;
  locale: Locale;
  onClose: () => void;
}

export default function RequestDetailDrawerSolid(props: RequestDetailDrawerSolidProps) {
  const [tab, setTab] = createSignal<RequestDrawerTab | 'content'>('request');
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
  createEffect(() => {
    if (!props.row) {
      layer?.destroy();
      layer = undefined;
      return;
    }
    setTab('request');
    const element = dialog();
    if (!element?.isConnected) return;
    layer?.destroy();
    const activeLayer = modalLayer(element, { open: true, handleDismiss: false, appendToBody: false });
    layer = activeLayer;
    onCleanup(() => {
      activeLayer.destroy();
      if (layer === activeLayer) layer = undefined;
    });
  });
  createEffect(() => {
    if (!props.row) return;
    noteDialogOpened();
    onCleanup(noteDialogClosed);
  });
  onCleanup(() => layer?.destroy());

  function close(): void {
    const element = dialog();
    if (element?.open && typeof element.close === 'function') element.close();
    else props.onClose();
  }
  async function copy(value: string): Promise<void> {
    try {
      if (!(await copyText(value))) throw new Error('clipboard unavailable');
      showDashboardToast(props.tr('Copied to clipboard'));
    } catch {
      showDashboardToast(props.tr('Copy failed'));
    }
  }
  const statusText = (row: RequestLog | RequestLiveRow) => isLiveRequest(row) ? props.tr('LIVE') : row.status ? String(row.status) : '—';
  const codeClass = (row: RequestLog | RequestLiveRow) => !isLiveRequest(row) && (row.status ?? 0) >= 200 && (row.status ?? 0) < 300 ? 'text-ok' : 'text-fail';
  const timeLabel = (row: RequestLog | RequestLiveRow) => isLiveRequest(row) ? props.tr('now') : formatDate(row.created_at, props.locale);
  const durationLabel = (row: RequestLog | RequestLiveRow) => {
    if (isLiveRequest(row)) { const ms = Date.now() - row.started_at_ms; return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`; }
    if (row.duration_ms == null) return '—';
    return row.duration_ms >= 1000 ? `${(row.duration_ms / 1000).toFixed(1)} s` : `${formatCount(row.duration_ms, props.locale)} ms`;
  };

  return <Show when={props.row}>{(selected) => {
    const row = selected();
    const requestId = () => row.request_id ?? row.id ?? props.tr('Request');
    return <dialog ref={setDialog} class="modal modal--drawer request-detail-drawer" aria-labelledby="req-dialog-title" onClick={(event) => { if (event.target === event.currentTarget) close(); }} onCancel={(event) => { event.preventDefault(); close(); }} onClose={props.onClose}>
      <div class="modal-heading drawer-header flex items-start justify-between gap-4 sticky top-0 z-2 m-0 flex-none border-b border-rule bg-surface px-5 py-4"><div class="min-w-0"><h2 class="m-0 text-[17px] font-semibold tracking-[-0.01em] text-ink" id="req-dialog-title">{props.tr('Request detail')}</h2><p class="mt-[3px] text-[12px] text-muted">{requestId()} · {row.model}</p></div><button type="button" class={`button-control button-custom modal-close ${CLOSE_BUTTON}`} aria-label={props.tr('Close dialog')} onClick={close}>×</button></div>
      <div class="modal-body">
        <div class="mb-3.5 flex flex-wrap gap-1 border-b border-rule" role="tablist" aria-label={props.tr('Request detail')}><For each={REQUEST_DRAWER_TABS}>{(item) => <button type="button" role="tab" class={DRAWER_TAB} aria-selected={tab() === item.id} onClick={() => setTab(item.id)}>{props.tr(item.labelKey)}</button>}</For><Show when={!isLiveRequest(row) && row.id}><button type="button" role="tab" class={DRAWER_TAB} aria-selected={tab() === 'content'} onClick={() => setTab('content')}>{props.tr('Content')}</button></Show></div>
        <Show when={tab() === 'content' && !isLiveRequest(row)}><CapturedContentPanel id={row.id ?? ''} tr={props.tr} /></Show>
        <Show when={tab() === 'request'}>
          <h3 class="field-label mb-2">{props.tr('Request info')}</h3>
          <dl class="kv mb-3"><div><dt>{props.tr('Status')}</dt><dd><span class={`inline-block min-w-[36px] text-[13px] font-medium [font-family:var(--mono)] ${codeClass(row)}`}>{statusText(row)}</span></dd></div><div><dt>{props.tr('Time')}</dt><dd>{timeLabel(row)} · {durationLabel(row)}</dd></div><div><dt>{props.tr('Model')}</dt><dd class="[font-family:var(--mono)]">{row.model}</dd></div><div><dt>{props.tr('Provider')}</dt><dd>{props.providerName ?? row.provider_id ?? '—'}</dd></div><div><dt>{props.tr('API key')}</dt><dd>{row.api_key_name ?? '—'}</dd></div></dl>
          <Show when={row.error}><div class="error-box mb-3">{row.error}</div></Show><h3 class="field-label mb-2">{props.tr('Request')}</h3><pre class="json-block">{JSON.stringify(requestDocument(row), null, 2)}</pre>
        </Show>
        <Show when={tab() === 'response'}>
          <Show when={(row.status ?? 0) >= 400}><div class="error-box mb-3"><strong>{statusText(row)}</strong><br />{row.error ?? props.tr('Response')}</div></Show>
          <div class="mb-3 flex flex-wrap gap-1.5"><span class={CHIP}>{formatCount(row.input_tokens ?? 0, props.locale)} in</span><span class={CHIP}>{formatCount(row.output_tokens ?? 0, props.locale)} out</span><span class={CHIP}>{formatCostMicroUsd(row.cost_micro_usd, props.locale)}</span></div><pre class="json-block">{JSON.stringify(responseDocument(row), null, 2)}</pre>
        </Show>
        <Show when={tab() === 'details'}>
          <For each={detailGroups(row, props.providerName ?? row.provider_id ?? '—')}>{(group) => <><div class="mt-3.5 mb-1.5 text-micro font-semibold tracking-[0.04em] text-ink-2 uppercase first:mt-0">{props.tr(group.titleKey)}</div><div class="w-full min-w-0 max-w-full overflow-x-auto"><table><thead><tr><th scope="col">{props.tr('Field')}</th><th scope="col">{props.tr('Value')}</th></tr></thead><tbody><For each={group.rows}>{([name, value]) => <tr><td class="text-[12px]">{props.tr(name)}</td><td class="text-[12px] [overflow-wrap:anywhere] [font-family:var(--mono)]">{value}</td></tr>}</For></tbody></table></div></>}</For>
        </Show>
        <Show when={tab() === 'timing'}>
          <div class="mb-2 flex min-w-0 items-center justify-between gap-2"><strong>{props.tr('Timing')}</strong><strong class="text-[13px] [font-family:var(--mono)]">{durationLabel(row)}</strong></div><div class="timing-stack" role="img" aria-label={props.tr('Timing')}><For each={timingSegments(row)}>{(segment) => <span class={`tone-${segment.tone}`} style={{ width: `${segment.percent}%` }} title={props.tr(segment.labelKey)} />}</For></div>
          <For each={timingSegments(row)}>{(segment) => <div class="flex items-center justify-between gap-2 border-b border-rule py-1.5 text-[12px] last:border-b-0"><span class="inline-flex items-center gap-[7px] text-ink-2"><span class={`size-[9px] rounded-[2px] bg-accent tone-${segment.tone}`} />{props.tr(segment.labelKey)}</span><span class="text-[13px] [font-family:var(--mono)]">{segment.ms} ms · {segment.percent}%</span></div>}</For>
          <dl class="kv mt-2"><Show when={row.first_output_ms != null}><div><dt>{props.tr('Time to first output')}</dt><dd>{formatCount(row.first_output_ms ?? 0, props.locale)} ms</dd></div></Show><Show when={outputTokensPerSecond(row) != null}><div><dt>{props.tr('Output speed')}</dt><dd>{props.tr('{count} tokens/s', { count: outputTokensPerSecond(row) ?? 0 })}</dd></div></Show></dl>
          <Show when={attemptSteps(row).length > 1}>
            <h3 class="field-label mt-4 mb-2">{props.tr('Attempts')}</h3>
            <ol class="m-0 grid list-none gap-2 p-0"><For each={attemptSteps(row)}>{(step) => <li class="rounded-[8px] border border-rule px-3 py-2 text-[12px]"><div class="flex items-center justify-between gap-2"><span class="font-medium text-ink">{props.tr('Attempt {number}', { number: step.number })} · {props.providerNames?.get(step.provider_id ?? '') ?? step.provider_id ?? '—'}</span><span class={`[font-family:var(--mono)] ${step.status >= 200 && step.status < 300 ? 'text-ok' : 'text-fail'}`}>{step.status} · {formatCount(step.ms, props.locale)} ms</span></div><div class="text-muted">{step.model}</div><Show when={step.error}><div class="mt-1 break-words text-fail">{step.error}</div></Show></li>}</For></ol>
          </Show><Show when={row.first_output_ms == null && !isLiveRequest(row)}><p class="mt-3 text-[12px] leading-[1.5] text-muted">{props.tr('First output was not measured for this request.')}</p></Show>
        </Show>
      </div>
      <div class="modal-actions"><button class={buttonClass('ghost')} type="button" onClick={() => void copy(curlCommand(row))}>{props.tr('Copy example cURL')}</button><span class="mr-auto grow" /><button class={buttonClass()} type="button" onClick={close}>{props.tr('Close')}</button><button class={buttonClass('solid')} type="button" onClick={() => void copy(requestId())}>{props.tr('Copy ID')}</button></div>
    </dialog>;
  }}</Show>;
}
