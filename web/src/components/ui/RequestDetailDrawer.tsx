import { createEffect, createSignal, For, Show, onCleanup } from 'solid-js';
import { copyText } from '../../lib/clipboard';
import { noteDialogClosed, noteDialogOpened, showDashboardToast } from '../../lib/dashboard-ui';
import { formatCostMicroUsd, formatCount, formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { modalLayer } from '../../lib/modal-layer';
import { curlCommand, headerGroups, REQUEST_DRAWER_TABS, requestDocument, responseDocument, timingSegments, type RequestDrawerTab } from '../../lib/request-detail';
import { isLiveRequest, type RequestLiveRow, type RequestLog } from '../../lib/types';
import '../../styles/dialog.css';
import './request-detail-drawer.css';

interface RequestDetailDrawerSolidProps {
  row: RequestLog | RequestLiveRow | null;
  providerName?: string;
  tr: Translate;
  locale: Locale;
  onClose: () => void;
}

export default function RequestDetailDrawerSolid(props: RequestDetailDrawerSolidProps) {
  const [tab, setTab] = createSignal<RequestDrawerTab>('request');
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
  const codeClass = (row: RequestLog | RequestLiveRow) => !isLiveRequest(row) && (row.status ?? 0) >= 200 && (row.status ?? 0) < 300 ? 'code--ok' : 'code--fail';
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
      <div class="modal-head"><div class="min-w-0"><h2 id="req-dialog-title">{props.tr('Request detail')}</h2><p>{requestId()} · {row.model}</p></div><button type="button" class="shared-button button-control button-custom button-size-default modal-close" aria-label={props.tr('Close dialog')} onClick={close}>×</button></div>
      <div class="modal-body">
        <div class="drawer-tabs" role="tablist" aria-label={props.tr('Request detail')}><For each={REQUEST_DRAWER_TABS}>{(item) => <button type="button" role="tab" aria-selected={tab() === item.id} onClick={() => setTab(item.id)}>{props.tr(item.labelKey)}</button>}</For></div>
        <Show when={tab() === 'request'}>
          <h3 class="field-label mb-2">{props.tr('Request info')}</h3>
          <dl class="kv mb-3"><div><dt>{props.tr('Status')}</dt><dd><span class={`code ${codeClass(row)}`}>{statusText(row)}</span></dd></div><div><dt>{props.tr('Time')}</dt><dd>{timeLabel(row)} · {durationLabel(row)}</dd></div><div><dt>{props.tr('Model')}</dt><dd class="mono">{row.model}</dd></div><div><dt>{props.tr('Provider')}</dt><dd>{props.providerName ?? row.provider_id ?? '—'}</dd></div><div><dt>{props.tr('API key')}</dt><dd>{row.api_key_name ?? '—'}</dd></div></dl>
          <Show when={row.error}><div class="error-box mb-3">{row.error}</div></Show><h3 class="field-label mb-2">{props.tr('Request')}</h3><pre class="json-block">{JSON.stringify(requestDocument(row), null, 2)}</pre>
        </Show>
        <Show when={tab() === 'response'}>
          <Show when={(row.status ?? 0) >= 400}><div class="error-box mb-3"><strong>{statusText(row)}</strong><br />{row.error ?? props.tr('Response')}</div></Show>
          <div class="pill-row mb-3"><span class="chip">{formatCount(row.input_tokens ?? 0, props.locale)} in</span><span class="chip">{formatCount(row.output_tokens ?? 0, props.locale)} out</span><span class="chip">{formatCostMicroUsd(row.cost_micro_usd, props.locale)}</span></div><pre class="json-block">{JSON.stringify(responseDocument(row), null, 2)}</pre>
        </Show>
        <Show when={tab() === 'headers'}>
          <For each={headerGroups(row, props.providerName ?? row.provider_id ?? '—')}>{(group) => <><div class="header-group-title">{props.tr(group.titleKey)}</div><div class="table-wrap"><table><thead><tr><th scope="col">{props.tr('Headers')}</th><th scope="col">{props.tr('Request')}</th></tr></thead><tbody><For each={group.rows}>{([name, value]) => <tr><td class="mono small">{name}</td><td class="mono small wrap">{value}</td></tr>}</For></tbody></table></div></>}</For>
        </Show>
        <Show when={tab() === 'timing'}>
          <div class="row row--between mb-2"><strong>{props.tr('Timing')}</strong><strong class="mono">{durationLabel(row)}</strong></div><div class="timing-stack" role="img" aria-label={props.tr('Timing')}><For each={timingSegments(row)}>{(segment) => <span class={`tone-${segment.tone}`} style={{ width: `${segment.percent}%` }} title={props.tr(segment.labelKey)} />}</For></div>
          <For each={timingSegments(row)}>{(segment) => <div class="timing-row"><span class="lbl"><span class={`timing-swatch tone-${segment.tone}`} />{props.tr(segment.labelKey)}</span><span class="mono">{segment.ms} ms · {segment.percent}%</span></div>}</For>
          <div class="divider" /><dl class="kv"><div><dt>{props.tr('Retry')}</dt><dd>{isLiveRequest(row) ? '—' : (row.status ?? 0) >= 400 ? props.tr('Failed') : 0}</dd></div></dl><p class="form-note mt-3">{props.tr('Timing is estimated from total latency.')}</p>
        </Show>
      </div>
      <div class="modal-actions"><button class="btn btn--ghost" type="button" onClick={() => void copy(curlCommand(row))}>{props.tr('Copy cURL')}</button><span class="spacer" /><button class="btn" type="button" onClick={close}>{props.tr('Close')}</button><button class="btn btn--solid" type="button" onClick={() => void copy(requestId())}>{props.tr('Copy ID')}</button></div>
    </dialog>;
  }}</Show>;
}
