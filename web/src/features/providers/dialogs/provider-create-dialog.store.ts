import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { Protocol, ProviderPreset } from '../../../lib/types';
import { modalLayer } from '../../../lib/ui/modal-layer';

export interface ProviderCreateDialogSolidProps {
  getOpen: () => boolean;
  getPresets: () => ProviderPreset[];
  tr: Translate;
  onClose: () => void;
  onSaved: (id: string) => void;
}

const defaultProtocols: Protocol[] = ['chat_completions', 'responses', 'messages'];

type KeyProbeState = { status: 'testing' } | { status: 'done'; passed: boolean; text: string };

export function createProviderCreateDialogStore(props: ProviderCreateDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const [name, setName] = createSignal('');
  const [baseUrl, setBaseUrl] = createSignal('');
  const [logoUrl, setLogoUrl] = createSignal('');
  const [modelPrefix, setModelPrefix] = createSignal('');
  const [keyDrafts, setKeyDrafts] = createSignal<string[]>(['']);
  const [keyProbes, setKeyProbes] = createSignal<Record<number, KeyProbeState>>({});
  const clearProbe = (index: number) => setKeyProbes((current) => {
    const next = { ...current };
    delete next[index];
    return next;
  });
  async function testKey(index: number): Promise<void> {
    const key = keyDrafts()[index]?.trim();
    if (!key) return;
    setKeyProbes((current) => ({ ...current, [index]: { status: 'testing' } }));
    try {
      const result = await providerApi.testProviderKey({
        adapter_id: customPreset()?.adapter_id ?? 'generic',
        base_url: baseUrl().trim(),
        auth_type: authType() === 'none' ? 'bearer' : authType(),
        auth_header: authType() === 'header' ? authHeader().trim() : null,
        preferred_protocol: protocol(),
        api_key: key,
      });
      setKeyProbes((current) => ({
        ...current,
        [index]: result.test_passed
          ? { status: 'done', passed: true, text: props.tr('Key works.') }
          : { status: 'done', passed: false, text: result.message ?? props.tr('Key test failed.') },
      }));
    } catch (cause) {
      setKeyProbes((current) => ({
        ...current,
        [index]: { status: 'done', passed: false, text: localizedError(cause, 'Could not test this key.', props.tr) },
      }));
    }
  }
  const [headerDrafts, setHeaderDrafts] = createSignal<Array<{ name: string; value: string }>>([]);
  const [authType, setAuthType] = createSignal('bearer');
  const [authHeader, setAuthHeader] = createSignal('x-api-key');
  const [protocol, setProtocol] = createSignal<Protocol>('chat_completions');
  const [result, setResult] = createSignal<string | null>(null);
  const [error, setError] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const [fieldErrors, setFieldErrors] = createSignal<{ name?: string; baseUrl?: string }>({});
  let wasOpen = false;
  let layer: ReturnType<typeof modalLayer> | undefined;
  const customPreset = createMemo(() => props.getPresets().find((preset) => preset.id === 'custom' || preset.adapter_id === 'generic') ?? null);
  const protocols = createMemo(() => {
    const supported = customPreset()?.default_supported_protocols?.filter((value): value is Protocol => value === 'chat_completions' || value === 'responses' || value === 'messages') ?? [];
    return supported.length ? supported : defaultProtocols;
  });
  const authTypes = createMemo(() => (customPreset()?.supported_auth_types ?? ['bearer', 'header']).filter((value) => value !== 'none'));

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: props.getOpen(), handleDismiss: false, appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
    element.dataset.preventClose = saving() ? 'true' : 'false';
  });
  createEffect(() => {
    const open = props.getOpen();
    if (open && !wasOpen) {
      wasOpen = true;
      setResult(null); setError(''); setFieldErrors({}); setName(''); setBaseUrl(''); setLogoUrl(''); setModelPrefix('');
      setKeyDrafts(['']); setHeaderDrafts([]); setAuthType(customPreset()?.supported_auth_types?.includes('bearer') ? 'bearer' : customPreset()?.default_auth_type ?? 'bearer');
      setAuthHeader('x-api-key'); setProtocol(protocols()[0] ?? 'chat_completions');
    } else if (!open) wasOpen = false;
  });
  onCleanup(() => layer?.destroy());

  function validate(): boolean {
    const next: { name?: string; baseUrl?: string } = {};
    if (!name().trim()) next.name = props.tr('provider name is required');
    if (!baseUrl().trim()) next.baseUrl = props.tr('Base URL is required.');
    else {
      try {
        const parsed = new URL(baseUrl().trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') next.baseUrl = props.tr('Base URL must be a valid URL.');
      } catch { next.baseUrl = props.tr('Base URL must be a valid URL.'); }
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!validate()) return;
    if (!protocols().length || saving()) {
      setError(props.tr('Custom provider settings are unavailable. Reload the page and try again.'));
      return;
    }
    setError(''); setSaving(true);
    try {
      const keys = keyDrafts().map((key) => key.trim()).filter(Boolean);
      const supported = protocols().includes(protocol()) ? protocols() : [protocol(), ...protocols()];
      const created = await providerApi.createProvider({
        adapter_id: customPreset()?.adapter_id ?? 'generic',
        name: name().trim(),
        base_url: baseUrl().trim(),
        logo_url: logoUrl().trim() || null,
        model_prefix: modelPrefix().trim() || undefined,
        enabled: true,
        auth_type: keys.length ? authType() : 'none',
        auth_header: keys.length && authType() === 'header' ? authHeader().trim() : undefined,
        custom_headers: headerDrafts().map((header) => ({ name: header.name.trim(), value: header.value })).filter((header) => header.name),
        api_keys: keys,
        preferred_protocol: protocol(),
        supported_protocols: supported,
      });
      setResult(created.id);
      props.onSaved(created.id);
    } catch (cause) {
      setResult(null);
      setError(localizedError(cause, 'Could not save this provider.', props.tr));
    } finally { setSaving(false); }
  }

  return {
    dialog,
    setDialog,
    name,
    setName,
    baseUrl,
    setBaseUrl,
    logoUrl,
    setLogoUrl,
    modelPrefix,
    setModelPrefix,
    keyDrafts,
    setKeyDrafts,
    keyProbes,
    setKeyProbes,
    clearProbe,
    testKey,
    headerDrafts,
    setHeaderDrafts,
    authType,
    setAuthType,
    authHeader,
    setAuthHeader,
    protocol,
    setProtocol,
    result,
    error,
    saving,
    fieldErrors,
    protocols,
    authTypes,
    submit,
  };
}
