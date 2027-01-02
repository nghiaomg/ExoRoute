import { Show } from 'solid-js';
import { LoaderCircle, Save } from 'lucide-solid';
import { buttonClass } from '../../../components/ui/button-classes';
import { providerDrawerHeading, providerFormError, providerModalKicker, providerModalTitle, providerSolidIconButton, providerTextControl } from './provider-dialog.classes';
import { createProviderPresetSetupDialogStore, type ProviderPresetSetupDialogSolidProps } from './provider-preset-setup-dialog.store';

const fieldLabelClass = 'grid content-start gap-1.5 text-xs font-semibold sm:col-span-2';

export default function ProviderPresetSetupDialogSolid(props: ProviderPresetSetupDialogSolidProps) {
  const {
    setDialog,
    baseUrl,
    setBaseUrl,
    apiKey,
    setApiKey,
    busy,
    error,
    requiresApiKey,
    canSubmit,
    save,
  } = createProviderPresetSetupDialogStore(props);

  return (
    <Show when={props.getPreset()}>
      {(preset) => <dialog ref={setDialog} class="modal modal--drawer modal--drawer-overlay" aria-labelledby="provider-setup-title" onCancel={(event) => { event.preventDefault(); if (!busy()) props.onClose(); }}>
        <div class="modal-card drawer-card">
          <div class={providerDrawerHeading}><div><span class={providerModalKicker}>{props.tr('Connect an upstream AI provider.')}</span><h2 class={providerModalTitle} id="provider-setup-title">{preset().name}</h2></div><button class="modal-close" type="button" aria-label={props.tr('Close dialog')} disabled={busy()} onClick={props.onClose}>×</button></div>
          <div class="drawer-body">
            <form class="modal-form" onSubmit={(event) => void save(event)}>
              <div class="grid min-w-0 gap-3 sm:grid-cols-2">
                <div class="grid content-start gap-1.5 text-xs sm:col-span-2"><span class="font-semibold">{props.tr('Provider name')}</span><p class="m-0 text-sm text-muted">{preset().name}</p></div>
                <label class={fieldLabelClass}>{props.tr('Base URL')}<input class={providerTextControl} type="url" value={baseUrl()} required disabled={busy()} placeholder="https://api.example.com/v1" onInput={(event) => setBaseUrl(event.currentTarget.value)} /></label>
                <Show when={preset().capabilities.api_keys}><label class={fieldLabelClass}>{props.tr(preset().default_auth_type === 'vertex_service_account' ? 'Service account key' : 'API key')}<input class={providerTextControl} type="password" autocomplete="off" value={apiKey()} required={requiresApiKey()} disabled={busy()} onInput={(event) => setApiKey(event.currentTarget.value)} /></label></Show>
                <div class="grid content-start gap-1.5 text-xs sm:col-span-2"><span class="font-semibold">{props.tr('Model prefix (optional)')}</span><p class="m-0 text-sm text-muted"><code>{preset().default_model_prefix ?? preset().id}</code></p></div>
              </div>
              <Show when={error()}><p class={providerFormError} role="alert">{error()}</p></Show>
              <div class="modal-actions"><button class={buttonClass()} type="button" data-close-modal disabled={busy()} onClick={props.onClose}>{props.tr('Cancel')}</button><button class={providerSolidIconButton} type="submit" disabled={!canSubmit()}><Show when={busy()} fallback={<Save size={14} />}><LoaderCircle size={14} class="animate-spin" /></Show>{busy() ? props.tr('Creating…') : props.tr('Save provider')}</button></div>
            </form>
          </div>
        </div>
      </dialog>}
    </Show>
  );
}
