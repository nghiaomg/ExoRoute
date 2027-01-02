import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { modalLayer } from '../../lib/ui/modal-layer';
import type { Translate } from '../../lib/format';
import ApiKeyScopeFields from './ApiKeyScopeFields';
import '../../styles/dialog.css';

interface ApiKeyFormDialogProps {
  tr: Translate;
  open: () => boolean;
  editing: boolean;
  name: () => string;
  setName: (value: string) => void;
  enabled: () => boolean;
  setEnabled: (value: boolean) => void;
  budget: () => string;
  setBudget: (value: string) => void;
  capture?: () => string;
  setCapture?: (value: string) => void;
  priority: () => boolean;
  setPriority: (value: boolean) => void;
  rpm: () => string;
  setRpm: (value: string) => void;
  expiresAt: () => string;
  setExpiresAt: (value: string) => void;
  providers: () => Array<{ id: string; name: string }>;
  selectedProviderIds: () => string[];
  setSelectedProviderIds: (value: string[]) => void;
  modelRules: () => string;
  setModelRules: (value: string) => void;
  busy: () => boolean;
  error: () => string;
  onSubmit: (event: SubmitEvent) => void;
  onClose: () => void;
}

const inputClass = 'h-[var(--control-height)] w-full min-w-0 rounded-control border border-rule bg-surface px-3 text-xs text-ink placeholder:text-muted focus:border-ink-2 focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-55';
const buttonBase = 'inline-flex min-h-[var(--control-height)] items-center justify-center rounded-lg border px-3 text-xs font-medium disabled:cursor-not-allowed';
const buttonClass = `${buttonBase} border-rule bg-surface text-ink hover:bg-surface-sunken disabled:opacity-55`;
const primaryButtonClass = `${buttonBase} border-transparent bg-action text-action-contrast! hover:opacity-90 `;
const fieldLabel = 'grid min-w-0 gap-1.5 text-xs text-muted';

export default function ApiKeyFormDialog(props: ApiKeyFormDialogProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
  createEffect(() => {
    const open = props.open();
    const element = dialog();
    if (!element) return;
    if (!open) {
      layer?.update({ open: false, syncModal: false, handleDismiss: false, appendToBody: false });
      layer?.destroy();
      layer = undefined;
      return;
    }
    layer?.destroy();
    const activeLayer = modalLayer(element, { open: true, syncModal: false, handleDismiss: false, appendToBody: false });
    layer = activeLayer;
    onCleanup(() => {
      activeLayer.update({ open: false, syncModal: false, handleDismiss: false, appendToBody: false });
      activeLayer.destroy();
      if (layer === activeLayer) layer = undefined;
    });
  });
  onCleanup(() => layer?.destroy());

  return <Show when={props.open()}>
    <dialog ref={setDialog} open class="modal modal--drawer modal--drawer-overlay max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-[100dvh]! max-[720px]:max-h-[100dvh]! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!" aria-labelledby="api-key-form-title" onCancel={(event) => { event.preventDefault(); props.onClose(); }} onClose={props.onClose}>
      <div class="modal-card drawer-card">
        <div class="modal-heading drawer-header flex items-start justify-between gap-4 sticky top-0 z-2 m-0 flex-none border-b border-rule bg-surface px-5 py-4">
          <div><h2 class="m-0 text-[17px] font-semibold text-ink" id="api-key-form-title">{props.tr(props.editing ? 'Edit API key' : 'New API key')}</h2><p class="mt-1 text-xs text-muted">{props.tr('Copy it now — it will not be shown again.')}</p></div>
          <button class="grid size-8 shrink-0 place-items-center rounded-lg border-0 bg-transparent text-muted hover:bg-surface-sunken" type="button" aria-label={props.tr('Close')} onClick={props.onClose}>×</button>
        </div>
        <form class="drawer-body p-0! grid min-w-0 content-start" onSubmit={props.onSubmit}>
          <div class="grid min-w-0 gap-4 p-4 sm:p-5">
            <div class="grid min-w-0 grid-cols-1 gap-3 min-[640px]:grid-cols-2">
              <label class={fieldLabel}><span>{props.tr('Key name')}</span><input class={inputClass} type="text" maxlength="60" required placeholder={props.tr('e.g. staging-app')} value={props.name()} onInput={(event) => props.setName(event.currentTarget.value)} /></label>
              <label class={fieldLabel}><span>{props.tr('RPM')}</span><input class={inputClass} type="number" min="1" max="10000" step="1" value={props.rpm()} onInput={(event) => props.setRpm(event.currentTarget.value)} /></label>
              <div class={fieldLabel}><span>{props.tr('Status')}</span><label class="inline-flex min-h-[var(--control-height)] items-center gap-2 text-body text-ink">
                <input class="size-4 accent-accent" type="checkbox" checked={props.enabled()} onChange={(event) => props.setEnabled(event.currentTarget.checked)} />{props.tr('Activate key now')}</label></div>
              <div class={fieldLabel}><span>{props.tr('Quota priority')}</span><label class="inline-flex min-h-[var(--control-height)] items-center gap-2 text-body text-ink">
                <input class="size-4 accent-accent" type="checkbox" checked={props.priority()} onChange={(event) => props.setPriority(event.currentTarget.checked)} />{props.tr('May use reserved quota')}</label></div>
              <Show when={props.capture}>{(capture) => (
                <label class={fieldLabel}><span>{props.tr('Capture content')}</span>
                  <select class={inputClass} value={capture()()} onChange={(event) => props.setCapture?.(event.currentTarget.value)}>
                    <option value="">{props.tr('Keep as is')}</option>
                    <option value="0">{props.tr('Stop capturing')}</option>
                    <option value="1">{props.tr('For 1 hour')}</option>
                    <option value="24">{props.tr('For 24 hours')}</option>
                    <option value="168">{props.tr('For 7 days')}</option>
                  </select>
                  <small>{props.tr('Stores this key’s prompts and replies, encrypted, for 7 days. Tell the people using the key.')}</small>
                </label>
              )}</Show>
            </div>
            <ApiKeyScopeFields
              tr={props.tr}
              providers={props.providers()}
              selectedProviderIds={props.selectedProviderIds()}
              onSelectedProviderIdsChange={props.setSelectedProviderIds}
              modelRules={props.modelRules()}
              onModelRulesChange={props.setModelRules}
              budgetUsd={props.budget()}
              onBudgetUsdChange={props.setBudget}
              expiresAt={props.expiresAt()}
              onExpiresAtChange={props.setExpiresAt}
              modelRulesId={props.editing ? 'edit-api-keys' : 'new-api-keys'}
              disabled={props.busy()}
            />
            <Show when={props.error()}><p class="notice-fail m-0" role="alert">{props.error()}</p></Show>
          </div>
          <div class="modal-actions px-5 pb-4">
            <button class={buttonClass} type="button" onClick={props.onClose}>{props.tr('Cancel')}</button>
            <button class={primaryButtonClass} type="submit" disabled={props.busy() || !props.name().trim()}>{props.tr(props.editing ? 'Save changes' : 'Create key')}</button>
          </div>
        </form>
      </div>
    </dialog>
  </Show>;
}
