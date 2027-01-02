import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import { labelProtocol } from '../../../lib/format/labels';
import type { Translate } from '../../../lib/format';
import type { Provider, ProviderModelRoutingEntry, UpstreamProtocol } from '../../../lib/types';

const ROUTING_PAGE_SIZE = 50;

const KNOWN_UPSTREAM_PROTOCOLS: UpstreamProtocol[] = ['chat_completions', 'responses', 'messages', 'google_generate_content'];

export interface ProviderModelRoutingSolidProps {
  provider: Provider;
  tr: Translate;
}

export function createProviderModelRoutingStore(props: ProviderModelRoutingSolidProps) {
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

  return {
    models,
    pageCursors,
    nextCursor,
    routingState,
    errorMessage,
    statusMessage,
    rowError,
    savingModel,
    supportsModelRouting,
    selectorOptions,
    draftFor,
    changeDraft,
    isSupportedProtocol,
    isDirty,
    saveOverride,
    retry,
    nextPage,
    previousPage,
  };
}
