<script lang="ts">
  import { formatCount, formatCostMicroUsd, formatDate } from '../../lib/format';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { RequestLog, RequestLiveRow } from '../../lib/types';
  import { isLiveRequest } from '../../lib/types';
  import { copyText } from '../../lib/clipboard';
  import { noteDialogClosed, noteDialogOpened, showDashboardToast } from '../../lib/dashboard-ui';
  import { modalLayer } from '../../lib/modal-layer';
  import {
    curlCommand,
    headerGroups,
    REQUEST_DRAWER_TABS,
    requestDocument,
    responseDocument,
    timingSegments,
    type RequestDrawerTab,
  } from '../../lib/request-detail';
  import './request-detail-drawer.css';

  interface Props {
    row: RequestLog | RequestLiveRow | null;
    providerName?: string;
    tr: Translate;
    locale: Locale;
    onClose: () => void;
  }
  let { row, providerName, tr, locale, onClose }: Props = $props();
  let tab = $state<RequestDrawerTab>('request');
  let dialogEl = $state<HTMLDialogElement | null>(null);
  const hasSelection = $derived(row !== null);

  $effect(() => {
    if (row) tab = 'request';
  });

  $effect(() => {
    if (!hasSelection) return;
    noteDialogOpened();
    return noteDialogClosed;
  });

  function closeDrawer(): void {
    if (typeof dialogEl?.close === 'function') dialogEl.close();
    else onClose();
  }

  function handleCancel(event: Event): void {
    event.preventDefault();
    closeDrawer();
  }

  function handleBackdropClick(event: MouseEvent): void {
    if (event.target === dialogEl) closeDrawer();
  }

  function statusClass(value: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(value)) return 'badge--warn';
    const status = value.status ?? 0;
    if (status >= 200 && status < 300) return 'badge--ok';
    if (status >= 400 && status < 500) return 'badge--warn';
    return 'badge--fail';
  }

  function statusText(value: RequestLog | RequestLiveRow): string {
    return isLiveRequest(value) ? tr('LIVE') : value.status ? String(value.status) : '—';
  }

  function codeClass(value: RequestLog | RequestLiveRow): string {
    return statusClass(value) === 'badge--ok' ? 'code--ok' : 'code--fail';
  }

  function timeLabel(value: RequestLog | RequestLiveRow): string {
    return isLiveRequest(value) ? tr('now') : formatDate(value.created_at, locale);
  }

  function durationLabel(value: RequestLog | RequestLiveRow): string {
    if (isLiveRequest(value)) {
      const ms = Date.now() - value.started_at_ms;
      return ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms) + ' ms';
    }
    if (value.duration_ms == null) return '—';
    return value.duration_ms >= 1000
      ? (value.duration_ms / 1000).toFixed(1) + ' s'
      : formatCount(value.duration_ms, locale) + ' ms';
  }

  async function copy(value: string): Promise<void> {
    try {
      if (!(await copyText(value))) throw new Error('clipboard unavailable');
      showDashboardToast(tr('Copied to clipboard'));
    } catch {
      showDashboardToast(tr('Copy failed'));
    }
  }
</script>

{#if row}
  {@const selected = row}
  <dialog
    bind:this={dialogEl}
    class="modal modal--drawer request-detail-drawer"
    aria-labelledby="req-dialog-title"
    use:modalLayer={{ open: true, appendToBody: false }}
    onclick={handleBackdropClick}
    oncancel={handleCancel}
    onclose={onClose}
  >
    <div class="modal-head">
      <div style="min-width:0"><h2 id="req-dialog-title">{tr('Request detail')}</h2><p>{selected.request_id ?? selected.id ?? tr('Request')} · {selected.model}</p></div>
      <button type="button" class="modal-close" aria-label={tr('Close dialog')} onclick={closeDrawer}>×</button>
    </div>
    <div class="modal-body">
      <div class="drawer-tabs" role="tablist" aria-label={tr('Request detail')}>
        {#each REQUEST_DRAWER_TABS as item (item.id)}
          <button type="button" role="tab" aria-selected={tab === item.id} onclick={() => (tab = item.id)}>{tr(item.labelKey)}</button>
        {/each}
      </div>

      {#if tab === 'request'}
        <h3 class="field-label mb-8">{tr('Request info')}</h3>
        <dl class="kv mb-12">
          <div><dt>{tr('Status')}</dt><dd><span class="code {codeClass(selected)}">{statusText(selected)}</span></dd></div>
          <div><dt>{tr('Time')}</dt><dd>{timeLabel(selected)} · {durationLabel(selected)}</dd></div>
          <div><dt>{tr('Model')}</dt><dd class="mono">{selected.model}</dd></div>
          <div><dt>{tr('Provider')}</dt><dd>{providerName ?? selected.provider_id ?? '—'}</dd></div>
          <div><dt>{tr('API key')}</dt><dd>{selected.api_key_name ?? '—'}</dd></div>
        </dl>
        {#if selected.error}<div class="error-box mb-12">{selected.error}</div>{/if}
        <h3 class="field-label mb-8">{tr('Request')}</h3>
        <pre class="json-block">{JSON.stringify(requestDocument(selected), null, 2)}</pre>
      {:else if tab === 'response'}
        {#if (selected.status ?? 0) >= 400}<div class="error-box mb-12"><strong>{statusText(selected)}</strong><br />{selected.error ?? tr('Response')}</div>{/if}
        <div class="pill-row mb-12"><span class="chip">{formatCount(selected.input_tokens ?? 0, locale)} in</span><span class="chip">{formatCount(selected.output_tokens ?? 0, locale)} out</span><span class="chip">{formatCostMicroUsd(selected.cost_micro_usd, locale)}</span></div>
        <pre class="json-block">{JSON.stringify(responseDocument(selected), null, 2)}</pre>
      {:else if tab === 'headers'}
        {#each headerGroups(selected, providerName ?? selected.provider_id ?? '—') as group, groupIndex (groupIndex)}
          <div class="header-group-title">{tr(group.titleKey)}</div>
          <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Headers')}</th><th scope="col">{tr('Request')}</th></tr></thead><tbody>
            {#each group.rows as [name, value] (name)}<tr><td class="mono small">{name}</td><td class="mono small wrap">{value}</td></tr>{/each}
          </tbody></table></div>
        {/each}
      {:else}
        <div class="row row--between mb-8"><strong>{tr('Timing')}</strong><strong class="mono">{durationLabel(selected)}</strong></div>
        <div class="timing-stack" role="img" aria-label={tr('Timing')}>
          {#each timingSegments(selected) as segment (segment.labelKey)}<span class="tone-{segment.tone}" style="width:{segment.percent}%" title={tr(segment.labelKey)}></span>{/each}
        </div>
        {#each timingSegments(selected) as segment (segment.labelKey)}
          <div class="timing-row"><span class="lbl"><span class="timing-swatch tone-{segment.tone}"></span>{tr(segment.labelKey)}</span><span class="mono">{segment.ms} ms · {segment.percent}%</span></div>
        {/each}
        <div class="divider"></div>
        <dl class="kv"><div><dt>{tr('Retry')}</dt><dd>{isLiveRequest(selected) ? '—' : (selected.status ?? 0) >= 400 ? tr('Failed') : 0}</dd></div></dl>
        <p class="form-note mt-12">{tr('Timing is estimated from total latency.')}</p>
      {/if}
    </div>
    <div class="modal-actions">
      <button class="btn btn--ghost" type="button" onclick={() => void copy(curlCommand(selected))}>{tr('Copy cURL')}</button>
      <span class="spacer"></span>
      <button class="btn" type="button" onclick={closeDrawer}>{tr('Close')}</button>
      <button class="btn btn--solid" type="button" onclick={() => void copy(selected.request_id ?? selected.id ?? '')}>{tr('Copy ID')}</button>
    </div>
  </dialog>
{/if}
