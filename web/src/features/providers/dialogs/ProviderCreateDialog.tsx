import SelectOptions from '../../../components/ui/SelectOptions';
import { For, Show } from 'solid-js';
import { LoaderCircle, Plus, X } from 'lucide-solid';
import { labelAuthType, labelProtocol } from '../../../lib/format/labels';
import type { Protocol } from '../../../lib/types';
import PasswordInputSolid from '../../../components/ui/PasswordInput';
import { buttonClass } from '../../../components/ui/button-classes';
import { providerDrawerFullscreen, providerDrawerHeading, providerFormError, providerModalKicker, providerModalTitle, providerSolidIconButton, providerTextControl } from './provider-dialog.classes';
import { createProviderCreateDialogStore, type ProviderCreateDialogSolidProps } from './provider-create-dialog.store';

const fieldLabelClass = 'grid min-w-0 content-start gap-1.5 text-xs font-medium';

export default function ProviderCreateDialogSolid(props: ProviderCreateDialogSolidProps) {
  const {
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
  } = createProviderCreateDialogStore(props);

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
