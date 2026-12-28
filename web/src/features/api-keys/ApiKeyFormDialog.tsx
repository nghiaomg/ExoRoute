import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { modalLayer } from '../../lib/modal-layer';
import type { Translate } from '../../lib/format';
import ApiKeyScopeFields from './ApiKeyScopeFields';

export interface ApiKeyFormDialogProps {
  tr: Translate;
  open: () => boolean;
  editing: boolean;
  name: () => string;
  setName: (value: string) => void;
  enabled: () => boolean;
  setEnabled: (value: boolean) => void;
  budget: () => string;
  setBudget: (value: string) => void;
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

const inputClass = 'box-border! h-[var(--control-height)] w-full min-w-0 rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink placeholder:text-muted focus:border-accent-text focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-55';
const buttonClass = 'inline-flex min-h-[var(--control-height)] items-center justify-center rounded-lg border border-[var(--rule)] bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-55';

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
    <dialog ref={setDialog} open class="modal modal--wide max-h-[calc(100dvh-32px)] max-w-[880px]" aria-labelledby="api-key-form-title" onCancel={(event) => { event.preventDefault(); props.onClose(); }} onClose={props.onClose}>
      <form class="grid min-w-0" onSubmit={props.onSubmit}>
        <div class="modal-head flex items-start justify-between gap-4 border-b border-[var(--rule)] px-5 py-4">
          <div><h2 class="m-0 text-[17px] font-semibold text-ink" id="api-key-form-title">{props.tr(props.editing ? 'Edit API key' : 'New API key')}</h2><p class="mt-1 text-xs text-muted">{props.tr('Copy it now — it will not be shown again.')}</p></div>
          <button class="grid size-8 shrink-0 place-items-center rounded-lg border-0 bg-transparent text-muted hover:bg-surface-sunken" type="button" aria-label={props.tr('Close')} onClick={props.onClose}>×</button>
        </div>
        <div class="grid min-w-0 gap-4 overflow-y-auto px-5 py-4">
          <div class="grid min-w-0 grid-cols-1 gap-3 min-[640px]:grid-cols-2">
            <label class="grid min-w-0 gap-1.5 text-xs text-muted"><span>{props.tr('Key name')}</span><input class={inputClass} type="text" maxlength="60" required placeholder={props.tr('e.g. staging-app')} value={props.name()} onInput={(event) => props.setName(event.currentTarget.value)} /></label>
            <label class="grid min-w-0 gap-1.5 text-xs text-muted"><span>{props.tr('RPM')}</span><input class={inputClass} type="number" min="1" max="10000" step="1" value={props.rpm()} onInput={(event) => props.setRpm(event.currentTarget.value)} /></label>
            <div class="grid min-w-0 gap-1.5 text-xs text-muted"><span>{props.tr('Status')}</span><label class="inline-flex min-h-[var(--control-height)] items-center gap-2 text-[13px] text-ink"><input class="size-4 accent-accent" type="checkbox" checked={props.enabled()} onChange={(event) => props.setEnabled(event.currentTarget.checked)} />{props.tr('Activate key now')}</label></div>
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
          <Show when={props.error()}><p class="m-0 rounded-lg border border-fail/30 bg-fail/10 p-3 text-xs text-fail" role="alert">{props.error()}</p></Show>
        </div>
        <div class="mt-3 flex justify-end gap-2 border-t border-[var(--rule)] px-5 py-3">
          <button class={buttonClass} type="button" onClick={props.onClose}>{props.tr('Cancel')}</button>
          <button class={`${buttonClass} border-transparent bg-ink! text-surface! hover:opacity-90 disabled:bg-[var(--ink-3)]! disabled:opacity-100`} type="submit" disabled={props.busy() || !props.name().trim()}>{props.tr(props.editing ? 'Save changes' : 'Create key')}</button>
        </div>
      </form>
    </dialog>
  </Show>;
}
