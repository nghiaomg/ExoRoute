import { createEffect, For, onCleanup, onMount, Show } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import type { Translate } from '../../lib/format';
import type { OutputStyleId } from '../../lib/types';
import { createOutputStylesStore } from './output-styles.store';

export default function OutputStylesPanel(props: { tr: Translate; refreshToken?: number }) {
  const store = createOutputStylesStore(() => props.tr);
  const panel = 'rounded-[10px] border border-[var(--rule)] bg-surface p-5 [[data-density=compact]_&]:p-[15px]';
  const button = 'inline-flex min-h-8 items-center justify-center rounded-lg border border-[var(--rule)] bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-sunken disabled:opacity-55';
  const solidButton = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-ink! px-3 text-xs font-medium text-surface! disabled:opacity-55';
  createEffect(() => store.setRefreshToken(props.refreshToken ?? 0));
  onMount(() => store.mount());
  onCleanup(() => store.dispose());

  return <div class="grid gap-[18px]">
    <div class="rounded-[10px] border border-[var(--rule)] bg-surface-sunken px-3.5 py-3 text-[12.5px] leading-[1.45] text-muted"><strong class="font-semibold text-ink">{props.tr('Output styles are global and disabled by default.')}</strong><p class="mb-0 mt-1">{props.tr('When enabled, English guidance is injected once into the system/developer context. Responses and tools are not rewritten.')}</p></div>
    <section class={panel}>
      <header class="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h2 class="m-0 text-base font-semibold text-ink">{props.tr('Output styles')}</h2><p class="mt-1 text-[13px] text-muted">{props.tr('Choose up to three styles with lite, full or ultra intensity.')}</p></div><span class="rounded-full border border-[var(--rule)] px-2 py-0.5 text-[11px] text-muted">{props.tr('Revision {revision}', { revision: store.snapshot?.revision ?? 0 })}</span></header>
      <Show when={store.busy === 'loading' && store.snapshot === null}>
        <p class="m-0 text-xs text-muted" role="status">{props.tr('Loading output styles…')}</p>
      </Show>
      <Show when={store.errorMessage && store.snapshot === null}>
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-fail/30 bg-fail/10 p-3 text-xs text-fail" role="alert"><p class="m-0">{store.errorMessage}</p><button class={button} type="button" onClick={store.load}>{props.tr('Retry')}</button></div>
      </Show>
      <Show when={store.snapshot}>
        <div class="grid gap-3">
          <Show when={store.errorMessage}><div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-fail/30 bg-fail/10 p-3 text-xs text-fail" role="alert"><p class="m-0">{store.errorMessage}</p><Show when={store.reloadConflict}><button class={button} type="button" onClick={store.reloadLatest}>{props.tr('Reload latest output styles')}</button></Show></div></Show>
          <Show when={store.successMessage}><div class="rounded-lg border border-ok/30 bg-ok/10 p-3 text-xs text-ok" role="status">{store.successMessage}</div></Show>
          <For each={store.catalog}>{(item) => <article class={`grid gap-3 rounded-[10px] border bg-surface p-3.5 [[data-density=compact]_&]:p-[11px] ${store.draft[item.id] !== null ? 'border-accent' : 'border-[var(--rule)]'}`}>
            <div class="flex flex-wrap items-start justify-between gap-2.5"><div><h3 class="m-0 text-base font-semibold text-ink">{props.tr(item.label)}</h3><p class="mt-2 text-sm text-muted">{props.tr(item.description)}</p></div><label class="inline-flex min-h-7 items-center gap-2 text-xs text-ink"><input class="size-4 accent-ink" type="checkbox" checked={store.draft[item.id] !== null} aria-label={props.tr(item.label)} onChange={(event) => store.toggleStyle(item.id, event.currentTarget.checked)} /></label></div>
            <div><select class="h-9 rounded-lg border border-[var(--rule)] bg-surface px-2.5 text-xs text-ink disabled:cursor-not-allowed disabled:opacity-55" aria-label={`${props.tr(item.label)} ${props.tr('style level')}`} value={store.draft[item.id] ?? 'full'} disabled={store.busy !== '' || store.draft[item.id] === null} onChange={(event) => store.selectLevel(item.id as OutputStyleId, event.currentTarget.value)}><For each={store.styleLevelItems}>{(level) => <option value={level.value}>{level.label}</option>}</For></select></div>
          </article>}</For>
        </div>
        <div class="sticky bottom-3 z-[6] mt-3 flex flex-wrap items-center gap-2.5 rounded-[var(--radius)] border border-[var(--rule)] bg-surface px-3.5 py-3" hidden={!store.hasChanges}>
          <span class="inline-flex items-center gap-1.5 text-xs text-warn"><span class="size-1.5 rounded-full bg-[var(--warn)]" />{props.tr('Unsaved changes')}</span><span class="flex-1" />
          <button class={button} type="button" onClick={store.resetToDefault} disabled={store.busy !== ''}>{props.tr('Back to default')}</button>
          <button class={button} type="button" onClick={store.reloadLatest} disabled={store.busy !== ''}>{props.tr('Discard')}</button>
          <button class={solidButton} type="button" onClick={() => void store.save({ preventDefault() {} } as SubmitEvent)} disabled={store.busy !== ''}><Show when={store.busy === 'saving'}><LoaderCircle size={14} class="animate-spin" /></Show>{props.tr('Save styles')}</button>
        </div>
      </Show>
    </section>
  </div>;
}
