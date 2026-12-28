import { createEffect, createSignal, Show, onCleanup } from 'solid-js';
import { LoaderCircle, Save } from 'lucide-solid';
import { providerApi } from '../../lib/api';
import type { Translate } from '../../lib/format';
import type { ProviderPreset, UpstreamProtocol } from '../../lib/types';
import { modalLayer } from '../../lib/modal-layer';

interface ProviderPresetSetupDialogSolidProps {
  getOpen: () => boolean;
  getPreset: () => ProviderPreset | null;
  tr: Translate;
  onClose: () => void;
  onCreated: (providerId: string) => void;
}

const controlClass = 'box-border! h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink placeholder:text-muted focus:border-accent-text focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';

export default function ProviderPresetSetupDialogSolid(props: ProviderPresetSetupDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const [baseUrl, setBaseUrl] = createSignal('');
  const [apiKey, setApiKey] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [wasOpen, setWasOpen] = createSignal(false);
  let layer: ReturnType<typeof modalLayer> | undefined;
  const requiresApiKey = () => Boolean(props.getPreset()?.capabilities.api_keys && props.getPreset()?.default_auth_type !== 'none');
  const canSubmit = () => Boolean(props.getPreset() && baseUrl().trim() && (!requiresApiKey() || apiKey().trim()) && !busy());

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: props.getOpen(), handleDismiss: false, appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
    element.dataset.preventClose = busy() ? 'true' : 'false';
  });
  createEffect(() => {
    const open = props.getOpen();
    const preset = props.getPreset();
    if (open && preset && !wasOpen()) {
      setWasOpen(true); setBaseUrl(''); setApiKey(''); setError(''); setBusy(false);
    } else if (!open) setWasOpen(false);
  });
  onCleanup(() => layer?.destroy());

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const preset = props.getPreset();
    if (!preset || busy() || !canSubmit()) return;
    setBusy(true); setError('');
    try {
      const result = await providerApi.createProvider({
        adapter_id: preset.adapter_id,
        name: preset.name,
        base_url: baseUrl().trim(),
        logo_url: preset.default_logo_url ?? null,
        model_prefix: preset.default_model_prefix || undefined,
        enabled: true,
        auth_type: preset.default_auth_type,
        api_keys: apiKey().trim() ? [apiKey().trim()] : [],
        preferred_protocol: preset.default_preferred_protocol,
        supported_protocols: preset.default_supported_protocols as UpstreamProtocol[],
      });
      props.onClose();
      props.onCreated(result.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : props.tr('Could not save provider.'));
    } finally { setBusy(false); }
  }

  return (
    <Show when={props.getPreset()}>
      {(preset) => <dialog ref={setDialog} class="modal modal--drawer modal--drawer-overlay" aria-labelledby="provider-setup-title" onCancel={(event) => { event.preventDefault(); if (!busy()) props.onClose(); }}>
        <div class="modal-card drawer-card">
          <div class="modal-heading drawer-header"><div><span class="modal-kicker">{props.tr('Connect an upstream AI provider.')}</span><h2 class="modal-title" id="provider-setup-title">{preset().name}</h2></div><button class="modal-close" type="button" aria-label={props.tr('Close dialog')} disabled={busy()} onClick={props.onClose}>×</button></div>
          <div class="drawer-body">
            <form class="modal-form" onSubmit={(event) => void save(event)}>
              <div class="grid min-w-0 gap-3 sm:grid-cols-2">
                <div class="grid content-start gap-1.5 text-xs sm:col-span-2"><span class="font-semibold">{props.tr('Provider name')}</span><p class="m-0 text-sm text-muted">{preset().name}</p></div>
                <label class="grid content-start gap-1.5 text-xs font-semibold sm:col-span-2">{props.tr('Base URL')}<input class={controlClass} type="url" value={baseUrl()} required disabled={busy()} placeholder="https://api.example.com/v1" onInput={(event) => setBaseUrl(event.currentTarget.value)} /></label>
                <Show when={preset().capabilities.api_keys}><label class="grid content-start gap-1.5 text-xs font-semibold sm:col-span-2">{props.tr(preset().default_auth_type === 'vertex_service_account' ? 'Service account key' : 'API key')}<input class={controlClass} type="password" autocomplete="off" value={apiKey()} required={requiresApiKey()} disabled={busy()} onInput={(event) => setApiKey(event.currentTarget.value)} /></label></Show>
                <div class="grid content-start gap-1.5 text-xs sm:col-span-2"><span class="font-semibold">{props.tr('Model prefix (optional)')}</span><p class="m-0 text-sm text-muted"><code>{preset().default_model_prefix ?? preset().id}</code></p></div>
              </div>
              <Show when={error()}><p class="form-error" role="alert">{error()}</p></Show>
              <div class="modal-actions"><button class="btn" type="button" data-close-modal disabled={busy()} onClick={props.onClose}>{props.tr('Cancel')}</button><button class="btn btn--solid inline-flex items-center gap-1.5" type="submit" disabled={!canSubmit()}><Show when={busy()} fallback={<Save size={14} />}><LoaderCircle size={14} class="animate-spin" /></Show>{busy() ? props.tr('Creating…') : props.tr('Save provider')}</button></div>
            </form>
          </div>
        </div>
      </dialog>}
    </Show>
  );
}
