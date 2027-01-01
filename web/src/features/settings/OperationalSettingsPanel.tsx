import { createEffect, For, onCleanup, onMount, Show } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import Dialog from '../../components/ui/Dialog';
import type { Translate } from '../../lib/format';
import { createOperationalSettingsStore } from './operational-settings.store';
import type { CoreNumericField, UpstreamKey } from './operational-settings.config';

export default function OperationalSettingsPanel(props: { tr: Translate; refreshToken?: number }) {
  const store = createOperationalSettingsStore(() => props.tr);
  const panel = 'rounded-[var(--radius)] border border-rule bg-surface p-5 [[data-density=compact]_&]:p-4';
  const field = 'grid min-w-0 gap-1.5 text-xs text-muted';
  const input = 'h-[var(--control-height)] w-full min-w-0 rounded-control border border-rule bg-surface px-3 text-xs text-ink focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:bg-surface-sunken disabled:opacity-70';
  const fieldRow = 'grid grid-cols-3 gap-3.5 max-[760px]:grid-cols-1 [[data-density=compact]_&]:gap-2.5';
  const actionButton = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-55';
  const solidButton = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-action px-3 text-xs font-medium text-action-contrast disabled:cursor-not-allowed disabled:opacity-55';
  const upstreamKeys: UpstreamKey[] = ['server_retry_max_attempts', 'server_retry_delay_first_ms', 'server_retry_delay_second_ms', 'continuity_replay_bytes_per_run_mib', 'continuity_replay_bytes_total_mib'];
  const upstreamFields = () => store.upstreamFields.filter((item) => upstreamKeys.includes(item.key));
  createEffect(() => store.setRefreshToken(props.refreshToken ?? 0));
  onMount(() => store.mount());
  onCleanup(() => store.dispose());

  const sectionHeader = (title: string, description: string) => <header class="mb-4"><h2 class="m-0 text-base font-semibold text-ink">{title}</h2><p class="mt-1 text-body text-muted">{description}</p></header>;

  const numericField = (item: CoreNumericField) => <label class={field} for={item.id}>
    <span>{props.tr(item.labelKey)} *</span>
    <input id={item.id} class={input} type="number" min={item.min} max={item.max} step="1" value={store.draft[item.key]} disabled={store.busy !== ''} onInput={(event) => { store.draft[item.key] = Number(event.currentTarget.value); }} />
    <Show when={item.hintKey}><small class="text-caption leading-[1.45]">{props.tr(item.hintKey!)}</small></Show>
  </label>;

  return <>
    <Show when={store.busy === 'loading' && store.snapshot === null}>
      <p class="m-0 text-xs text-muted" role="status">{props.tr('Loading operational settings…')}</p>
    </Show>
    <Show when={store.errorMessage && store.snapshot === null}>
      <div class="notice-fail" role="alert"><p class="m-0">{store.errorMessage}</p><button class={actionButton} type="button" onClick={store.load}>{props.tr('Retry')}</button></div>
    </Show>
    <Show when={store.snapshot}>
      <form class="grid gap-4.5" onSubmit={store.save}>
        <section class={panel}>
          {sectionHeader(props.tr('Timeouts & circuit breaker'), props.tr('Connection timeouts, request handling and automatic provider circuit breaking.'))}
          <div class={fieldRow}>
            <For each={store.coreTimeoutFields}>{numericField}</For>
            <div class={`col-span-full ${field}`}><span>{props.tr('Circuit breaker')}</span><label class="inline-flex items-center gap-2"><input class="size-4 accent-ink" type="checkbox" checked={store.draft.circuit_breaker_enabled} disabled={store.busy !== ''} onChange={(event) => { store.draft.circuit_breaker_enabled = event.currentTarget.checked; }} /><span>{props.tr('Enable automatic circuit breaker')}</span></label></div>
            <For each={store.coreLimitFields.slice(0, 2)}>{numericField}</For>
          </div>
        </section>

        <section class={panel}>
          {sectionHeader(props.tr('Gateway & admin limits'), props.tr('Concurrent requests and admin API throttling.'))}
          <div class={fieldRow}><For each={store.coreLimitFields.slice(2, 6)}>{numericField}</For></div>
        </section>

        <section class={panel}>
          {sectionHeader(props.tr('Gateway key token bucket'), props.tr('Per-key rate limiting for gateway credentials.'))}
          <div class={fieldRow}><For each={store.coreLimitFields.slice(6, 9)}>{numericField}</For></div>
        </section>

        <section class={panel}>
          {sectionHeader(props.tr('Retries & stream replay'), props.tr('Server retry attempts and stream replay buffers.'))}
          <div class={fieldRow}>
            <For each={upstreamFields()}>{(item) => <label class={field}><span>{props.tr(item.label)} *</span><input class={input} type="number" min={item.min} max={item.max} step="1" value={store.draft.upstream[item.key]} disabled={store.busy !== ''} onInput={(event) => store.updateUpstream(item.key, event)} /></label>}</For>
          </div>
        </section>

        <Show when={store.errorMessage}><div class="notice-fail" role="alert"><p class="m-0">{store.errorMessage}</p><Show when={store.reloadConflict}><button class={actionButton} type="button" onClick={store.reloadLatest}>{props.tr('Reload latest settings')}</button></Show></div></Show>
        <Show when={store.successMessage}><div class="rounded-lg border border-ok/30 bg-ok/10 p-3 text-xs text-ok" role="status">{store.successMessage}</div></Show>
        <div class="sticky bottom-3 z-[6] flex flex-wrap items-center gap-2.5 rounded-[var(--radius)] border border-rule bg-surface px-3.5 py-3" hidden={!store.hasChanges}>
          <span class="inline-flex items-center gap-1.5 text-xs text-warn"><span class="size-1.5 rounded-full bg-warn" />{props.tr('Unsaved changes')}</span><span class="flex-1" />
          <button class={actionButton} type="button" onClick={store.resetToEnvironment} disabled={!store.snapshot?.overridden}>{props.tr('Reset to default')}</button>
          <button class={solidButton} type="submit" disabled={store.busy !== '' || !store.draftIsValid}><Show when={store.busy === 'saving'}><LoaderCircle size={14} class="animate-spin" /></Show>{props.tr('Save changes')}</button>
        </div>
      </form>
    </Show>

    <Dialog copy={{ title: props.tr('Confirm unlimited gateway concurrency'), closeLabel: props.tr('Close dialog') }} open={store.unlimitedWarningOpen} actions={{ onClose: () => { store.unlimitedWarningOpen = false; } }}>
      <div class="grid gap-3.5 p-5 pt-4"><div class="rounded-lg bg-surface-sunken px-2.5 py-2 text-[12.5px] text-muted" role="alert">{props.tr('Unlimited gateway concurrency removes the process-wide cap.')}</div><div class="action-row"><button class={actionButton} type="button" onClick={() => { store.unlimitedWarningOpen = false; }}>{props.tr('Cancel')}</button><button class={solidButton} type="button" onClick={store.confirmUnlimited}>{props.tr('Apply unlimited gateway concurrency')}</button></div></div>
    </Dialog>
  </>;
}
