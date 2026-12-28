import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { Check, ChevronDown, ListOrdered, LoaderCircle, Plus, RefreshCw, X } from 'lucide-solid';
import FormFieldSolid from '../../components/ui/FormFieldSolid';
import SelectSearchSolid from '../../components/ui/SelectSearchSolid';
import { modalLayer } from '../../lib/modal-layer';
import { providerApi } from '../../lib/api';
import { proxyApi } from '../../lib/api/proxies';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { Provider, ProviderKeyStrategy, ProviderThinkingMode, ProxyProviderOption } from '../../lib/types';
import '../../styles/dialog.css';

interface HeaderDraft { name: string; value: string; existing: boolean }

interface ProviderConfigDialogSolidProps {
  getOpen: () => boolean;
  getProvider: () => Provider;
  tr: Translate;
  onClose: () => void;
  onProviderUpdated: (provider: Provider) => void;
}

const drawerClass = 'modal modal--drawer modal--drawer-overlay max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-[100dvh]! max-[720px]:max-h-[100dvh]! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!';
const sectionClass = 'grid gap-3 border-b border-[var(--rule)] pb-4 last:border-b-0 last:pb-0';
const selectClass = 'min-h-[var(--control-height)] w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-[var(--rule)] bg-[var(--surface-2)] py-1.5 ps-3 pe-9 text-dash-body text-ink transition-[border-color,outline-color] duration-150 hover:border-text-dim! focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-55';
const controlClass = 'box-border! min-h-[var(--control-height)] w-full min-w-0 rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 py-1.5 text-xs text-ink placeholder:text-muted transition-[border-color,outline-color] duration-150 focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2! disabled:cursor-not-allowed disabled:opacity-55 disabled:bg-surface-sunken';
const iconButtonClass = 'shared-button button-control button-custom button-size-default inline-grid size-[26px] shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface p-0 text-muted transition-colors hover:border-[var(--rule-strong)] hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

export default function ProviderConfigDialogSolid(props: ProviderConfigDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const [thinkingModeDraft, setThinkingModeDraft] = createSignal<ProviderThinkingMode>('preserve');
  const [thinkingOverrideDraft, setThinkingOverrideDraft] = createSignal('');
  const [baseUrlDraft, setBaseUrlDraft] = createSignal('');
  const [keyStrategyDraft, setKeyStrategyDraft] = createSignal<ProviderKeyStrategy>('priority');
  const [modelPrefixDraft, setModelPrefixDraft] = createSignal('');
  const [logoDraft, setLogoDraft] = createSignal('');
  const [proxyIdDraft, setProxyIdDraft] = createSignal<string | null>(null);
  const [proxyOptions, setProxyOptions] = createSignal<ProxyProviderOption[]>([]);
  const [proxyOptionsLoaded, setProxyOptionsLoaded] = createSignal(false);
  const [proxyOptionsLoading, setProxyOptionsLoading] = createSignal(false);
  const [proxyLoadFailed, setProxyLoadFailed] = createSignal(false);
  const [proxyOptionsQuery, setProxyOptionsQuery] = createSignal('');
  const [proxyOptionsCursor, setProxyOptionsCursor] = createSignal<string | null>(null);
  const [customHeaderDrafts, setCustomHeaderDrafts] = createSignal<HeaderDraft[]>([]);
  const [saving, setSaving] = createSignal(false);
  const [dialogNotice, setDialogNotice] = createSignal('');
  const [dialogNoticeTone, setDialogNoticeTone] = createSignal<'success' | 'error'>('success');
  let providerId = '';
  let proxyRequest: AbortController | undefined;
  let proxyGeneration = 0;
  let layer: ReturnType<typeof modalLayer> | undefined;

  const currentProvider = () => props.getProvider();
  const proxyItems = createMemo(() => proxyOptions().map((option) => ({
    label: option.name,
    value: option.id,
    keywords: option.id,
    hint: option.enabled ? undefined : props.tr('disabled'),
  })));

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
    if (props.getOpen() && !proxyOptionsLoaded() && !proxyOptionsLoading() && !proxyLoadFailed()) void loadProxyOptions();
  });

  onCleanup(() => {
    proxyGeneration += 1;
    proxyRequest?.abort();
    layer?.destroy();
  });

  async function loadProxyOptions(query = '', append = false): Promise<void> {
    if (append && !proxyOptionsCursor()) return;
    const requestId = ++proxyGeneration;
    proxyRequest?.abort();
    const controller = new AbortController();
    proxyRequest = controller;
    setProxyOptionsLoading(true);
    setProxyLoadFailed(false);
    setDialogNotice('');
    try {
      const page = await proxyApi.proxyOptions({
        q: query || undefined,
        cursor: append ? proxyOptionsCursor() ?? undefined : undefined,
        includeId: currentProvider().proxy_id ?? undefined,
        signal: controller.signal,
      });
      if (requestId !== proxyGeneration) return;
      setProxyOptions((current) => append
        ? [...current, ...page.proxies.filter((option) => !current.some((existing) => existing.id === option.id))]
        : page.proxies);
      setProxyOptionsCursor(page.next_cursor ?? null);
      setProxyOptionsQuery(query);
      setProxyOptionsLoaded(true);
    } catch (cause) {
      if (requestId !== proxyGeneration || controller.signal.aborted) return;
      setProxyLoadFailed(true);
      setDialogNotice(localizedError(cause, 'Could not load proxy options.', props.tr));
      setDialogNoticeTone('error');
    } finally {
      if (requestId === proxyGeneration) {
        setProxyOptionsLoading(false);
        proxyRequest = undefined;
      }
    }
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
    if (!currentProviderValue || saving()) return;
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
        await providerApi.updateProvider(currentProviderValue.id, {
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
        });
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

  return (
    <dialog
      ref={setDialog}
      class={drawerClass}
      role="dialog"
      aria-labelledby="provider-config-title"
      data-drawer="true"
      onClick={(event) => { if (event.target === dialog()) requestClose(); }}
      onCancel={(event) => { event.preventDefault(); requestClose(); }}
      onClose={() => { if (props.getOpen()) props.onClose(); }}
    >
      <div class="modal-card drawer-card">
        <div class="modal-heading drawer-header">
          <div><span class="modal-kicker">{currentProvider().name || props.tr('Provider details')}</span><h2 class="modal-title" id="provider-config-title">{props.tr('Provider settings')}</h2></div>
          <button class="modal-close" type="button" aria-label={props.tr('Close dialog')} disabled={saving()} onClick={requestClose}>×</button>
        </div>
        <div class="drawer-body">
          <form class="grid gap-4" onSubmit={(event) => void saveAll(event)}>
            <div class={sectionClass}>
              <FormFieldSolid label={props.tr('Base URL')} value={baseUrlDraft()} input={{ type: 'url', required: true, disabled: saving(), placeholder: 'https://api.example.com/v1' }} helperText="" errorText="" className="grid gap-1.5" onValueChange={setBaseUrlDraft} />
            </div>

            <section class="grid gap-2">
              <div class="grid gap-1.5">
                <span class="text-xs font-semibold text-ink">{props.tr('Thinking block handling')}</span>
                <div class="relative flex w-full items-center">
                  <select id="provider-thinking-mode" aria-label={props.tr('Thinking block handling')} class={selectClass} value={thinkingModeDraft()} disabled={saving()} onChange={(event) => setThinkingModeDraft(event.currentTarget.value as ProviderThinkingMode)}>
                    <option value="preserve">{props.tr('Preserve original')}</option><option value="override">{props.tr('Override with custom text')}</option><option value="remove">{props.tr('Remove thinking blocks')}</option>
                  </select>
                  <ChevronDown size={14} class="pointer-events-none absolute end-2.5 text-muted" aria-hidden="true" />
                </div>
              </div>
              <Show when={thinkingModeDraft() === 'override'}>
                <label class="grid gap-1 text-[11.5px] font-semibold text-ink" for="provider-thinking-override">{props.tr('Replacement text')}
                  <textarea id="provider-thinking-override" class={`${controlClass} min-h-[52px] resize-y`} value={thinkingOverrideDraft()} maxlength="4096" rows="2" disabled={saving()} placeholder={props.tr('Replacement text')} onInput={(event) => setThinkingOverrideDraft(event.currentTarget.value)} />
                </label>
              </Show>
            </section>

            <section class="grid gap-2">
              <div class="grid gap-1.5">
                <span class="text-xs font-semibold text-ink">{props.tr(currentProvider().capabilities?.oauth_accounts === true ? 'Credential rotation strategy' : 'Key rotation strategy')}</span>
                <div class="relative flex w-full items-center">
                  <select id="provider-key-strategy" aria-label={props.tr(currentProvider().capabilities?.oauth_accounts === true ? 'Credential rotation strategy' : 'Key rotation strategy')} class={selectClass} value={keyStrategyDraft()} disabled={saving()} onChange={(event) => setKeyStrategyDraft(event.currentTarget.value as ProviderKeyStrategy)}>
                    <option value="priority">{props.tr('Ordered fallback')}</option><option value="round_robin">{props.tr('Round robin')}</option>
                  </select>
                  <ChevronDown size={14} class="pointer-events-none absolute end-2.5 text-muted" aria-hidden="true" />
                </div>
              </div>
              <div class={`flex items-start gap-2 rounded-lg border p-2.5 text-xs leading-normal ${keyStrategyDraft() === 'round_robin' ? 'border-accent/30 bg-accent-tint text-accent' : 'border-[var(--rule)] bg-surface-sunken text-muted'}`}>
                <span class="mt-px inline-flex shrink-0">{keyStrategyDraft() === 'round_robin' ? <RefreshCw size={12} /> : <ListOrdered size={12} />}</span>
                <span>{props.tr(currentProvider().capabilities?.oauth_accounts === true
                  ? (keyStrategyDraft() === 'round_robin' ? 'Each request starts with the next enabled credential.' : 'Each request starts with the first enabled credential.')
                  : (keyStrategyDraft() === 'round_robin' ? 'Each request starts at the next enabled key, then falls back to the following keys.' : 'Every request starts with the first enabled key; the following keys are fallbacks.'))}</span>
              </div>
            </section>

            <div class={sectionClass}>
              <FormFieldSolid label={props.tr('Model prefix')} value={modelPrefixDraft()} input={{ maxlength: 64, disabled: saving(), placeholder: props.tr('Defaults to the provider ID') }} helperText="" errorText="" className="grid gap-1.5" onValueChange={setModelPrefixDraft} />
            </div>

            <div class={sectionClass}>
              <div class="grid gap-1.5">
                <SelectSearchSolid
                  items={proxyItems}
                  value={() => proxyIdDraft() ?? ''}
                  onSearch={(search) => { void loadProxyOptions(search); }}
                  onValueChange={(value) => setProxyIdDraft(value || null)}
                  display={() => ({ label: props.tr('Egress proxy'), placeholder: props.tr('Search proxy groups'), disabled: saving(), clearable: true, clearLabel: props.tr('Clear selection'), noOptionsText: props.tr(proxyOptionsLoading() ? 'Loading…' : 'No proxy groups found') })}
                />
              </div>
              <Show when={proxyOptionsCursor() && !proxyOptionsQuery()}>
                <button class="shared-button button-control button-secondary secondary-button button-size-compact justify-self-start" type="button" disabled={proxyOptionsLoading()} onClick={() => void loadProxyOptions('', true)}>
                  {proxyOptionsLoading() ? <LoaderCircle size={13} class="animate-spin" /> : null}{props.tr(proxyOptionsLoading() ? 'Loading…' : 'Load more')}
                </button>
              </Show>
              <Show when={proxyLoadFailed()}>
                <div class="flex flex-wrap items-center gap-2">
                  <p class="m-0 text-xs text-fail" role="alert">{props.tr('Could not load proxy options. Check the Proxies page and try again.')}</p>
                  <button class="shared-button button-control button-secondary secondary-button button-size-compact" type="button" disabled={proxyOptionsLoading()} onClick={() => void loadProxyOptions(proxyOptionsQuery())}>{props.tr('Retry loading proxy options')}</button>
                </div>
              </Show>
              <Show when={currentProvider().proxy_id && !proxyOptions().some((option) => option.id === currentProvider().proxy_id)}>
                <p class="m-0 text-xs leading-normal text-muted">{props.tr('The current proxy is not in this result page; clear or search for it before changing the binding.')}</p>
              </Show>
            </div>

            <div class={sectionClass}>
              <FormFieldSolid label={props.tr('Logo image URL')} value={logoDraft()} input={{ type: 'url', disabled: saving(), placeholder: 'https://example.com/logo.png' }} helperText="" errorText="" className="grid gap-1.5" onValueChange={setLogoDraft} />
            </div>

            <div class={sectionClass}>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="text-xs text-muted"><span class="font-semibold text-ink">{props.tr('Custom headers')}</span> <span>{props.tr('Sent to the provider with every request')}</span></div>
                <button class="shared-button button-control button-secondary secondary-button button-size-compact" type="button" disabled={saving()} onClick={addCustomHeader}><Plus size={13} />{props.tr('Add header')}</button>
              </div>
              <Show when={customHeaderDrafts().length > 0}>
                <div class="grid max-h-[220px] gap-1.5 overflow-y-auto">
                  <For each={customHeaderDrafts()}>{(header, index) => <div class="grid items-center gap-1.5 min-[560px]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
                    <input class={controlClass} type="text" value={header.name} aria-label={props.tr('Header name')} placeholder="x-api-key" maxlength="128" readonly={header.existing} disabled={saving()} onInput={(event) => updateCustomHeader(index(), 'name', event.currentTarget.value)} />
                    <input class={controlClass} type="text" value={header.value} aria-label={props.tr('Header value')} placeholder={props.tr(header.existing ? 'Leave blank to keep the current value' : 'Header value')} maxlength="4096" disabled={saving()} onInput={(event) => updateCustomHeader(index(), 'value', event.currentTarget.value)} />
                    <button class={iconButtonClass} type="button" disabled={saving()} aria-label={props.tr('Remove header')} title={props.tr('Remove header')} onClick={() => removeCustomHeader(index())}><X size={15} /></button>
                  </div>}</For>
                </div>
              </Show>
              <p class="m-0 text-xs leading-normal text-muted">{props.tr('Existing values stay encrypted; enter a new value to replace one.')}</p>
            </div>

            <Show when={dialogNotice()}>
              <div class={`rounded-lg border px-3 py-2 text-xs leading-normal ${dialogNoticeTone() === 'error' ? 'border-fail/30 bg-fail/10 text-fail' : 'border-ok/30 bg-ok/10 text-ok'}`} role={dialogNoticeTone() === 'error' ? 'alert' : 'status'}>{dialogNotice()}</div>
            </Show>

            <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--rule)] pt-3">
              <button class="shared-button button-control button-secondary secondary-button" type="button" disabled={saving()} onClick={requestClose}>{props.tr('Cancel')}</button>
              <button class="shared-button button-control button-primary primary-button inline-flex items-center gap-1.5" type="submit" disabled={saving()}>{saving() ? <LoaderCircle size={14} class="animate-spin" /> : <Check size={14} />}{props.tr('Save changes')}</button>
            </div>
          </form>
        </div>
      </div>
    </dialog>
  );
}
