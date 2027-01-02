import SelectOptions from '../../../components/ui/SelectOptions';
import { For, Show } from 'solid-js';
import { LoaderCircle, RefreshCw, Save, X } from 'lucide-solid';
import { compactTextButton } from '../../../components/ui/button-classes';
import {
parseUpstreamProviders, type OpenRouterFallbackChoice
} from './openrouter-routing';
import { createProviderOpenRouterRoutingStore, type ProviderOpenRouterRoutingSolidProps } from './provider-open-router-routing.store';

const compactButton = `${compactTextButton} gap-[7px] text-caption`;

const tableHead = 'eyebrow border-b border-rule px-3 py-2 text-left';

const tableCell = 'border-b border-rule px-3 py-2 align-middle text-xs';

export default function ProviderOpenRouterRoutingSolid(props: ProviderOpenRouterRoutingSolidProps) {
  const {
    models,
    pageCursors,
    nextCursor,
    loadState,
    errorMessage,
    statusMessage,
    rowError,
    savingModel,
    isOpenRouter,
    fallbackOptions,
    draftFor,
    changeDraft,
    isDirty,
    loadPage,
    save,
    nextPage,
    previousPage,
  } = createProviderOpenRouterRoutingStore(props);

  return (
    <Show when={isOpenRouter()}>
      <section class="grid min-w-0 gap-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <h3 class="text-sm font-semibold text-ink">{props.tr('OpenRouter routing')}</h3>
            <p class="mt-0.5 text-xs leading-normal text-muted">{props.tr('Limit which upstream providers serve each model and whether OpenRouter may fall back to others. Empty values leave OpenRouter in control.')}</p>
          </div>
          <button class={compactButton} type="button" disabled={loadState() === 'loading' || Boolean(savingModel())} onClick={() => void loadPage(pageCursors()[pageCursors().length - 1] ?? null)}>
            <RefreshCw size={14} aria-hidden="true" />{props.tr('Refresh routes')}
          </button>
        </div>
        <Show when={errorMessage()}><div class="flex flex-wrap items-center gap-2 rounded-lg border border-fail/35 bg-fail/10 px-3 py-2 text-xs text-fail" role="alert">{errorMessage()}</div></Show>
        <Show when={statusMessage()}><p class="text-xs text-ok" role="status">{statusMessage()}</p></Show>
        <Show when={rowError()}><p class="text-xs text-fail" role="alert">{rowError()}</p></Show>
        <Show when={loadState() === 'loading' && models().length === 0}><div class="flex items-center gap-2 text-xs text-muted"><LoaderCircle size={15} class="animate-spin" aria-hidden="true" />{props.tr('Loading routes…')}</div></Show>
        <Show when={loadState() === 'ready' && models().length === 0}><div class="rounded-lg border border-dashed border-rule-strong bg-surface-sunken p-4 text-center text-xs text-muted">{props.tr('No saved models are available for OpenRouter routing.')}</div></Show>
        <Show when={models().length > 0}>
          <div class="overflow-x-auto rounded-lg border border-rule" role="region" aria-label={props.tr('OpenRouter routing')}>
            <table class="w-full min-w-170 border-collapse text-xs">
              <thead><tr><th class={tableHead}>{props.tr('Model')}</th><th class={tableHead}>{props.tr('Upstream providers')}</th><th class={tableHead}>{props.tr('Fallbacks')}</th><th class={tableHead}>{props.tr('Actions')}</th></tr></thead>
              <tbody><For each={models()}>{(entry) => {
                const draft = () => draftFor(entry);
                const slug = () => entry.model.replace(/[^a-zA-Z0-9_-]/g, '-');
                return <tr>
                  <td class={tableCell}><code class="font-mono text-caption text-ink">{entry.model}</code></td>
                  <td class={tableCell}>
                    <input
                      id={`openrouter-only-${slug()}`}
                      class="w-full min-w-56 rounded-control border border-rule bg-surface px-2 py-1 text-xs text-ink"
                      type="text"
                      aria-label={props.tr('Upstream providers for {model}', { model: entry.model })}
                      placeholder={props.tr('For example deepinfra/fp4, together')}
                      value={draft().only}
                      disabled={Boolean(savingModel())}
                      onInput={(event) => changeDraft(entry, { only: event.currentTarget.value })}
                    />
                  </td>
                  <td class={tableCell}>
                    <SelectOptions id={`openrouter-fallback-${slug()}`} class="w-full" display={{ ariaLabel: props.tr('Fallbacks for {model}', { model: entry.model }), disabled: Boolean(savingModel()) }} value={draft().fallback} items={fallbackOptions()} onValueChange={(next) => changeDraft(entry, { fallback: next as OpenRouterFallbackChoice })} />
                  </td>
                  <td class={`${tableCell} whitespace-nowrap`}>
                    <div class="flex flex-wrap justify-end gap-1">
                      <button class={compactButton} type="button" disabled={!isDirty(entry) || Boolean(savingModel())} onClick={() => void save(entry, parseUpstreamProviders(draft().only), draft().fallback)}><Save size={14} aria-hidden="true" />{props.tr('Save routing')}</button>
                      <Show when={entry.openrouter_only?.length || entry.openrouter_allow_fallbacks !== null && entry.openrouter_allow_fallbacks !== undefined}>
                        <button class={compactButton} type="button" disabled={Boolean(savingModel())} title={props.tr('Clear routing')} onClick={() => void save(entry, [], 'default')}><X size={14} aria-hidden="true" />{props.tr('Clear routing')}</button>
                      </Show>
                    </div>
                  </td>
                </tr>;
              }}</For></tbody>
            </table>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <button class={compactButton} type="button" disabled={Boolean(savingModel()) || pageCursors().length <= 1 || loadState() === 'loading'} onClick={() => void previousPage()}>{props.tr('Previous')}</button>
            <span>{pageCursors().length}</span>
            <button class={compactButton} type="button" disabled={Boolean(savingModel()) || !nextCursor() || loadState() === 'loading'} onClick={() => void nextPage()}>{props.tr('Next')}</button>
          </div>
        </Show>
      </section>
    </Show>
  );
}
