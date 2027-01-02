import { createEffect, createSignal, onCleanup } from 'solid-js';
import { modalLayer } from '../../../lib/ui/modal-layer';
import { providerApi } from '../../../lib/api';
import { runWithEndpointStepUp } from '../oauth/provider-step-up';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { Provider, ProviderKeyStrategy, ProviderThinkingMode } from '../../../lib/types';
import { type HeaderDraft } from './ProviderCustomHeadersField';
import '../../../styles/dialog.css';

export interface ProviderConfigDialogSolidProps {
  getOpen: () => boolean;
  getProvider: () => Provider;
  tr: Translate;
  onClose: () => void;
  onProviderUpdated: (provider: Provider) => void;
}

export function createProviderConfigDialogStore(props: ProviderConfigDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const [thinkingModeDraft, setThinkingModeDraft] = createSignal<ProviderThinkingMode>('preserve');
  const [thinkingOverrideDraft, setThinkingOverrideDraft] = createSignal('');
  const [baseUrlDraft, setBaseUrlDraft] = createSignal('');
  const [keyStrategyDraft, setKeyStrategyDraft] = createSignal<ProviderKeyStrategy>('priority');
  const [modelPrefixDraft, setModelPrefixDraft] = createSignal('');
  const [logoDraft, setLogoDraft] = createSignal('');
  const [proxyIdDraft, setProxyIdDraft] = createSignal<string | null>(null);
  const [customHeaderDrafts, setCustomHeaderDrafts] = createSignal<HeaderDraft[]>([]);
  const [saving, setSaving] = createSignal(false);
  const [stepUpPrompt, setStepUpPrompt] = createSignal<{ resolve: (password: string | null) => void } | null>(null);
  const [stepUpPassword, setStepUpPassword] = createSignal('');
  function askAdminPassword(): Promise<string | null> {
    return new Promise((resolve) => {
      setStepUpPassword('');
      setStepUpPrompt({ resolve });
    });
  }
  function settleStepUp(password: string | null): void {
    const prompt = stepUpPrompt();
    setStepUpPrompt(null);
    setStepUpPassword('');
    prompt?.resolve(password);
  }
  const [dialogNotice, setDialogNotice] = createSignal('');
  const [dialogNoticeTone, setDialogNoticeTone] = createSignal<'success' | 'error'>('success');
  let providerId = '';
  let layer: ReturnType<typeof modalLayer> | undefined;

  const currentProvider = () => props.getProvider();

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: props.getOpen(), handleDismiss: false, appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
    element.dataset.preventClose = saving() ? 'true' : 'false';
  });

  createEffect(() => {
    const current = currentProvider();
    if (current.id !== providerId) {
      providerId = current.id;
      setBaseUrlDraft(current.base_url ?? '');
      setThinkingModeDraft(current.thinking_mode ?? 'preserve');
      setThinkingOverrideDraft(current.thinking_override ?? '');
      setKeyStrategyDraft(current.key_strategy ?? 'priority');
      setModelPrefixDraft(current.model_prefix ?? current.id);
      setLogoDraft(current.logo_url ?? '');
      setProxyIdDraft(current.proxy_id ?? null);
      setCustomHeaderDrafts((current.custom_headers ?? []).map((name) => ({ name, value: '', existing: true })));
      setDialogNotice('');
      setDialogNoticeTone('success');
    }
  });

  onCleanup(() => {
    layer?.destroy();
  });

  function showProxyNotice(message: string): void {
    setDialogNotice(message);
    setDialogNoticeTone('error');
  }

  function addCustomHeader(): void {
    setCustomHeaderDrafts((headers) => [...headers, { name: '', value: '', existing: false }]);
  }

  function removeCustomHeader(index: number): void {
    setCustomHeaderDrafts((headers) => headers.filter((_, headerIndex) => headerIndex !== index));
  }

  function updateCustomHeader(index: number, field: 'name' | 'value', value: string): void {
    setCustomHeaderDrafts((headers) => headers.map((header, headerIndex) => headerIndex === index ? { ...header, [field]: value } : header));
  }

  function requestClose(): void {
    if (!saving()) props.onClose();
  }

  async function saveAll(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const currentProviderValue = currentProvider();
    if (!currentProviderValue || saving() || stepUpPrompt()) return;
    setDialogNotice('');

    const replacement = thinkingModeDraft() === 'override' ? thinkingOverrideDraft().trim() : null;
    const replacementBytes = replacement === null ? 0 : new TextEncoder().encode(replacement).length;
    if (thinkingModeDraft() === 'override' && (!replacement || replacementBytes > 4096 || replacement.includes('\0'))) {
      setDialogNotice(props.tr('Replacement must be non-empty and no longer than 4,096 UTF-8 bytes.'));
      setDialogNoticeTone('error');
      return;
    }

    const nextBaseUrl = baseUrlDraft().trim().replace(/\/+$/, '');
    if (!nextBaseUrl) {
      setDialogNotice(props.tr('Base URL is required.'));
      setDialogNoticeTone('error');
      return;
    }
    try { new URL(nextBaseUrl); } catch {
      setDialogNotice(props.tr('Base URL must be a valid URL.'));
      setDialogNoticeTone('error');
      return;
    }

    const modelPrefix = modelPrefixDraft().trim().toLowerCase() || currentProviderValue.id.toLowerCase();
    const logoUrl = logoDraft().trim() || null;
    const customHeaders = customHeaderDrafts()
      .map((header) => ({ name: header.name.trim(), value: header.existing && !header.value ? null : header.value }))
      .filter((header) => header.name);

    const initialThinkingMode = currentProviderValue.thinking_mode ?? 'preserve';
    const initialThinkingOverride = currentProviderValue.thinking_override ?? null;
    const thinkingChanged = thinkingModeDraft() !== initialThinkingMode || replacement !== initialThinkingOverride;
    const initialKeyStrategy = currentProviderValue.key_strategy ?? 'priority';
    const keyStrategyChanged = keyStrategyDraft() !== initialKeyStrategy;
    const initialPrefix = (currentProviderValue.model_prefix ?? '').trim().toLowerCase() || currentProviderValue.id.toLowerCase();
    const initialLogo = (currentProviderValue.logo_url ?? '').trim() || null;
    const initialBaseUrl = (currentProviderValue.base_url ?? '').trim().replace(/\/+$/, '');
    const baseUrlChanged = nextBaseUrl !== initialBaseUrl;
    const proxyChanged = proxyIdDraft() !== (currentProviderValue.proxy_id ?? null);
    const initialCustomHeaderNames = currentProviderValue.custom_headers ?? [];
    const headersChanged = customHeaders.length !== initialCustomHeaderNames.length
      || customHeaders.some((header, index) => header.name !== initialCustomHeaderNames[index] || header.value !== null);
    const mainChanged = baseUrlChanged || modelPrefix !== initialPrefix || logoUrl !== initialLogo || proxyChanged || headersChanged;

    if (!mainChanged && !thinkingChanged && !keyStrategyChanged) {
      setDialogNotice(props.tr('Provider configurations saved.'));
      setDialogNoticeTone('success');
      return;
    }

    setSaving(true);
    try {
      if (mainChanged) {
        const providerBody = {
          id: currentProviderValue.id,
          adapter_id: currentProviderValue.adapter_id,
          name: currentProviderValue.name,
          base_url: nextBaseUrl,
          logo_url: logoUrl,
          model_prefix: modelPrefix,
          enabled: currentProviderValue.enabled,
          auth_type: currentProviderValue.auth_type,
          auth_header: currentProviderValue.auth_header,
          custom_headers: customHeaders,
          local_rpm_target: currentProviderValue.local_rpm_target,
          proxy_id: proxyIdDraft(),
          preferred_protocol: currentProviderValue.preferred_protocol,
          supported_protocols: currentProviderValue.supported_protocols,
        };
        await runWithEndpointStepUp(
          (stepUpToken) => stepUpToken
            ? providerApi.updateProvider(currentProviderValue.id, providerBody, stepUpToken)
            : providerApi.updateProvider(currentProviderValue.id, providerBody),
          askAdminPassword,
        );
      }
      if (thinkingChanged) {
        await providerApi.updateProviderThinkingSettings(currentProviderValue.id, { mode: thinkingModeDraft(), override_text: replacement });
      }
      if (keyStrategyChanged) await providerApi.updateProviderKeyStrategy(currentProviderValue.id, { strategy: keyStrategyDraft() });

      const headerNames = customHeaders.map((header) => header.name);
      setCustomHeaderDrafts(headerNames.map((name) => ({ name, value: '', existing: true })));
      setBaseUrlDraft(nextBaseUrl);
      setLogoDraft(logoUrl ?? '');
      setModelPrefixDraft(modelPrefix);
      props.onProviderUpdated({
        ...currentProviderValue,
        base_url: nextBaseUrl,
        logo_url: logoUrl,
        proxy_id: proxyIdDraft(),
        model_prefix: modelPrefix,
        custom_headers: headerNames,
        thinking_mode: thinkingModeDraft(),
        thinking_override: replacement,
        key_strategy: keyStrategyDraft(),
      });
      setDialogNotice(props.tr('Provider configurations saved.'));
      setDialogNoticeTone('success');
    } catch (cause) {
      setDialogNotice(localizedError(cause, 'Could not update provider configurations.', props.tr));
      setDialogNoticeTone('error');
    } finally {
      setSaving(false);
    }
  }

  return {
    dialog,
    setDialog,
    thinkingModeDraft,
    setThinkingModeDraft,
    thinkingOverrideDraft,
    setThinkingOverrideDraft,
    baseUrlDraft,
    setBaseUrlDraft,
    keyStrategyDraft,
    setKeyStrategyDraft,
    modelPrefixDraft,
    setModelPrefixDraft,
    logoDraft,
    setLogoDraft,
    proxyIdDraft,
    setProxyIdDraft,
    customHeaderDrafts,
    saving,
    stepUpPrompt,
    stepUpPassword,
    setStepUpPassword,
    settleStepUp,
    dialogNotice,
    dialogNoticeTone,
    currentProvider,
    showProxyNotice,
    addCustomHeader,
    removeCustomHeader,
    updateCustomHeader,
    requestClose,
    saveAll,
  };
}
