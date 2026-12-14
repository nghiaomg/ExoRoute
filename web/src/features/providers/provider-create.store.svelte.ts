import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { Protocol, ProviderCreateResult, ProviderPreset } from '../../lib/types';

const DEFAULT_PROTOCOLS: Protocol[] = ['chat_completions', 'responses', 'messages'];

export function createProviderCreateStore(getTr: () => Translate, getPresets: () => ProviderPreset[], getOpen: () => boolean, onSaved: (id: string, adapterId: string) => void, onClose: () => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const presets = (): ProviderPreset[] => getPresets();
    let name = $state(''); let baseUrl = $state(''); let logoUrl = $state(''); let modelPrefix = $state('');
    let keyDrafts = $state<string[]>(['']); let headerDrafts = $state<Array<{ name: string; value: string }>>([]);
    let authType = $state('bearer'); let authHeader = $state('x-api-key'); let protocol = $state<Protocol>('chat_completions');
    let result = $state<ProviderCreateResult | null>(null); let errorMessage = $state(''); let saving = $state(false);
    let fieldErrors = $state<{ name?: string; baseUrl?: string }>({});
    let wasOpen = false;
    const REQUIRED_MARK = ' *';

    /** Inline validation for required fields; runs before any API call. */
    function validateFields(): boolean {
      const errors: { name?: string; baseUrl?: string } = {};
      if (!name.trim()) errors.name = translate('provider name is required');
      if (!baseUrl.trim()) errors.baseUrl = translate('Base URL is required.');
      else {
        try {
          const parsed = new URL(baseUrl.trim());
          if (!/^https?:$/.test(parsed.protocol)) errors.baseUrl = translate('Base URL must be a valid URL.');
        } catch {
          errors.baseUrl = translate('Base URL must be a valid URL.');
        }
      }
      fieldErrors = errors;
      return Object.keys(errors).length === 0;
    }
    const customPreset = $derived(presets().find((p) => p.id === 'custom' || p.adapter_id === 'generic') ?? null);
    const protocols = $derived.by(() => {
      const values = (customPreset?.default_supported_protocols?.length ? customPreset.default_supported_protocols : DEFAULT_PROTOCOLS)
        .map((value) => String(value))
        .filter((value): value is Protocol => value === 'chat_completions' || value === 'responses' || value === 'messages');
      return values.length ? values : DEFAULT_PROTOCOLS;
    });
    const authTypes = $derived((customPreset?.supported_auth_types ?? ['bearer', 'header']).filter((value) => value !== 'none'));

    function reset(): void {
      result = null; errorMessage = ''; fieldErrors = {}; name = ''; baseUrl = ''; logoUrl = ''; modelPrefix = '';
      keyDrafts = ['']; headerDrafts = []; authType = customPreset?.supported_auth_types?.includes('bearer') ? 'bearer' : (customPreset?.default_auth_type ?? 'bearer');
      authHeader = 'x-api-key'; protocol = protocols[0] ?? 'chat_completions';
    }
    async function submit(event: SubmitEvent): Promise<void> {
      event.preventDefault(); if (!validateFields()) return;
      if (!protocols.length || saving) { errorMessage = translate('Custom provider settings are unavailable. Reload the page and try again.'); return; }
      errorMessage = ''; saving = true;
      try {
        const keys = keyDrafts.map((key) => key.trim()).filter(Boolean);
        const supported = protocols.includes(protocol) ? protocols : [protocol, ...protocols];
        result = await providerApi.createProvider({
          adapter_id: customPreset?.adapter_id ?? 'generic',
          name: name.trim(),
          base_url: baseUrl.trim(),
          logo_url: logoUrl.trim() || null,
          model_prefix: modelPrefix.trim() || undefined,
          enabled: true,
          auth_type: keys.length ? authType : 'none',
          auth_header: keys.length && authType === 'header' ? authHeader.trim() : undefined,
          custom_headers: headerDrafts.map((h) => ({ name: h.name.trim(), value: h.value })).filter((h) => h.name),
          api_keys: keys,
          preferred_protocol: protocol,
          supported_protocols: supported,
        });
        onSaved(result.id, customPreset?.adapter_id ?? 'generic');
      } catch (error) { result = null; errorMessage = localizedError(error, 'Could not save this provider.', tr); }
      finally { saving = false; }
    }
  const open = (): boolean => getOpen();
  function syncOpen(): void { if (open() && !wasOpen) { wasOpen = true; reset(); } else if (!open()) wasOpen = false; }
  function mount() { syncOpen(); return () => dispose(); }
  function dispose() {}
  return { mount, dispose, syncOpen, validateFields, reset, submit, get name() { return name; }, set name(value: typeof name) { name = value; }, get baseUrl() { return baseUrl; }, set baseUrl(value: typeof baseUrl) { baseUrl = value; }, get logoUrl() { return logoUrl; }, set logoUrl(value: typeof logoUrl) { logoUrl = value; }, get modelPrefix() { return modelPrefix; }, set modelPrefix(value: typeof modelPrefix) { modelPrefix = value; }, get keyDrafts() { return keyDrafts; }, set keyDrafts(value: typeof keyDrafts) { keyDrafts = value; }, get headerDrafts() { return headerDrafts; }, set headerDrafts(value: typeof headerDrafts) { headerDrafts = value; }, get authType() { return authType; }, set authType(value: typeof authType) { authType = value; }, get authHeader() { return authHeader; }, set authHeader(value: typeof authHeader) { authHeader = value; }, get protocol() { return protocol; }, set protocol(value: typeof protocol) { protocol = value; }, get result() { return result; }, set result(value: typeof result) { result = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get saving() { return saving; }, set saving(value: typeof saving) { saving = value; }, get fieldErrors() { return fieldErrors; }, set fieldErrors(value: typeof fieldErrors) { fieldErrors = value; }, get customPreset() { return customPreset; }, get protocols() { return protocols; }, get authTypes() { return authTypes; }, REQUIRED_MARK, DEFAULT_PROTOCOLS };
}

export type ProviderCreateStore = ReturnType<typeof createProviderCreateStore>;
