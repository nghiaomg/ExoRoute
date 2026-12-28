import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { ChevronsUpDown, X } from 'lucide-solid';
import type { Translate } from '../../lib/format';
import { addableScopeProviders, MAX_VISIBLE_SCOPE_PROVIDERS, parseModelRules, toggleProviderScope } from './scope';

interface ProviderOption { id: string; name: string; }

export interface ApiKeyScopeFieldsProps {
  tr: Translate;
  providers?: ProviderOption[];
  selectedProviderIds: string[];
  onSelectedProviderIdsChange: (value: string[]) => void;
  modelRules: string;
  onModelRulesChange: (value: string) => void;
  budgetUsd: string;
  onBudgetUsdChange: (value: string) => void;
  expiresAt: string;
  onExpiresAtChange: (value: string) => void;
  modelRulesId?: string;
  loadingProviders?: boolean;
  disabled?: boolean;
}

const textField = 'box-border! h-[var(--control-height)] w-full min-w-0 rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink placeholder:text-muted focus:border-accent-text focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';

export default function ApiKeyScopeFields(props: ApiKeyScopeFieldsProps) {
  const [query, setQuery] = createSignal('');
  const [open, setOpen] = createSignal(false);
  const [activeIndex, setActiveIndex] = createSignal(0);
  let containerRef: HTMLDivElement | undefined;
  let inputElement: HTMLInputElement | undefined;
  const providers = () => props.providers ?? [];
  const providersById = createMemo(() => new Map(providers().map((provider) => [provider.id, provider])));
  const addable = createMemo(() => addableScopeProviders(providers(), props.selectedProviderIds, query()));
  const ruleCount = createMemo(() => parseModelRules(props.modelRules).length);

  createEffect(() => setActiveIndex((index) => Math.min(index, Math.max(0, addable().options.length - 1))));
  createEffect(() => {
    if (!open()) return;
    const onDocumentClick = (event: MouseEvent) => {
      if (containerRef && !containerRef.contains(event.target as Node)) setOpen(false);
    };
    const onDocumentKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('click', onDocumentClick, true);
    document.addEventListener('keydown', onDocumentKeydown, true);
    onCleanup(() => {
      document.removeEventListener('click', onDocumentClick, true);
      document.removeEventListener('keydown', onDocumentKeydown, true);
    });
  });

  const providerLabel = (id: string) => providersById().get(id)?.name ?? id;
  const toggleProvider = (id: string, allowed: boolean) => props.onSelectedProviderIdsChange(toggleProviderScope(props.selectedProviderIds, id, allowed));
  const addProvider = (id: string) => {
    if (!id) return;
    setQuery('');
    setOpen(false);
    toggleProvider(id, true);
    inputElement?.focus();
  };
  const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open()) setOpen(true);
      else setActiveIndex((index) => Math.min(index + 1, addable().options.length - 1));
    } else if (event.key === 'ArrowUp' && open()) {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && open()) {
      event.preventDefault();
      const option = addable().options[activeIndex()];
      if (option) addProvider(option.id);
    } else if (event.key === 'Escape' && open()) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  return <div class="grid gap-[10px]">
    <div class="grid min-w-0 gap-1">
      <span class="text-xs font-semibold text-ink">{props.tr('Allowed providers')}</span>
      <p class="m-0 text-xs leading-[1.45] text-muted">{props.selectedProviderIds.length ? props.tr('{count} allowed providers', { count: props.selectedProviderIds.length }) : props.tr('All providers')}</p>
      <Show when={!props.loadingProviders} fallback={<p class="m-0 text-xs text-muted">{props.tr('Loading providers…')}</p>}>
        <Show when={providers().length > 0} fallback={<p class="m-0 text-xs text-muted">{props.tr('No providers configured yet.')}</p>}>
          <Show when={props.selectedProviderIds.length > 0}>
            <ul class="m-0 flex list-none flex-wrap gap-1 p-0">
              <For each={props.selectedProviderIds}>{(providerId) => {
                const known = () => providersById().has(providerId);
                return <li class={`inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--rule)] bg-paper py-1 pe-1 ps-2 ${known() ? '' : 'bg-accent/10'}`}>
                  <span class="overflow-hidden text-ellipsis whitespace-nowrap text-xs font-medium text-ink">{providerLabel(providerId)}</span>
                  <Show when={!known()}><code class="font-mono text-[10px] font-semibold text-accent">{props.tr('Deleted')}</code></Show>
                  <button class="grid size-[19px] shrink-0 place-items-center rounded-full border-0 bg-transparent p-0 text-muted hover:bg-accent/10 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50" type="button" aria-label={props.tr('Remove {name}', { name: providerLabel(providerId) })} title={props.tr('Remove {name}', { name: providerLabel(providerId) })} disabled={props.disabled} onClick={() => toggleProvider(providerId, false)}><X size={12} aria-hidden="true" /></button>
                </li>;
              }}</For>
            </ul>
          </Show>
          <div class="relative grid min-w-0 gap-1" ref={containerRef}>
            <div class="relative flex min-w-0 items-center">
              <input
                ref={inputElement}
                class={`${textField} h-9! pe-8 text-[12.5px]!`}
                type="search"
                placeholder={props.tr('Search providers by name or ID')}
                aria-label={props.tr('Add a provider')}
                autocomplete="off"
                role="combobox"
                aria-expanded={open()}
                aria-haspopup="listbox"
                disabled={props.disabled}
                value={query()}
                onInput={(event) => { setQuery(event.currentTarget.value); setOpen(true); }}
                onClick={() => { if (!props.disabled) setOpen(true); }}
                onKeyDown={handleKeydown}
              />
              <button class="absolute inset-y-0 end-2 grid place-items-center border-0 bg-transparent p-0.5 text-muted hover:text-accent disabled:cursor-not-allowed" type="button" aria-label={props.tr('Search providers by name or ID')} aria-expanded={open()} disabled={props.disabled} tabindex="-1" onClick={() => { setOpen((value) => !value); if (!open()) inputElement?.focus(); }}><ChevronsUpDown size={14} aria-hidden="true" /></button>
            </div>
            <Show when={open()}>
              <div class="absolute inset-x-0 top-full z-[99999] mt-1 max-h-60 overflow-y-auto rounded-xl border border-[var(--rule)] bg-surface p-1 shadow-[var(--shadow)]" role="listbox" aria-label={props.tr('Add a provider')}>
                <For each={addable().options}>{(option, index) => <button type="button" role="option" aria-selected={index() === activeIndex()} class={`flex min-h-8 w-full items-center justify-between gap-1.5 rounded-md border-0 px-2 py-1 text-left text-xs text-ink ${index() === activeIndex() ? 'bg-surface-sunken' : 'bg-transparent hover:bg-surface-sunken'}`} onMouseDown={(event) => event.preventDefault()} onClick={() => addProvider(option.id)} onMouseEnter={() => setActiveIndex(index())}>
                  <span class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">{option.name}</span><span class="max-w-[45%] shrink-0 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-semibold text-muted">{option.id}</span>
                </button>}</For>
                <Show when={addable().options.length === 0}><div class="p-2 text-center text-xs text-muted">{props.tr('No matching providers')}</div></Show>
                <Show when={addable().truncated}><p class="mx-1.5 my-1 text-xs leading-[1.4] text-muted">{props.tr('Showing the first {count} provider matches. Type to narrow results.', { count: MAX_VISIBLE_SCOPE_PROVIDERS })}</p></Show>
              </div>
            </Show>
          </div>
        </Show>
      </Show>
      <p class="m-0 text-xs leading-[1.45] text-muted">{props.tr('Leave empty to allow every provider.')}</p>
    </div>

    <div class="grid min-w-0 gap-1">
      <label class="text-xs font-semibold text-ink" for={props.modelRulesId ?? 'api-key-model-rules'}>{props.tr('Allowed models')}</label>
      <p class="m-0 text-xs leading-[1.45] text-muted">{ruleCount() ? props.tr('{count} model rules', { count: ruleCount() }) : props.tr('All models')}</p>
      <textarea id={props.modelRulesId ?? 'api-key-model-rules'} class="box-border! min-h-[84px] w-full min-w-0 resize-y rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-2 py-1.5 font-mono text-xs text-ink disabled:opacity-55" rows="4" placeholder={'gpt-4*\nclaude-3-5-sonnet'} disabled={props.disabled} value={props.modelRules} onInput={(event) => props.onModelRulesChange(event.currentTarget.value)} />
      <p class="m-0 text-xs leading-[1.45] text-muted">{props.tr('One rule per line. A rule matches a model ID exactly; end it with * to match a prefix, for example gpt-4*.')}</p>
    </div>

    <div class="grid min-w-0 grid-cols-1 gap-2 min-[640px]:grid-cols-2">
      <label class="grid min-w-0 gap-1">
        <span class="text-xs font-semibold text-ink">{props.tr('Monthly budget')}</span>
        <input class={`${textField} tabular-nums`} type="text" inputmode="decimal" placeholder={props.tr('No limit')} disabled={props.disabled} value={props.budgetUsd} onInput={(event) => props.onBudgetUsdChange(event.currentTarget.value)} />
      </label>
      <label class="grid min-w-0 gap-1">
        <span class="text-xs font-semibold text-ink">{props.tr('Expires at')}</span>
        <input class={textField} type="datetime-local" disabled={props.disabled} value={props.expiresAt} onInput={(event) => props.onExpiresAtChange(event.currentTarget.value)} />
      </label>
    </div>
  </div>;
}
