import { For, onCleanup, onMount, Show } from 'solid-js';
import SelectOptions from '../../components/ui/SelectOptions';
import type { Translate } from '../../lib/format';
import type { WebhookEventName } from '../../lib/types';
import { createAlertsSettingsStore } from './alerts-settings.store';

const EVENTS: Array<{ name: WebhookEventName; label: string; hint: string }> = [
  { name: 'circuit_breaker_open', label: 'Provider keeps failing', hint: 'A provider stopped receiving requests after repeated failures or a quota rejection.' },
  { name: 'budget_threshold', label: 'API key near its budget', hint: 'A gateway API key reached 80% or 100% of its spending limit.' },
  { name: 'provider_auth_error', label: 'Provider rejected a credential', hint: 'A provider key or account was marked invalid.' },
  { name: 'quota_low', label: 'Provider quota nearly used up', hint: 'A provider key has less than 10% of a quota left. Sent once per reset period.' },
];

export default function AlertsPanel(props: { tr: Translate }) {
  const store = createAlertsSettingsStore(() => props.tr);
  onMount(() => { void store.load(); });
  onCleanup(() => store.dispose());

  const panel = 'rounded-[var(--radius)] border border-rule bg-surface p-5 [[data-density=compact]_&]:p-4';
  const field = 'grid min-w-0 gap-1.5 text-xs text-muted';
  const input = 'h-[var(--control-height)] w-full min-w-0 rounded-control border border-rule bg-surface px-3 text-xs text-ink focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';
  const button = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-55';
  const solidButton = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-action px-3 text-xs font-medium text-action-contrast disabled:opacity-55';

  return <section class={panel}>
    <header class="mb-4">
      <h2 class="m-0 text-base font-semibold text-ink">{props.tr('Alerts')}</h2>
      <p class="mt-1 text-body text-muted">{props.tr('Send a webhook when a provider fails, a quota runs low or an API key nears its budget.')}</p>
    </header>
    <Show when={store.error}>
      <div class="notice-fail mb-3" role="alert">
        <p class="m-0">{store.error}</p>
        <Show when={!store.draft || store.conflict}><button class={button} type="button" onClick={() => void store.load()}>{props.tr(store.conflict ? 'Reload' : 'Retry')}</button></Show>
      </div>
    </Show>
    <Show when={store.success}><p class="mb-3 mt-0 rounded-lg border border-ok/30 bg-ok/10 p-3 text-xs text-ok" role="status">{store.success}</p></Show>
    <Show when={store.busy === 'loading' && !store.draft}><p class="m-0 text-xs text-muted" role="status">{props.tr('Loading…')}</p></Show>
    <Show when={store.draft}>{(draft) =>
      <form class="grid gap-3.5" onSubmit={(event) => { event.preventDefault(); void store.save(); }}>
        <label class="flex items-center gap-2 text-sm font-semibold text-ink"><input class="size-4 accent-ink" type="checkbox" checked={draft().enabled} onChange={(event) => store.setEnabled(event.currentTarget.checked)} />{props.tr('Send alerts')}</label>
        <div class="grid grid-cols-2 gap-3.5 max-[760px]:grid-cols-1">
          <div class={field}><span>{props.tr('Destination')}</span><SelectOptions display={{ ariaLabel: props.tr('Destination') }} value={() => draft().provider} items={[{ label: props.tr('Generic webhook'), value: 'generic' }, { label: 'Discord', value: 'discord' }, { label: 'Telegram', value: 'telegram' }]} onValueChange={store.setProvider} /></div>
          <label class={field}><span>{props.tr('Webhook URL')}</span><input class={input} type="url" autocomplete="off" spellcheck={false} value={draft().url} required={draft().enabled} onInput={(event) => store.setUrl(event.currentTarget.value)} /></label>
          <Show when={draft().provider === 'telegram'}>
            <label class={field}><span>{props.tr('Telegram chat ID')}</span><input class={input} type="text" autocomplete="off" value={draft().telegram_chat_id} required={draft().enabled} onInput={(event) => store.setChatId(event.currentTarget.value)} /></label>
          </Show>
        </div>
        <fieldset class="m-0 grid gap-2.5 border-0 p-0">
          <legend class="mb-2 p-0 text-xs font-semibold text-ink">{props.tr('Alert me when')}</legend>
          <For each={EVENTS}>{(event) =>
            <label class="flex items-start gap-2 text-xs text-ink"><input class="mt-0.5 size-4 shrink-0 accent-ink" type="checkbox" checked={draft().events[event.name]} onChange={(change) => store.setEvent(event.name, change.currentTarget.checked)} /><span class="grid gap-0.5"><span class="font-semibold">{props.tr(event.label)}</span><small class="text-muted">{props.tr(event.hint)}</small></span></label>
          }</For>
        </fieldset>
        <div class="flex flex-wrap items-center gap-2.5">
          <button class={button} type="button" disabled={!store.canTest} onClick={() => void store.sendTest()}>{props.tr('Send test alert')}</button>
          <span class="flex-1" />
          <button class={button} type="button" disabled={!store.dirty || store.busy !== ''} onClick={store.discard}>{props.tr('Discard')}</button>
          <button class={solidButton} type="submit" disabled={!store.dirty || store.busy !== ''}>{store.busy === 'saving' ? props.tr('Saving…') : props.tr('Save changes')}</button>
        </div>
      </form>
    }</Show>
  </section>;
}
