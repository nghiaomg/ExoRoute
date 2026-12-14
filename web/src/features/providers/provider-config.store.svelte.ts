import { providerApi } from '../../lib/api';
import { proxyApi } from '../../lib/api/proxies';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { Provider, ProviderKeyStrategy as KeyStrategyType, ProviderThinkingMode, ProxyProviderOption } from '../../lib/types';

type HeaderDraft = { name: string; value: string; existing: boolean };

export function createProviderConfigStore(getTr: () => Translate, getProvider: () => Provider | null, getOpen: () => boolean, onProviderUpdated: (provider: Provider) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
    let thinkingModeDraft = $state<ProviderThinkingMode>('preserve');
    let thinkingOverrideDraft = $state('');
    let baseUrlDraft = $state('');
    let keyStrategyDraft = $state<KeyStrategyType>('priority');
    let modelPrefixDraft = $state('');
    let logoDraft = $state('');
    let proxyIdDraft = $state<string | null>(null);
    let proxyOptions = $state<ProxyProviderOption[]>([]);
    let proxyOptionsLoaded = $state(false);
    let proxyOptionsLoading = $state(false);
    let proxyLoadFailed = $state(false);
    let proxyOptionsQuery = $state('');
    let proxyOptionsCursor = $state<string | null>(null);

    let customHeaderDrafts = $state<HeaderDraft[]>([]);

    let saving = $state(false);
    let dialogNotice = $state('');
    let dialogNoticeTone = $state<'success' | 'error'>('success');
    let providerId = '';


    function addCustomHeader(): void {
      customHeaderDrafts = [...customHeaderDrafts, { name: '', value: '', existing: false }];
    }

    let proxyOptionsFlight: Promise<void> | null = null;
    async function loadProxyOptions(query = '', append = false): Promise<void> {
      if (proxyOptionsLoading) return proxyOptionsFlight ?? Promise.resolve();
      proxyOptionsLoading = true;
      proxyLoadFailed = false;
      proxyOptionsFlight = (async () => {
        try {
          const page = await proxyApi.proxyOptions({
            q: query || undefined,
            cursor: append ? (proxyOptionsCursor ?? undefined) : undefined,
            includeId: provider()?.proxy_id ?? undefined,
          });
          proxyOptions = append
            ? [...proxyOptions, ...page.proxies.filter((option) => !proxyOptions.some((current) => current.id === option.id))]
            : page.proxies;
          proxyOptionsCursor = page.next_cursor ?? null;
          proxyOptionsQuery = query;
          proxyOptionsLoaded = true;
        } catch (cause) {
          proxyLoadFailed = true;
          dialogNotice = localizedError(cause, 'Could not load proxy options.', tr);
          dialogNoticeTone = 'error';
        } finally {
          proxyOptionsLoading = false;
          proxyOptionsFlight = null;
        }
      })();
      return proxyOptionsFlight;
    }


    function removeCustomHeader(index: number): void {
      customHeaderDrafts = customHeaderDrafts.filter((_, headerIndex) => headerIndex !== index);
    }

    function updateCustomHeader(index: number, field: 'name' | 'value', value: string): void {
      customHeaderDrafts = customHeaderDrafts.map((header, headerIndex) =>
        headerIndex === index ? { ...header, [field]: value } : header,
      );
    }

    async function saveAll(event: SubmitEvent): Promise<void> {
      event.preventDefault();
      if (!provider() || saving) return;

      const currentProvider = provider() as Provider;
      dialogNotice = '';

      const replacement = thinkingModeDraft === 'override' ? thinkingOverrideDraft.trim() : null;
      const replacementBytes = replacement === null ? 0 : new TextEncoder().encode(replacement).length;
      if (thinkingModeDraft === 'override' && (!replacement || replacementBytes > 4096 || replacement.includes('\0'))) {
        dialogNotice = translate('Replacement must be non-empty and no longer than 4,096 UTF-8 bytes.');
        dialogNoticeTone = 'error';
        return;
      }

      const nextBaseUrl = baseUrlDraft.trim().replace(/\/+$/, '');
      if (!nextBaseUrl) {
        dialogNotice = translate('Base URL is required.');
        dialogNoticeTone = 'error';
        return;
      }
      try {
        new URL(nextBaseUrl);
      } catch {
        dialogNotice = translate('Base URL must be a valid URL.');
        dialogNoticeTone = 'error';
        return;
      }

      const modelPrefix = modelPrefixDraft.trim().toLowerCase() || currentProvider.id.toLowerCase();
      const logoUrl = logoDraft.trim() || null;
      const customHeaders = customHeaderDrafts
        .map((header) => ({
          name: header.name.trim(),
          value: header.existing && !header.value ? null : header.value,
        }))
        .filter((header) => header.name);

      const initialThinkingMode = currentProvider.thinking_mode ?? 'preserve';
      const initialThinkingOverride = currentProvider.thinking_override ?? null;
      const thinkingChanged =
        thinkingModeDraft !== initialThinkingMode ||
        replacement !== initialThinkingOverride;

      const initialKeyStrategy = currentProvider.key_strategy ?? 'priority';
      const keyStrategyChanged = keyStrategyDraft !== initialKeyStrategy;

      const initialPrefix = (currentProvider.model_prefix ?? '').trim().toLowerCase() || currentProvider.id.toLowerCase();
      const initialLogo = (currentProvider.logo_url ?? '').trim() || null;
      const initialBaseUrl = (currentProvider.base_url ?? '').trim().replace(/\/+$/, '');
      const baseUrlChanged = nextBaseUrl !== initialBaseUrl;
      const proxyChanged = proxyIdDraft !== (currentProvider.proxy_id ?? null);
      const initialCustomHeaderNames = currentProvider.custom_headers ?? [];
      const headersChanged =
        customHeaders.length !== initialCustomHeaderNames.length ||
        customHeaders.some((h, i) => h.name !== initialCustomHeaderNames[i] || h.value !== null);
      const mainChanged =
        baseUrlChanged ||
        modelPrefix !== initialPrefix ||
        logoUrl !== initialLogo ||
        proxyChanged ||
        headersChanged;

      if (!mainChanged && !thinkingChanged && !keyStrategyChanged) {
        dialogNotice = translate('Provider configurations saved.');
        dialogNoticeTone = 'success';
        return;
      }

      saving = true;
      try {
        // 1. Update main provider attributes if changed
        if (mainChanged) {
          await providerApi.updateProvider(currentProvider.id, {
            id: currentProvider.id,
            adapter_id: currentProvider.adapter_id,
            name: currentProvider.name,
            base_url: nextBaseUrl,
            logo_url: logoUrl,
            model_prefix: modelPrefix,
            enabled: currentProvider.enabled,
            auth_type: currentProvider.auth_type,
            auth_header: currentProvider.auth_header,
            custom_headers: customHeaders,
            local_rpm_target: currentProvider.local_rpm_target,
            proxy_id: proxyIdDraft,
            preferred_protocol: currentProvider.preferred_protocol,
            supported_protocols: currentProvider.supported_protocols,
          });
        }

        // 2. Update thinking settings if changed
        if (thinkingChanged) {
          await providerApi.updateProviderThinkingSettings(currentProvider.id, {
            mode: thinkingModeDraft,
            override_text: replacement,
          });
        }

        // 3. Update key rotation strategy if changed
        if (keyStrategyChanged) {
          await providerApi.updateProviderKeyStrategy(currentProvider.id, {
            strategy: keyStrategyDraft,
          });
        }

        const headerNames = customHeaders.map((header) => header.name);
        customHeaderDrafts = headerNames.map((name) => ({ name, value: '', existing: true }));
        baseUrlDraft = nextBaseUrl;
        logoDraft = logoUrl ?? '';
        modelPrefixDraft = modelPrefix;

        const updatedProvider: Provider = {
          ...currentProvider,
          base_url: nextBaseUrl,
          logo_url: logoUrl,
          proxy_id: proxyIdDraft,
          model_prefix: modelPrefix,
          custom_headers: headerNames,
          thinking_mode: thinkingModeDraft,
          thinking_override: replacement,
          key_strategy: keyStrategyDraft,
        };

        onProviderUpdated(updatedProvider);
        dialogNotice = translate('Provider configurations saved.');
        dialogNoticeTone = 'success';
      } catch (error) {
        dialogNotice = localizedError(error, 'Could not update provider configurations.', tr);
        dialogNoticeTone = 'error';
      } finally {
        saving = false;
      }
    }
  const provider = (): Provider | null => getProvider();
  const open = (): boolean => getOpen();
  function syncProvider(): void { const current = provider(); if (current && current.id !== providerId) { providerId = current.id; baseUrlDraft = current.base_url ?? ''; thinkingModeDraft = current.thinking_mode ?? 'preserve'; thinkingOverrideDraft = current.thinking_override ?? ''; keyStrategyDraft = current.key_strategy ?? 'priority'; modelPrefixDraft = current.model_prefix ?? current.id ?? ''; logoDraft = current.logo_url ?? ''; proxyIdDraft = current.proxy_id ?? null; customHeaderDrafts = (current.custom_headers ?? []).map((name) => ({ name, value: '', existing: true })); dialogNotice = ''; dialogNoticeTone = 'success'; } }
  function syncProxyOptions(): void { if (open() && provider() && !proxyOptionsLoaded && !proxyOptionsLoading && !proxyLoadFailed) void loadProxyOptions(); }
  function mount() { syncProvider(); syncProxyOptions(); return () => dispose(); }
  function dispose() { saving = false; }
  return { mount, dispose, syncProvider, syncProxyOptions, addCustomHeader, loadProxyOptions, removeCustomHeader, updateCustomHeader, saveAll, get thinkingModeDraft() { return thinkingModeDraft; }, set thinkingModeDraft(value: typeof thinkingModeDraft) { thinkingModeDraft = value; }, get thinkingOverrideDraft() { return thinkingOverrideDraft; }, set thinkingOverrideDraft(value: typeof thinkingOverrideDraft) { thinkingOverrideDraft = value; }, get baseUrlDraft() { return baseUrlDraft; }, set baseUrlDraft(value: typeof baseUrlDraft) { baseUrlDraft = value; }, get keyStrategyDraft() { return keyStrategyDraft; }, set keyStrategyDraft(value: typeof keyStrategyDraft) { keyStrategyDraft = value; }, get modelPrefixDraft() { return modelPrefixDraft; }, set modelPrefixDraft(value: typeof modelPrefixDraft) { modelPrefixDraft = value; }, get logoDraft() { return logoDraft; }, set logoDraft(value: typeof logoDraft) { logoDraft = value; }, get proxyIdDraft() { return proxyIdDraft; }, set proxyIdDraft(value: typeof proxyIdDraft) { proxyIdDraft = value; }, get proxyOptions() { return proxyOptions; }, set proxyOptions(value: typeof proxyOptions) { proxyOptions = value; }, get proxyOptionsLoaded() { return proxyOptionsLoaded; }, set proxyOptionsLoaded(value: typeof proxyOptionsLoaded) { proxyOptionsLoaded = value; }, get proxyOptionsLoading() { return proxyOptionsLoading; }, set proxyOptionsLoading(value: typeof proxyOptionsLoading) { proxyOptionsLoading = value; }, get proxyLoadFailed() { return proxyLoadFailed; }, set proxyLoadFailed(value: typeof proxyLoadFailed) { proxyLoadFailed = value; }, get proxyOptionsQuery() { return proxyOptionsQuery; }, set proxyOptionsQuery(value: typeof proxyOptionsQuery) { proxyOptionsQuery = value; }, get proxyOptionsCursor() { return proxyOptionsCursor; }, set proxyOptionsCursor(value: typeof proxyOptionsCursor) { proxyOptionsCursor = value; }, get customHeaderDrafts() { return customHeaderDrafts; }, set customHeaderDrafts(value: typeof customHeaderDrafts) { customHeaderDrafts = value; }, get saving() { return saving; }, set saving(value: typeof saving) { saving = value; }, get dialogNotice() { return dialogNotice; }, set dialogNotice(value: typeof dialogNotice) { dialogNotice = value; }, get dialogNoticeTone() { return dialogNoticeTone; }, set dialogNoticeTone(value: typeof dialogNoticeTone) { dialogNoticeTone = value; } };
}

export type ProviderConfigStore = ReturnType<typeof createProviderConfigStore>;
