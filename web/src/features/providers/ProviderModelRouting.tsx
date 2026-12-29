import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { ChevronDown, LoaderCircle, RefreshCw, Save, X } from 'lucide-solid';
import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import { labelProtocol } from '../../lib/labels';
import type { Translate } from '../../lib/format';
import type { Provider, ProviderModelRoutingEntry, UpstreamProtocol } from '../../lib/types';

const ROUTING_PAGE_SIZE = 50;
const KNOWN_UPSTREAM_PROTOCOLS: UpstreamProtocol[] = ['chat_completions', 'responses', 'messages', 'google_generate_content'];
const compactButton = 'inline-flex items-center justify-center gap-[7px] min-h-(--control-height-compact) px-2 py-0 rounded-(--radius-sm) border border-transparent bg-transparent font-medium text-caption leading-none no-underline text-ink cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] [&:hover:not(:disabled)]:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:flex-none';
const tableHead = 'eyebrow border-b border-rule px-3 py-2 text-left';
const tableCell = 'border-b border-rule px-3 py-2 align-middle text-xs';
const selectClass = 'box-border min-h-[var(--control-height)] w-full cursor-pointer appearance-none rounded-control border border-rule bg-surface-sunken py-1.5 ps-3 pe-9 text-sm text-ink transition-[border-color,outline-color] duration-150 hover:border-text-dim focus:border-accent-text focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-55';

export interface ProviderModelRoutingSolidProps {
  provider: Provider;
  tr: Translate;
}

export default function ProviderModelRoutingSolid(props: ProviderModelRoutingSolidProps) {
  const [models, setModels] = createSignal<ProviderModelRoutingEntry[]>([]);
  const [supportedProtocols, setSupportedProtocols] = createSignal<UpstreamProtocol[]>([]);
  const [draftProtocols, setDraftProtocols] = createSignal<Record<string, string>>({});
  const [pageCursors, setPageCursors] = createSignal<Array<string | null>>([null]);
  const [nextCursor, setNextCursor] = createSignal<string | null>(null);
  const [routingState, setRoutingState] = createSignal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = createSignal('');
  const [statusMessage, setStatusMessage] = createSignal('');
  const [rowError, setRowError] = createSignal('');
  const [savingModel, setSavingModel] = createSignal('');
  let generation = 0;
  let saveSequence = 0;
  let loadedProviderId = '';
  let controller: AbortController | undefined;

  const supportsModelRouting = createMemo(() => props.provider.capabilities?.model_protocol_routing === true);
  const selectorOptions = createMemo(() => [
    { label: props.tr('Use default mapping'), value: '' },
    ...supportedProtocols().map((protocol) => ({ label: labelProtocol(protocol, props.tr), value: protocol })),
  ]);

  onCleanup(() => { generation += 1; saveSequence += 1; controller?.abort(); });

  function isCurrentRequest(requestGeneration: number, providerId: string): boolean {
    return requestGeneration === generation && props.provider.id === providerId && supportsModelRouting();
  }

  function allowedProtocols(values: UpstreamProtocol[] | undefined): UpstreamProtocol[] {
    return [...new Set((values ?? []).filter((value): value is UpstreamProtocol => KNOWN_UPSTREAM_PROTOCOLS.includes(value)))];
  }

  async function loadPage(cursor: string | null): Promise<void> {
    const providerId = props.provider.id;
    const requestGeneration = ++generation;
    controller?.abort();
    const requestController = new AbortController();
    controller = requestController;
    setRoutingState('loading');
    setErrorMessage('');
    setStatusMessage('');
    setRowError('');
    try {
      const page = await providerApi.providerModelRouting(providerId, { cursor: cursor ?? undefined, limit: ROUTING_PAGE_SIZE, signal: requestController.signal });
      if (controller !== requestController || !isCurrentRequest(requestGeneration, providerId)) return;
      const rows = page.models.slice(0, ROUTING_PAGE_SIZE);
      setModels(rows);
      setNextCursor(page.next_cursor ?? null);
      setSupportedProtocols(allowedProtocols(page.supported_protocols ?? props.provider.capabilities?.supported_upstream_protocols));
      setDraftProtocols(Object.fromEntries(rows.map((entry) => [entry.model, entry.override_protocol ?? ''])));
      setRoutingState('ready');
    } catch (error) {
      if (controller !== requestController || !isCurrentRequest(requestGeneration, providerId)) return;
      setRoutingState('error');
      setErrorMessage(localizedError(error, 'Could not load model routing.', props.tr));
    } finally {
      if (controller === requestController) controller = undefined;
    }
  }

  function draftFor(entry: ProviderModelRoutingEntry): string {
    return Object.prototype.hasOwnProperty.call(draftProtocols(), entry.model) ? draftProtocols()[entry.model] : entry.override_protocol ?? '';
  }

  function changeDraft(model: string, protocol: string): void {
    setDraftProtocols((current) => ({ ...current, [model]: protocol }));
    setStatusMessage('');
    setRowError('');
  }

  function isSupportedProtocol(value: string): value is UpstreamProtocol {
    return supportedProtocols().includes(value as UpstreamProtocol);
  }

  function isDirty(entry: ProviderModelRoutingEntry): boolean {
    return draftFor(entry) !== (entry.override_protocol ?? '');
  }

  async function saveOverride(entry: ProviderModelRoutingEntry, protocol: UpstreamProtocol | null): Promise<void> {
    if (savingModel() || (protocol !== null && !isSupportedProtocol(protocol))) return;
    const providerId = props.provider.id;
    const requestGeneration = generation;
    const requestSequence = ++saveSequence;
    setSavingModel(entry.model);
    setRowError('');
    setStatusMessage('');
    try {
      await providerApi.updateProviderModelRouting(providerId, entry.model, protocol);
      if (!isCurrentRequest(requestGeneration, providerId)) return;
      const successMessage = protocol === null ? props.tr('Protocol override cleared.') : props.tr('Protocol override saved.');
      const reloadGeneration = generation + 1;
      await loadPage(pageCursors()[pageCursors().length - 1] ?? null);
      if (isCurrentRequest(reloadGeneration, providerId)) setStatusMessage(successMessage);
    } catch (error) {
      if (!isCurrentRequest(requestGeneration, providerId)) return;
      setRowError(localizedError(error, 'Could not update model routing.', props.tr));
    } finally {
      if (requestSequence === saveSequence) setSavingModel('');
    }
  }

  async function retry(): Promise<void> {
    await loadPage(pageCursors()[pageCursors().length - 1] ?? null);
  }

  async function nextPage(): Promise<void> {
    const cursor = nextCursor();
    if (!cursor || routingState() === 'loading' || savingModel()) return;
    setPageCursors((current) => [...current, cursor]);
    await loadPage(cursor);
  }

  async function previousPage(): Promise<void> {
    if (pageCursors().length <= 1 || routingState() === 'loading' || savingModel()) return;
    const previous = pageCursors()[pageCursors().length - 2] ?? null;
    setPageCursors((current) => current.slice(0, -1));
    await loadPage(previous);
  }

  createEffect(() => {
    if (supportsModelRouting() && loadedProviderId !== props.provider.id) {
      loadedProviderId = props.provider.id;
      setPageCursors([null]);
      setModels([]);
      setDraftProtocols({});
      setSupportedProtocols(props.provider.capabilities?.supported_upstream_protocols ?? []);
      setStatusMessage('');
      setRowError('');
      setSavingModel('');
      saveSequence += 1;
      void loadPage(null);
    } else if (!supportsModelRouting() && loadedProviderId) {
      generation += 1;
      controller?.abort();
      controller = undefined;
      loadedProviderId = '';
      setModels([]);
      setDraftProtocols({});
      setSupportedProtocols([]);
      setRoutingState('idle');
      setSavingModel('');
      saveSequence += 1;
    }
  });

  return (
    <Show when={supportsModelRouting()}>
      <section class="grid min-w-0 gap-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0"><h3 class="text-sm font-semibold text-ink">{props.tr('Model protocol routing')}</h3><p class="mt-0.5 text-xs leading-normal text-muted">{props.tr('Set a default upstream protocol for each model. Combo target overrides take precedence.')}</p></div>
          <button class={compactButton} type="button" disabled={routingState() === 'loading' || Boolean(savingModel())} onClick={() => void retry()}>{routingState() === 'loading' ? <><LoaderCircle size={13} class="animate-spin" />{props.tr('Loading routes…')}</> : <><RefreshCw size={13} />{props.tr('Refresh routes')}</>}</button>
        </div>
        <Show when={errorMessage()}><div class="flex flex-wrap items-center gap-2 rounded-lg border border-fail/30 bg-fail/10 px-3 py-2 text-xs text-fail" role="alert">{errorMessage()}<button class={compactButton} type="button" onClick={() => void retry()}>{props.tr('Retry loading routes')}</button></div></Show>
        <Show when={statusMessage()}><p class="text-xs text-ok" role="status">{statusMessage()}</p></Show>
        <Show when={rowError()}><p class="text-xs text-fail" role="alert">{rowError()}</p></Show>
        <Show when={routingState() === 'loading' && models().length === 0}><div class="flex items-center gap-2 text-xs text-muted"><LoaderCircle size={15} class="animate-spin" /><span>{props.tr('Loading routes…')}</span></div></Show>
        <Show when={routingState() === 'ready' && models().length === 0}><div class="rounded-lg border border-dashed border-rule-strong bg-surface-sunken p-4 text-center text-xs text-muted">{props.tr('No saved models are available for protocol routing.')}</div></Show>
        <Show when={routingState() === 'ready' && models().length > 0}>
          <div class="overflow-x-auto rounded-lg border border-rule" role="region" aria-label={props.tr('Model protocol routing')}>
            <table class="w-full min-w-170 border-collapse text-xs">
              <thead><tr><th class={tableHead}>{props.tr('Model')}</th><th class={tableHead}>{props.tr('Effective protocol')}</th><th class={tableHead}>{props.tr('Protocol override')}</th><th class={tableHead}>{props.tr('Actions')}</th></tr></thead>
              <tbody><For each={models()}>{(entry) => {
                const draft = () => draftFor(entry);
                const validDraft = () => !draft() || isSupportedProtocol(draft());
                const dirty = () => isDirty(entry);
                return <tr>
                  <td class={tableCell}><code class="font-mono text-caption text-ink">{entry.model}</code></td>
                  <td class={tableCell}>
                    <Show when={entry.routing_configured && entry.effective_upstream_protocol} fallback={<Show when={entry.override_protocol} fallback={<><strong class="block text-xs font-semibold text-warn">{props.tr('Protocol unknown')}</strong><small class="text-micro text-muted">{props.tr('Choose a protocol to enable this model.')}</small></>}><strong class="block text-xs font-semibold text-warn">{labelProtocol(entry.override_protocol ?? '', props.tr)}</strong><small class="text-micro text-muted">{props.tr('Saved override')}</small></Show>}>
                      <strong class="block text-xs font-semibold text-ink">{labelProtocol(entry.effective_upstream_protocol ?? '', props.tr)}</strong><small class="text-micro text-muted">{entry.override_protocol ? props.tr('Saved override') : props.tr('Default model mapping')}</small>
                    </Show>
                  </td>
                  <td class={tableCell}>
                    <div class="grid content-start gap-1.5">
                      <label class="text-xs font-semibold text-ink" for={`provider-routing-${entry.model.replace(/[^a-zA-Z0-9_-]/g, '-')}`}>{props.tr('Protocol override for {model}', { model: entry.model })}</label>
                      <div class="relative flex w-full items-center">
                        <select id={`provider-routing-${entry.model.replace(/[^a-zA-Z0-9_-]/g, '-')}`} class={selectClass} aria-label={props.tr('Protocol override for {model}', { model: entry.model })} value={draft()} disabled={Boolean(savingModel())} onChange={(event) => changeDraft(entry.model, event.currentTarget.value)}>
                          <For each={selectorOptions()}>{(option) => <option value={option.value}>{option.label}</option>}</For>
                        </select>
                        <ChevronDown size={14} class="pointer-events-none absolute right-2.5 text-muted" aria-hidden="true" />
                      </div>
                    </div>
                    <Show when={entry.override_protocol && !isSupportedProtocol(entry.override_protocol)}><small class="mt-1 block text-micro text-warn">{props.tr('The saved protocol is no longer supported. Choose a supported value or clear the override.')}</small></Show>
                  </td>
                  <td class={`${tableCell} whitespace-nowrap`}>
                    <div class="flex flex-wrap justify-end gap-1">
                      <button class={compactButton} type="button" disabled={!dirty() || !validDraft() || Boolean(savingModel())} onClick={() => void saveOverride(entry, draft() ? draft() as UpstreamProtocol : null)}>{savingModel() === entry.model ? <LoaderCircle size={12} class="animate-spin" /> : <Save size={12} />}{props.tr('Save')}</button>
                      <Show when={entry.override_protocol}><button class={compactButton} type="button" disabled={Boolean(savingModel())} title={props.tr('Clear override')} onClick={() => void saveOverride(entry, null)}><X size={12} />{props.tr('Clear override')}</button></Show>
                    </div>
                  </td>
                </tr>;
              }}</For></tbody>
            </table>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted"><button class={compactButton} type="button" disabled={Boolean(savingModel()) || pageCursors().length <= 1} onClick={() => void previousPage()}>{props.tr('Previous')}</button><span>{props.tr('Page {current}', { current: pageCursors().length })}</span><button class={compactButton} type="button" disabled={Boolean(savingModel()) || !nextCursor()} onClick={() => void nextPage()}>{props.tr('Next')}</button></div>
        </Show>
      </section>
    </Show>
  );
}
