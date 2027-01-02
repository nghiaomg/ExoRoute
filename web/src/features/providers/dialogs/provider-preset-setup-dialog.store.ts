import { createEffect, createSignal, onCleanup } from 'solid-js';
import { providerApi } from '../../../lib/api';
import type { Translate } from '../../../lib/format';
import type { ProviderPreset, UpstreamProtocol } from '../../../lib/types';
import { modalLayer } from '../../../lib/ui/modal-layer';

export interface ProviderPresetSetupDialogSolidProps {
  getOpen: () => boolean;
  getPreset: () => ProviderPreset | null;
  tr: Translate;
  onClose: () => void;
  onCreated: (providerId: string) => void;
}

export function createProviderPresetSetupDialogStore(props: ProviderPresetSetupDialogSolidProps) {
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

  return {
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
  };
}
