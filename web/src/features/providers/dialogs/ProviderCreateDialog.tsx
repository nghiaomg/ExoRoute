import SelectOptions from '../../../components/ui/SelectOptions';
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { LoaderCircle, Plus, X } from 'lucide-solid';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import { labelAuthType, labelProtocol } from '../../../lib/format/labels';
import type { Translate } from '../../../lib/format';
import type { Protocol, ProviderPreset } from '../../../lib/types';
import { modalLayer } from '../../../lib/ui/modal-layer';
import PasswordInputSolid from '../../../components/ui/PasswordInput';
import { buttonClass } from '../../../components/ui/button-classes';
import { providerDrawerFullscreen, providerDrawerHeading, providerFormError, providerModalKicker, providerModalTitle, providerSolidIconButton, providerTextControl } from './provider-dialog.classes';

interface ProviderCreateDialogSolidProps {
  getOpen: () => boolean;
  getPresets: () => ProviderPreset[];
  tr: Translate;
  onClose: () => void;
  onSaved: (id: string) => void;
}

const defaultProtocols: Protocol[] = ['chat_completions', 'responses', 'messages'];
type KeyProbeState = { status: 'testing' } | { status: 'done'; passed: boolean; text: string };
const fieldLabelClass = 'grid min-w-0 content-start gap-1.5 text-xs font-medium';

export default function ProviderCreateDialogSolid(props: ProviderCreateDialogSolidProps) {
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

  return (
    <dialog ref={setDialog} class={`modal modal--drawer modal--drawer-overlay ${providerDrawerFullscreen}`} aria-labelledby="provider-create-title" onClick={(event) => { if (event.target === dialog() && !saving()) props.onClose(); }} onCancel={(event) => { event.preventDefault(); if (!saving()) props.onClose(); }}>
      <div class="modal-card drawer-card">
        <div class={providerDrawerHeading}><div><span class={providerModalKicker}>{props.tr('EXOROUTE CONTROL PLANE')}</span><h2 class={providerModalTitle} id="provider-create-title">{result() ? props.tr('Provider key tests') : props.tr('Add a custom provider')}</h2></div><button class="modal-close" type="button" aria-label={props.tr('Close dialog')} disabled={saving()} onClick={props.onClose}>×</button></div>
        <div class="drawer-body p-0!">
          <Show when={result()} fallback={<form class="modal-form grid min-h-full content-start gap-4 p-4 sm:p-5" novalidate onSubmit={(event) => void submit(event)}>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class={fieldLabelClass}>{props.tr('Provider name')} *<input class={providerTextControl} value={name()} placeholder={props.tr('e.g. OpenAI compatible')} required onInput={(event) => setName(event.currentTarget.value)} />{fieldErrors().name && <small class="text-fail" role="alert">{fieldErrors().name}</small>}</label>
              <label class={fieldLabelClass}>{props.tr('Model prefix')}<input class={providerTextControl} value={modelPrefix()} placeholder={props.tr('Defaults to the provider ID')} maxlength="64" onInput={(event) => setModelPrefix(event.currentTarget.value)} /></label>
              <label class={fieldLabelClass}>{props.tr('Base URL')} *<input class={providerTextControl} value={baseUrl()} type="url" placeholder="https://api.example.com/v1" required onInput={(event) => setBaseUrl(event.currentTarget.value)} />{fieldErrors().baseUrl && <small class="text-fail" role="alert">{fieldErrors().baseUrl}</small>}</label>
              <label class={fieldLabelClass}>{props.tr('Logo image URL')}<input class={providerTextControl} value={logoUrl()} type="url" placeholder="https://example.com/logo.png" onInput={(event) => setLogoUrl(event.currentTarget.value)} /></label>
              <label class={fieldLabelClass}>{props.tr('Preferred protocol')}<SelectOptions class="w-full" display={{ ariaLabel: props.tr('Preferred protocol') }} value={protocol()} items={protocols().map((item) => ({ value: item, label: labelProtocol(item, props.tr) }))} onValueChange={(next) => setProtocol(next as Protocol)} /></label>
              <Show when={keyDrafts().some((key) => key.trim())}><label class={fieldLabelClass}>{props.tr('Authentication')}<SelectOptions class="w-full" display={{ ariaLabel: props.tr('Authentication') }} value={authType()} items={authTypes().map((item) => ({ value: item, label: labelAuthType(item, props.tr) }))} onValueChange={(next) => setAuthType(next)} /></label></Show>
              <Show when={keyDrafts().some((key) => key.trim()) && authType() === 'header'}><label class={fieldLabelClass}>{props.tr('Header name')}<input class={providerTextControl} value={authHeader()} placeholder="x-api-key" onInput={(event) => setAuthHeader(event.currentTarget.value)} /></label></Show>
            </div>

            <section class="grid gap-2">
              <div class="flex flex-wrap items-center justify-between gap-2"><strong class="text-xs">{props.tr('API keys')} <span class="font-normal text-muted">{props.tr('Each key is tested before it is saved')}</span></strong><button class={buttonClass('default', 'sm')} type="button" onClick={() => setKeyDrafts((items) => [...items, ''])}><Plus size={13} />{props.tr('Add another key')}</button></div>
              <For each={keyDrafts()}>{(key, index) => <div class="grid w-full min-w-0 gap-1"><div class="flex w-full min-w-0 items-center gap-1"><PasswordInputSolid label="" value={key} input={{ placeholder: props.tr('API key {index}', { index: index() + 1 }), autocomplete: 'new-password' }} visibilityToggleLabel={props.tr('Toggle API key visibility')} className="min-w-0 flex-1" ariaLabel={props.tr('API key {index}', { index: index() + 1 })} errorText="" helperText="" onValueChange={(value) => { clearProbe(index()); setKeyDrafts((items) => items.map((item, itemIndex) => itemIndex === index() ? value : item)); }} /><button class={buttonClass('default', 'sm')} type="button" disabled={!key.trim() || !baseUrl().trim() || keyProbes()[index()]?.status === 'testing'} onClick={() => void testKey(index())}>{keyProbes()[index()]?.status === 'testing' ? props.tr('Testing key…') : props.tr('Test key')}</button>{keyDrafts().length > 1 && <button class={buttonClass('ghost', 'icon')} type="button" aria-label={props.tr('Remove key field')} title={props.tr('Remove key field')} onClick={() => { setKeyProbes({}); setKeyDrafts((items) => items.filter((_, itemIndex) => itemIndex !== index())); }}><X size={15} /></button>}</div><Show when={keyProbes()[index()]?.status === 'done'}>{(() => { const probe = keyProbes()[index()]; return probe && probe.status === 'done' ? <p class={probe.passed ? 'm-0 text-xs text-ok' : 'm-0 text-xs text-fail'} role="status">{probe.passed ? '✓' : '✕'} {probe.text}</p> : null; })()}</Show></div>}</For>
              <p class="m-0 text-xs leading-normal text-muted">{props.tr('Keys are tested while saving. A failed test shows a warning, but the provider and key are still saved.')}</p>
            </section>

            <section class="grid gap-2">
              <div class="flex flex-wrap items-center justify-between gap-2"><strong class="text-xs">{props.tr('Custom headers')}</strong><button class={buttonClass('default', 'sm')} type="button" onClick={() => setHeaderDrafts((items) => [...items, { name: '', value: '' }])}><Plus size={13} />{props.tr('Add header')}</button></div>
              <For each={headerDrafts()}>{(header, index) => <div class="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2"><input class={providerTextControl} value={header.name} aria-label={props.tr('Header name')} placeholder={props.tr('Header name')} maxlength="128" onInput={(event) => setHeaderDrafts((items) => items.map((item, itemIndex) => itemIndex === index() ? { ...item, name: event.currentTarget.value } : item))} /><input class={providerTextControl} value={header.value} aria-label={props.tr('Header value')} placeholder={props.tr('Header value')} maxlength="4096" onInput={(event) => setHeaderDrafts((items) => items.map((item, itemIndex) => itemIndex === index() ? { ...item, value: event.currentTarget.value } : item))} /><button class={buttonClass('ghost', 'icon')} type="button" aria-label={props.tr('Remove header')} title={props.tr('Remove header')} onClick={() => setHeaderDrafts((items) => items.filter((_, itemIndex) => itemIndex !== index()))}><X size={15} /></button></div>}</For>
            </section>
            <Show when={error()}><p class={providerFormError} role="alert">{error()}</p></Show>
            <div class="modal-actions"><button class={buttonClass()} type="button" disabled={saving()} onClick={props.onClose}>{props.tr('Cancel')}</button><button class={providerSolidIconButton} type="submit" disabled={saving()}><Show when={saving()} fallback={<Plus size={15} />}><LoaderCircle size={15} class="animate-spin" /></Show>{props.tr('Add provider')}</button></div>
          </form>}>
            {(providerId) => <div class="grid gap-4 p-4 sm:p-5"><p class="form-help" role="status">{props.tr('Provider saved. One or more API key tests failed; those keys are still saved and can be managed below.')}</p><div class="modal-actions"><button class={buttonClass('solid')} type="button" onClick={() => { props.onClose(); void props.onSaved(providerId()); }}>{props.tr('Done')}</button></div></div>}
          </Show>
        </div>
      </div>
    </dialog>
  );
}
