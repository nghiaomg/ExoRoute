import { For, Show } from 'solid-js';
import { Check, Copy, LoaderCircle, Search, Timer, Trash2, X, Zap } from 'lucide-solid';
import CheckboxSolid from '../../../components/ui/Checkbox';
import { modelLogoSrc } from '../../../lib/catalog/model-logo';
import ProviderModelTestToast from './ProviderModelTestToast';
import { dangerIconClass, compactTextButton } from '../../../components/ui/button-classes';
import { createProviderModelTestsStore, type ProviderModelTestsSolidProps } from './provider-model-tests.store';

const iconButton = 'inline-grid size-6.5 shrink-0 place-items-center rounded-md border border-rule bg-surface p-0 text-muted transition-colors hover:border-rule-strong hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

const compactButton = `${compactTextButton} gap-[7px] text-caption`;

const chip = 'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-micro';

const cardBase = 'grid min-w-0 grid-rows-[auto_1fr_auto] gap-3 rounded-lg border p-3 transition-colors';

const emptyState = 'grid justify-items-center gap-2 rounded-xl border border-dashed border-rule-strong bg-surface-sunken px-4 py-8 text-center';

export default function ProviderModelTestsSolid(props: ProviderModelTestsSolidProps) {
  const {
    modelList,
    manualModelSet,
    modelPrefix,
    query,
    setQuery,
    modelTestStates,
    selectedModelKeys,
    setSelectedModelKeys,
    displayLimit,
    setDisplayLimit,
    toast,
    setToast,
    copiedModelKey,
    deletingModelKey,
    confirmingDeleteKey,
    setListContainer,
    elements,
    filteredModels,
    visibleModels,
    modelTestKey,
    selectedKeysSet,
    selectedVisibleCount,
    allVisibleSelected,
    selectedTestableCount,
    handleScroll,
    toggleModel,
    toggleVisibleModels,
    testModels,
    testSelected,
    handleDeleteClick,
    copyModelId,
    clearSearch,
    highlighted,
  } = createProviderModelTestsStore(props);

  return (
    <>
      <div class="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <label class="flex min-w-0 items-center gap-2 rounded-lg border border-rule bg-surface-sunken px-3 text-muted focus-within:border-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--focus-ring)]">
          <Search size={16} class="shrink-0" />
          <input ref={(element) => { elements.searchInput = element; }} value={query()} onInput={(event) => setQuery(event.currentTarget.value)} class="h-10 min-w-0 flex-1 appearance-none rounded-none border-0 bg-transparent p-0 text-sm text-ink shadow-none outline-none! placeholder:text-muted" placeholder={props.tr('Search saved models')} aria-label={props.tr('Search saved models')} />
        </label>
        <div class="flex min-h-8 flex-wrap items-center gap-2 text-xs text-muted">
          <Show when={query().trim()} fallback={<span>{modelList().length} {props.tr('saved models')}</span>}>
            <span>{filteredModels().length} / {modelList().length} {props.tr('saved models')}</span>
            <button class={iconButton} type="button" aria-label={props.tr('Clear filters')} title={props.tr('Clear filters')} onClick={clearSearch}><X size={14} /></button>
          </Show>
        </div>
      </div>

      <Show when={filteredModels().length > 0} fallback={<section class={emptyState}><span class="grid size-11 place-items-center rounded-full bg-accent/10 text-accent"><Search size={21} /></span><h3 class="m-0 text-sm font-semibold text-ink">{props.tr('No matching models')}</h3><p class="m-0 max-w-sm text-xs leading-normal text-muted">{props.tr('Try a different search, or clear the filter.')}</p></section>}>
        <div class="flex flex-wrap items-center justify-between gap-2 py-1">
          <CheckboxSolid checked={selectedVisibleCount() === 0 ? false : allVisibleSelected() ? true : 'indeterminate'} disabled={deletingModelKey() !== ''} label={props.tr('Select all visible models')} description="" className="text-xs" ariaLabel="" onCheckedChange={(checked) => toggleVisibleModels(checked === true)} />
          <Show when={selectedModelKeys().length > 0}>
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs text-muted">{props.tr('{count} selected', { count: selectedModelKeys().length })}</span>
              <button class={compactButton} type="button" disabled={selectedTestableCount() === 0} onClick={testSelected}><Zap size={13} /><span>{props.tr('Test selected ({count})', { count: selectedModelKeys().length })}</span></button>
              <button class={compactButton} type="button" onClick={() => setSelectedModelKeys([])}>{props.tr('Clear selection')}</button>
            </div>
          </Show>
        </div>
        <div ref={setListContainer} class="@container max-h-140 min-w-0 overflow-auto overscroll-contain p-1" onScroll={handleScroll}>
          <div class="grid grid-cols-1 gap-3 @min-[26rem]:grid-cols-2 @min-[35rem]:grid-cols-3 @min-[42rem]:grid-cols-4">
            <For each={visibleModels()}>{(model) => {
              const key = modelTestKey(model);
              const modelName = () => model.model.split('/').pop() || model.model;
              const logo = () => modelLogoSrc(modelName()) ?? modelLogoSrc(model.model);
              const testState = () => modelTestStates()[key];
              const isConfirming = () => confirmingDeleteKey() === key;
              const isDeleting = () => deletingModelKey() === key;
              const isCopied = () => copiedModelKey() === key;
              const formattedId = () => `${modelPrefix()}/${model.model}`;
              const copyLabel = () => isCopied() ? props.tr('Model ID copied') : props.tr('Copy {format}', { format: formattedId() });
              const deleteLabel = () => isConfirming() ? props.tr('Click again to delete “{model}”', { model: model.model }) : props.tr('Delete model “{model}”', { model: model.model });
              return (
                <article class={`${cardBase} ${selectedKeysSet().has(key) ? 'border-accent bg-accent-tint/40' : 'border-rule bg-surface hover:border-rule-strong'}`}>
                  <div class="flex items-start justify-between gap-2">
                    <CheckboxSolid checked={selectedKeysSet().has(key)} disabled={deletingModelKey() !== ''} label="" description="" className="mt-0.5" ariaLabel={props.tr('Select {model} from {provider}', { model: model.model, provider: props.provider.name })} onCheckedChange={(checked) => toggleModel(model, checked === true)} />
                    <div class="flex flex-wrap items-center justify-end gap-1">
                      <button
                        type="button"
                        class={iconButton}
                        title={copyLabel()}
                        aria-label={copyLabel()}
                        onClick={(event) => { event.stopPropagation(); void copyModelId(model.model, key); }}
                      >
                        {isCopied() ? <Check size={13} class="text-ok" /> : <Copy size={13} />}
                      </button>
                      <button
                        type="button"
                        class={dangerIconClass(iconButton)}
                        classList={{ 'danger-confirm': isConfirming() }}
                        disabled={deletingModelKey() !== '' || testState()?.phase === 'pending'}
                        title={deleteLabel()}
                        aria-label={deleteLabel()}
                        onClick={(event) => { event.stopPropagation(); void handleDeleteClick(model, key); }}
                      >
                        {isDeleting() ? <LoaderCircle size={13} class="animate-spin" /> : isConfirming() ? <Check size={14} /> : <Trash2 size={14} />}
                      </button>
                    </div>
                  </div>
                  <div class="flex min-w-0 items-start gap-2.5">
                    <span class="grid size-9 shrink-0 place-items-center rounded-lg border border-rule bg-surface-sunken text-xs font-semibold text-muted" aria-hidden="true">{logo() ? <img src={logo() ?? undefined} class="size-5 object-contain" alt="" loading="lazy" /> : Array.from(modelName().trim()).slice(0, 2).join('').toUpperCase() || '·'}</span>
                    <div class="grid min-w-0 gap-1">
                      <strong class="truncate text-sm font-semibold text-ink" title={model.model}><For each={highlighted(model.model)}>{(part) => part.match ? <mark class="rounded-[3px] bg-accent/20 px-px font-bold text-accent">{part.text}</mark> : part.text}</For></strong>
                      <code class="break-all font-mono text-micro text-muted" title={formattedId()}>{formattedId()}</code>
                      <Show when={manualModelSet().has(model.model)}><span class="w-fit rounded-full border border-rule bg-surface-sunken px-1.5 py-0.5 text-[10px] text-muted">{props.tr('Manual')}</span></Show>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center gap-2 border-t border-rule pt-2">
                    <button type="button" class={`${compactTextButton} gap-1 text-xs`} disabled={testState()?.phase === 'pending'} onClick={() => void testModels([model])}>
                      {testState()?.phase === 'pending' ? <><LoaderCircle size={12} class="animate-spin" /><span>{props.tr('Testing…')}</span></> : <><Zap size={12} /><span>{props.tr('Test')}</span></>}
                    </button>
                    <Show when={testState()?.phase === 'passed'} fallback={<Show when={testState()?.phase === 'failed'} fallback={<span class="inline-flex items-center gap-1 text-micro text-muted"><i class="size-1.5 rounded-full bg-ok" />{props.tr('Available')}</span>}>
                      <span class={`${chip} border-fail/35 bg-fail/10 text-fail`} title={[testState()?.message ?? '', testState()?.provider_response_body ?? ''].filter(Boolean).join(' · ')}><X size={11} /><span>{testState()?.status != null ? `HTTP ${testState()?.status}` : props.tr('Test failed')}</span></span>
                    </Show>}>
                      <span class={`${chip} border-ok/35 bg-ok/10 text-ok`} title={testState()?.message ?? ''}><Timer size={11} class="latency-icon text-ok" /><span>{testState()?.latency_ms ?? 0}ms</span></span>
                    </Show>
                  </div>
                </article>
              );
            }}</For>
          </div>
          <Show when={displayLimit() < filteredModels().length}>
            <div ref={(element) => { elements.sentinel = element; }} class="flex flex-wrap items-center justify-center gap-2 py-3 text-xs text-muted"><LoaderCircle size={14} class="animate-spin" /><span>{props.tr('Showing {count} of {total} models', { count: visibleModels().length, total: filteredModels().length })}</span><button type="button" class={compactButton} onClick={() => setDisplayLimit(filteredModels().length)}>{props.tr('Show all')}</button></div>
          </Show>
        </div>
      </Show>

      <Show when={toast()} keyed>{(current) => <ProviderModelTestToast toast={current} tr={props.tr} onDismiss={() => setToast(null)} />}</Show>
    </>
  );
}
