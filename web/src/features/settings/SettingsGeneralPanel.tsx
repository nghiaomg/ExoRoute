import { onMount } from 'solid-js';
import type { Translate } from '../../lib/format';
import { createSettingsGeneralStore } from './settings-general.store';

export default function SettingsGeneralPanel(props: { tr: Translate }) {
  const store = createSettingsGeneralStore(() => props.tr);
  onMount(() => { void store.load(); });
  const panel = 'rounded-[var(--radius)] border border-rule bg-surface p-5 [[data-density=compact]_&]:p-4';
  const field = 'grid min-w-0 gap-1.5 text-xs text-muted';
  const hint = 'text-caption leading-[1.45]';
  const input = 'h-[var(--control-height)] w-full min-w-0 rounded-control border border-rule bg-surface px-3 text-xs text-ink focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';
  const button = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-55';
  const solidButton = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-action px-3 text-xs font-medium text-action-contrast disabled:opacity-55';

  return <div class="grid gap-4.5">
    <section class={panel}>
      <header class="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div><h2 class="m-0 text-base font-semibold text-ink">{props.tr('Gateway & logs')}</h2><p class="mt-1 text-body text-muted">{props.tr('Local listener address and request log lifecycle.')}</p></div>
        <span class="rounded-full border border-rule px-2 py-0.5 text-micro text-muted">{props.tr('Local')}</span>
      </header>
      <form class="grid gap-3.5" onSubmit={(event) => { event.preventDefault(); void store.save(); }}>
        <div class="grid grid-cols-2 gap-3.5 max-[760px]:grid-cols-1 [[data-density=compact]_&]:gap-2.5">
          <label class={field}><span>{props.tr('Listen host')} *</span><input class={input} type="text" value={store.host} readonly /><small class={hint}>{props.tr('Only loopback addresses are accepted.')}</small><small class="block font-medium text-warn">{props.tr('Host and port changes require a restart of the ExoRoute process.')}</small></label>
          <label class={field}><span>{props.tr('Listen port')} *</span><input class={input} type="number" value={store.port} readonly /><small class={hint}>{props.tr('TCP port from 1024 to 65535.')}</small><small class="block font-medium text-warn">{props.tr('Host and port changes require a restart of the ExoRoute process.')}</small></label>
          <label class={field}><span>{props.tr('Log retention (days)')} *</span><input class={input} type="number" min="1" max="365" step="1" value={store.retention} onInput={(event) => { store.retention = Number(event.currentTarget.value); }} /><small class={hint}>{props.tr('Older logs are removed automatically.')}</small></label>
          <label class={field}><span>{props.tr('Maximum log rows')} *</span><input class={input} type="number" min="100" max="5000000" step="100" value={store.maxRows} onInput={(event) => { store.maxRows = Number(event.currentTarget.value); }} /><small class={hint}>{props.tr('From 100 to 5,000,000 rows.')}</small></label>
        </div>
        {store.error && <p class="m-0 text-xs text-fail" role="alert">{store.error}</p>}
        <div class="sticky bottom-3 z-[6] flex flex-wrap items-center gap-2.5 rounded-[var(--radius)] border border-rule bg-surface px-3.5 py-3" hidden={!store.dirty}>
          <span class="inline-flex items-center gap-1.5 text-xs text-warn"><span class="size-1.5 rounded-full bg-warn" />{props.tr('Unsaved changes')}</span><span class="flex-1" />
          <button class={button} type="button" onClick={store.discard}>{props.tr('Discard')}</button>
          <button class={solidButton} type="submit" disabled={store.saving}>{store.saving ? props.tr('Saving…') : props.tr('Save changes')}</button>
        </div>
      </form>
    </section>
    <div class="rounded-[var(--radius)] border border-rule bg-surface-sunken px-3.5 py-3 text-xs text-muted"><strong class="font-semibold text-ink">{props.tr('Current local endpoint')}:</strong> <span class="font-mono text-ink">http://{store.host}:{store.port}/v1</span><p class="mb-0 mt-1">{props.tr('Host and port changes require a restart of the ExoRoute process.')}</p></div>
    {store.loading && <p class="m-0 text-xs text-muted" role="status">{props.tr('Loading…')}</p>}
  </div>;
}
