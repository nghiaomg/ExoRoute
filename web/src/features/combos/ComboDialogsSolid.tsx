import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { FlaskConical, Pencil } from 'lucide-solid';
import { formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { ComboPreview, GatewayCombo, Protocol, RequestLog } from '../../lib/types';
import { modalLayer } from '../../lib/modal-layer';
import type { CombosStore } from './combos.store';
import ComboChainSolid from './ComboChainSolid';
import '../../styles/dialog.css';

interface ComboDetailsDialogSolidProps {
  combo: GatewayCombo;
  store: CombosStore;
  tr: Translate;
  locale: Locale;
  onClose: () => void;
  onEdit: () => void;
  onTest: () => void;
}

export function ComboDetailsDialogSolid(props: ComboDetailsDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const [requests, setRequests] = createSignal<RequestLog[] | null>(null);
  const [error, setError] = createSignal('');
  let layer: ReturnType<typeof modalLayer> | undefined;
  const status = () => props.tr(props.combo.enabled === false ? 'Disabled' : 'Enabled');

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    if (!layer) layer = modalLayer(element, { open: true, handleDismiss: false, appendToBody: false });
  });
  createEffect(() => {
    const combo = props.combo;
    const controller = new AbortController();
    setRequests(null); setError('');
    void props.store.loadRecentRequests(combo, controller.signal).then((page) => {
      if (!controller.signal.aborted) setRequests(page.requests);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : props.tr('Could not load requests.'));
    });
    onCleanup(() => controller.abort());
  });
  onCleanup(() => layer?.destroy());

  function handleClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (event.target === dialog() || target?.closest('[data-close-modal]')) { event.stopPropagation(); props.onClose(); }
  }

  return (
    <dialog ref={setDialog} role="dialog" class="modal modal--drawer modal--drawer-overlay" aria-labelledby="combo-details-title" onClick={handleClick} onCancel={(event) => { event.preventDefault(); props.onClose(); }}>
      <div class="modal-card drawer-card combo-detail-drawer box-border! w-[min(520px,calc(100vw-24px))] min-[721px]:h-[calc(100dvh-24px)]! min-[721px]:m-[12px_12px_12px_auto]! min-[721px]:rounded-[14px]! min-[721px]:border! min-[721px]:border-[var(--rule)]!">
        <div class="modal-heading drawer-header">
          <div><h2 class="modal-title" id="combo-details-title">{props.combo.name}</h2></div>
          <button class="modal-close" type="button" data-close-modal aria-label={props.tr('Close dialog')}>×</button>
        </div>
        <div class="drawer-body">
          <div class="grid gap-3.5">
            <p class="m-0 break-words text-xs text-muted"><button class="border-0 bg-transparent p-0 font-mono text-inherit hover:underline" type="button" aria-label={props.tr('Copy combo ID {name}', { name: props.combo.name })} title={props.tr('Copy combo ID')} onClick={() => void props.store.copyComboId(props.combo)}>{props.combo.id}</button> · {props.store.strategyLabel(props.combo.strategy)} · {status()}</p>
            <div class="flex flex-wrap items-center gap-1.5"><span class={`badge ${props.combo.enabled !== false ? 'badge--ok' : ''}`}>{status()}</span><span class="chip chip--accent">{props.store.strategyLabel(props.combo.strategy)}</span><span class="chip">{props.combo.targets.length} {props.tr('targets')}</span></div>
            <Show when={props.combo.description}><p class="m-0 whitespace-pre-wrap text-xs leading-relaxed text-ink-2">{props.combo.description}</p></Show>
            <section><h3 class="field-label mb-2">{props.tr('Targets')}</h3><ComboChainSolid combo={props.combo} store={props.store} tr={props.tr} /></section>
            <div class="grid gap-2 rounded-[10px] border border-[var(--rule)] bg-surface-2 p-3 text-xs">
              <div class="flex items-center justify-between gap-3"><span class="text-ink-2">{props.tr('Created at')}</span><span>{props.combo.created_at ? formatDate(props.combo.created_at, props.locale) : '—'}</span></div>
              <div class="flex items-center justify-between gap-3"><span class="text-ink-2">{props.tr('Updated at')}</span><span>{props.combo.updated_at ? formatDate(props.combo.updated_at, props.locale) : '—'}</span></div>
            </div>
            <section>
              <h3 class="field-label mb-2">{props.tr('Recent requests')}</h3>
              <Show when={error()}><p class="form-error" role="alert">{error()}</p></Show>
              <Show when={!error()}>
                <Show when={requests()} fallback={<p class="m-0 text-xs text-muted" role="status">{props.tr('Loading')}</p>}>
                  {(rows) => <Show when={rows().length} fallback={<p class="m-0 text-xs text-muted">{props.tr('No requests yet')}</p>}>
                    <div class="table-wrap"><table>
                      <thead><tr><th scope="col">{props.tr('Time')}</th><th scope="col">{props.tr('Status')}</th><th scope="col">{props.tr('Model')}</th><th scope="col">{props.tr('Latency')}</th></tr></thead>
                      <tbody><For each={rows()}>{(row) => <tr>
                        <td class="text-xs text-muted">{formatDate(row.created_at, props.locale)}</td>
                        <td><span class={`code ${row.status != null && row.status < 300 ? 'code--ok' : ''} ${row.status != null && row.status >= 400 ? 'code--fail' : ''}`}>{row.status ?? '—'}</span></td>
                        <td class="font-mono">{row.model}</td>
                        <td>{row.duration_ms == null ? '—' : props.tr('{ms} ms', { ms: row.duration_ms })}</td>
                      </tr>}</For></tbody>
                    </table></div>
                  </Show>}
                </Show>
              </Show>
            </section>
          </div>
          <div class="modal-actions">
            <button class="btn btn--ghost btn--icon" type="button" aria-label={props.tr('Test')} title={props.tr('Test')} onClick={props.onTest}><FlaskConical size={16} aria-hidden="true" /></button>
            <span class="flex-1" />
            <button class="btn" type="button" onClick={props.onClose}>{props.tr('Close')}</button>
            <button class="btn btn--solid btn--icon" type="button" aria-label={props.tr('Edit combo')} title={props.tr('Edit combo')} onClick={props.onEdit}><Pencil size={16} aria-hidden="true" /></button>
          </div>
        </div>
      </div>
    </dialog>
  );
}

interface ComboPreviewDialogSolidProps {
  combo: GatewayCombo;
  store: CombosStore;
  tr: Translate;
  onClose: () => void;
}

const previewStateLabel: Record<ComboPreview['state'], string> = {
  ready: 'Routing candidates',
  disabled: 'This combo is disabled.',
  unsupported_protocol: 'This combo does not accept the selected protocol.',
  invalid_targets: 'This combo has invalid nested targets.',
  no_targets: 'No enabled targets for this protocol.',
};

export function ComboPreviewDialogSolid(props: ComboPreviewDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const [protocol, setProtocol] = createSignal<Protocol>('chat_completions');
  const [preview, setPreview] = createSignal<ComboPreview | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  let layer: ReturnType<typeof modalLayer> | undefined;
  let active: AbortController | undefined;

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    if (!layer) layer = modalLayer(element, { open: true, handleDismiss: false, appendToBody: false });
  });
  createEffect(() => { load(props.combo.id, protocol()); });
  onCleanup(() => { active?.abort(); layer?.destroy(); });

  function load(id: string, selected: Protocol): void {
    active?.abort();
    const controller = new AbortController();
    active = controller;
    setBusy(true); setError(''); setPreview(null);
    void props.store.loadPreview(id, selected, controller.signal).then((result) => {
      if (!controller.signal.aborted) setPreview(result);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : props.tr('Update failed'));
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
  }
  function handleClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (event.target === dialog() || target?.closest('[data-close-modal]')) { event.stopPropagation(); props.onClose(); }
  }

  return (
    <dialog ref={setDialog} role="dialog" class="modal max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-[100dvh]! max-[720px]:max-h-[100dvh]! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!" aria-labelledby="combo-preview-title" onClick={handleClick} onCancel={(event) => { event.preventDefault(); props.onClose(); }}>
      <div class="modal-card">
        <div class="modal-heading"><div><h2 class="modal-title" id="combo-preview-title">{props.tr('Test combo {name}', { name: props.combo.name })}</h2></div><button class="modal-close" data-close-modal type="button" aria-label={props.tr('Close dialog')}>×</button></div>
        <div class="modal-body grid gap-3.5">
          <p class="m-0 text-xs leading-relaxed text-muted">{props.tr('Preview routing without calling providers. Live target order and availability can vary.')}</p>
          <label class="field"><span>{props.tr('Protocol')}</span><select class="select" value={protocol()} onChange={(event) => setProtocol(event.currentTarget.value as Protocol)}>
            <option value="chat_completions">Chat Completions</option><option value="responses">Responses</option><option value="messages">Anthropic Messages</option>
          </select></label>
          <div aria-live="polite">
            <Show when={busy()}><p>{props.tr('Loading')}</p></Show>
            <Show when={!busy() && error()}><p class="form-error" role="alert">{error()}</p></Show>
            <Show when={!busy() && !error() && preview()}>
              {(result) => <>
                <For each={result().targets}>{(target, index) => <div class="flex items-start gap-2.5 border-b border-[var(--rule)] py-2.5 last:border-0">
                  <span class="grid size-[22px] shrink-0 place-items-center rounded-full bg-[var(--track)] text-[11px] font-bold text-ink-2">{index() + 1}</span>
                  <div class="min-w-0 flex-1 [overflow-wrap:anywhere]"><div class="font-mono text-xs">{target.model}</div><div class="text-xs text-muted">{props.store.providerNameById.get(target.provider_id) ?? target.provider_id}</div></div>
                  {target.weight !== null && <span class="chip">{target.weight}</span>}
                </div>}</For>
                <p class="m-0 rounded-lg border border-[var(--rule)] bg-surface-2 px-3 py-2 text-xs leading-relaxed text-ink-2">{props.tr(previewStateLabel[result().state])}</p>
              </>}
            </Show>
          </div>
        </div>
        <div class="modal-actions"><button class="btn btn--ghost" type="button" disabled={busy()} onClick={() => load(props.combo.id, protocol())}>{props.tr('Run again')}</button><span class="flex-1" /><button class="btn" type="button" onClick={props.onClose}>{props.tr('Close')}</button></div>
      </div>
    </dialog>
  );
}

interface ComboDeleteDialogSolidProps {
  store: CombosStore;
  tr: Translate;
}

export function ComboDeleteDialogSolid(props: ComboDeleteDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
  createEffect(() => {
    const element = dialog();
    if (!element) return;
    if (!layer) layer = modalLayer(element, { open: props.store.deleteDialogOpen, handleDismiss: false, appendToBody: false });
    else layer.update({ open: props.store.deleteDialogOpen, handleDismiss: false, appendToBody: false });
    element.dataset.preventClose = props.store.deleteBusy ? 'true' : 'false';
  });
  onCleanup(() => layer?.destroy());
  function close(): void { if (!props.store.deleteBusy) props.store.deleteDialogOpen = false; }
  return (
    <dialog ref={setDialog} class="modal" aria-labelledby="combo-delete-title" role="alertdialog" onClick={(event) => { if (event.target === dialog()) close(); }} onCancel={(event) => { event.preventDefault(); close(); }} onClose={() => { if (props.store.deleteDialogOpen) props.store.deleteDialogOpen = false; }}>
      <div class="modal-card">
        <div class="modal-heading"><h2 class="modal-title" id="combo-delete-title">{props.tr('Delete combo?')}</h2><button class="modal-close" type="button" aria-label={props.tr('Close dialog')} disabled={props.store.deleteBusy} onClick={close}>×</button></div>
        <div class="modal-body"><p>{props.tr('Requests routed through {name} will fail until a replacement exists.', { name: props.store.deleteTarget?.name ?? props.tr('this combo') })}</p></div>
        <div class="modal-actions"><button class="btn" type="button" disabled={props.store.deleteBusy} onClick={close}>{props.tr('Cancel')}</button><button class="btn btn--danger" type="button" disabled={props.store.deleteBusy} onClick={() => void props.store.confirmDelete()}>{props.store.deleteBusy ? props.tr('Deleting…') : props.tr('Delete combo')}</button></div>
      </div>
    </dialog>
  );
}
