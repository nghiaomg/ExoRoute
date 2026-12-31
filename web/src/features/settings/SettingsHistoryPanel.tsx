import { For, Show, onMount } from 'solid-js';
import type { Translate } from '../../lib/format';
import type { SettingsAuditEntry } from '../../lib/types';
import { createSettingsHistoryStore } from './settings-history.store';

export interface SettingsHistoryPanelProps {
  tr: Translate;
}

const SCOPE_LABELS: Record<SettingsAuditEntry['scope'], string> = {
  operational: 'Operational settings',
  output_styles: 'Output styles',
  gateway_resource_limits: 'Resource limits',
};

const ACTION_LABELS: Record<SettingsAuditEntry['action'], string> = {
  save: 'Saved',
  reset: 'Reset to defaults',
};

export default function SettingsHistoryPanel(props: SettingsHistoryPanelProps) {
  const store = createSettingsHistoryStore(() => props.tr);
  onMount(() => { void store.load(); });
  const panel = 'rounded-[var(--radius)] border border-rule bg-surface p-5 [[data-density=compact]_&]:p-4';
  const button = 'inline-flex min-h-8 items-center justify-center rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-50';

  return <section class={`${panel} grid gap-4`} aria-labelledby="settings-history-title">
    <header class="grid gap-1">
      <h2 id="settings-history-title" class="m-0 text-base font-semibold text-ink">{props.tr('Change history')}</h2>
      <p class="m-0 text-sm text-muted">{props.tr('Changes to operational settings, output styles and resource limits, newest first. Times are UTC.')}</p>
    </header>
    <Show when={store.error()}>
      <div class="notice-fail" role="alert">{store.error()}</div>
    </Show>
    <Show when={store.loading()}>
      <p class="m-0 text-xs text-muted" role="status">{props.tr('Loading…')}</p>
    </Show>
    <Show when={!store.loading() && !store.error() && store.entries().length === 0}>
      <p class="m-0 text-sm text-muted">{props.tr('No changes have been recorded yet.')}</p>
    </Show>
    <For each={store.entries()}>{(entry) => <article class="grid gap-2 border-t border-rule pt-3">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="m-0 text-sm font-semibold text-ink">{props.tr(SCOPE_LABELS[entry.scope])}</h3>
        <p class="m-0 text-xs text-muted">
          <time dateTime={entry.at}>{entry.at}</time>
          {` · ${props.tr(ACTION_LABELS[entry.action])}`}
          {entry.revision === null ? '' : ` · ${props.tr('Revision {revision}', { revision: entry.revision })}`}
        </p>
      </div>
      <table class="w-full border-collapse text-xs">
        <thead>
          <tr class="text-left text-muted">
            <th class="py-1 pr-3 font-medium">{props.tr('Field')}</th>
            <th class="py-1 pr-3 font-medium">{props.tr('Before')}</th>
            <th class="py-1 font-medium">{props.tr('After')}</th>
          </tr>
        </thead>
        <tbody>
          <For each={entry.changes}>{(change) => <tr class="border-t border-rule">
            <td class="py-1 pr-3 font-mono text-ink">{change.field}</td>
            <td class="py-1 pr-3 break-all text-muted">{change.before ?? '—'}</td>
            <td class="py-1 break-all text-ink">{change.after ?? '—'}</td>
          </tr>}</For>
        </tbody>
      </table>
    </article>}</For>
    <Show when={store.nextBefore() !== null}>
      <div>
        <button class={button} type="button" disabled={store.loadingMore()} onClick={() => void store.loadMore()}>{props.tr('Load more')}</button>
      </div>
    </Show>
  </section>;
}
