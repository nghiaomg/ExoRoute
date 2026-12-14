import { providerApi } from '../../lib/api';
import type { Translate } from '../../lib/format';
import type { ProviderPreset, ProviderCreateResult, UpstreamProtocol } from '../../lib/types';

export function createProviderPresetSetupStore(getTr: () => Translate, getPreset: () => ProviderPreset | null, getOpen: () => boolean, setOpen: (open: boolean) => void, onCreated: (providerId: string) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const preset = (): ProviderPreset | null => getPreset();
    let baseUrl = $state('');
    let apiKey = $state('');
    let busy = $state(false);
    let error = $state('');

    const requiresApiKey = $derived(
      !!preset() && !!preset()!.capabilities.api_keys && preset()!.default_auth_type !== 'none',
    );
    const canSubmit = $derived(!!preset() && !!baseUrl.trim() && (!requiresApiKey || !!apiKey.trim()) && !busy);



    async function save(): Promise<void> {
      const currentPreset = preset();
      if (!currentPreset || busy || !canSubmit) return;
      busy = true;
      error = '';
      try {
        const result: ProviderCreateResult = await providerApi.createProvider({
          adapter_id: currentPreset.adapter_id,
          name: currentPreset.name,
          base_url: baseUrl.trim(),
          logo_url: currentPreset.default_logo_url ?? null,
          model_prefix: currentPreset.default_model_prefix || undefined,
          enabled: true,
          auth_type: currentPreset.default_auth_type,
          api_keys: apiKey.trim() ? [apiKey.trim()] : [],
          preferred_protocol: currentPreset.default_preferred_protocol,
          supported_protocols: currentPreset.default_supported_protocols as UpstreamProtocol[],
        });
        setOpen(false);
        onCreated(result.id);
      } catch (cause) {
        error = cause instanceof Error ? cause.message : translate('Could not save provider.');
      } finally {
        busy = false;
      }
    }
  function syncOpen(): void { if (getOpen() && preset()) { baseUrl = ''; apiKey = ''; error = ''; busy = false; } }
  function mount() { syncOpen(); return () => dispose(); }
  function dispose() {}
  return { mount, dispose, syncOpen, save, get baseUrl() { return baseUrl; }, set baseUrl(value: typeof baseUrl) { baseUrl = value; }, get apiKey() { return apiKey; }, set apiKey(value: typeof apiKey) { apiKey = value; }, get busy() { return busy; }, set busy(value: typeof busy) { busy = value; }, get error() { return error; }, set error(value: typeof error) { error = value; }, get requiresApiKey() { return requiresApiKey; }, get canSubmit() { return canSubmit; } };
}

export type ProviderPresetSetupStore = ReturnType<typeof createProviderPresetSetupStore>;
