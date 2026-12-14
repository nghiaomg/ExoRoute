import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import { labelProtocol } from '../../lib/labels';
import type { Translate } from '../../lib/format';
import type { Provider, ProviderModelRoutingEntry, UpstreamProtocol } from '../../lib/types';

const ROUTING_PAGE_SIZE = 50;
const KNOWN_UPSTREAM_PROTOCOLS: UpstreamProtocol[] = ['chat_completions', 'responses', 'messages', 'google_generate_content'];

export function createModelRoutingStore(getTr: () => Translate, getProvider: () => Provider) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const provider = (): Provider => getProvider();
    let models = $state<ProviderModelRoutingEntry[]>([]);
    let supportedProtocols = $state<UpstreamProtocol[]>([]);
    let draftProtocols = $state<Record<string, string>>({});
    let pageCursors = $state<Array<string | null>>([null]);
    let nextCursor = $state<string | null>(null);
    let routingState = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
    let errorMessage = $state('');
    let statusMessage = $state('');
    let rowError = $state('');
    let savingModel = $state('');
    let generation = 0;
    let saveSequence = 0;
    let loadedProviderId = '';
    let controller: AbortController | undefined;

    // Adapters that route per model (OpenCode Go/Zen among them) own a default
    // mapping, but a model the mapping does not know cannot be sent anywhere:
    // the gateway refuses the request and asks for this override. The panel must
    // therefore stay available for every adapter that routes per model.
    const supportsModelRouting = $derived(provider()?.capabilities?.model_protocol_routing === true);
    const selectorOptions = $derived([
      { label: translate('Use default mapping'), value: '' },
      ...supportedProtocols.map((protocol) => ({ label: labelProtocol(protocol, tr), value: protocol })),
    ]);

    function isCurrentRequest(requestGeneration: number, providerId: string): boolean {
      return requestGeneration === generation && provider().id === providerId && supportsModelRouting;
    }

    function allowedProtocols(values: UpstreamProtocol[] | undefined): UpstreamProtocol[] {
      return [...new Set((values ?? []).filter((value): value is UpstreamProtocol =>
        KNOWN_UPSTREAM_PROTOCOLS.includes(value),
      ))];
    }

    async function loadPage(cursor: string | null): Promise<void> {
      const providerId = provider().id;
      const requestGeneration = ++generation;
      controller?.abort();
      const requestController = new AbortController();
      controller = requestController;
      routingState = 'loading';
      errorMessage = '';
      statusMessage = '';
      rowError = '';
      try {
        const page = await providerApi.providerModelRouting(providerId, {
          cursor: cursor ?? undefined,
          limit: ROUTING_PAGE_SIZE,
          signal: requestController.signal,
        });
        if (controller !== requestController || !isCurrentRequest(requestGeneration, providerId)) return;
        models = page.models.slice(0, ROUTING_PAGE_SIZE);
        nextCursor = page.next_cursor ?? null;
        supportedProtocols = allowedProtocols(
          page.supported_protocols ?? provider().capabilities?.supported_upstream_protocols,
        );
        draftProtocols = Object.fromEntries(models.map((entry) => [entry.model, entry.override_protocol ?? '']));
        routingState = 'ready';
      } catch (error) {
        if (controller !== requestController || !isCurrentRequest(requestGeneration, providerId)) return;
        routingState = 'error';
        errorMessage = localizedError(error, 'Could not load model routing.', tr);
      } finally {
        if (controller === requestController) controller = undefined;
      }
    }

    function draftFor(entry: ProviderModelRoutingEntry): string {
      return Object.prototype.hasOwnProperty.call(draftProtocols, entry.model)
        ? draftProtocols[entry.model]
        : entry.override_protocol ?? '';
    }

    function changeDraft(model: string, protocol: string): void {
      draftProtocols = { ...draftProtocols, [model]: protocol };
      statusMessage = '';
      rowError = '';
    }

    function isSupportedProtocol(value: string): value is UpstreamProtocol {
      return supportedProtocols.includes(value as UpstreamProtocol);
    }

    function isDirty(entry: ProviderModelRoutingEntry): boolean {
      return draftFor(entry) !== (entry.override_protocol ?? '');
    }

    async function saveOverride(entry: ProviderModelRoutingEntry, protocol: UpstreamProtocol | null): Promise<void> {
      if (savingModel || (protocol !== null && !isSupportedProtocol(protocol))) return;
      const providerId = provider().id;
      const requestGeneration = generation;
      const requestSequence = ++saveSequence;
      savingModel = entry.model;
      rowError = '';
      statusMessage = '';
      try {
        await providerApi.updateProviderModelRouting(providerId, entry.model, protocol);
        if (!isCurrentRequest(requestGeneration, providerId)) return;
        const successMessage = protocol === null ? translate('Protocol override cleared.') : translate('Protocol override saved.');
        const reloadGeneration = generation + 1;
        await loadPage(pageCursors[pageCursors.length - 1] ?? null);
        if (isCurrentRequest(reloadGeneration, providerId)) statusMessage = successMessage;
      } catch (error) {
        if (!isCurrentRequest(requestGeneration, providerId)) return;
        rowError = localizedError(error, 'Could not update model routing.', tr);
      } finally {
        if (requestSequence === saveSequence) savingModel = '';
      }
    }

    async function retry(): Promise<void> {
      await loadPage(pageCursors[pageCursors.length - 1] ?? null);
    }

    async function nextPage(): Promise<void> {
      if (!nextCursor || routingState === 'loading' || savingModel) return;
      const cursor = nextCursor;
      pageCursors = [...pageCursors, cursor];
      await loadPage(cursor);
    }

    async function previousPage(): Promise<void> {
      if (pageCursors.length <= 1 || routingState === 'loading' || savingModel) return;
      const previous = pageCursors[pageCursors.length - 2] ?? null;
      pageCursors = pageCursors.slice(0, -1);
      await loadPage(previous);
    }
  function syncProvider(): void { if (supportsModelRouting && loadedProviderId !== provider().id) { loadedProviderId = provider().id; pageCursors = [null]; models = []; draftProtocols = {}; supportedProtocols = provider().capabilities?.supported_upstream_protocols ?? []; statusMessage = ''; rowError = ''; savingModel = ''; saveSequence += 1; void loadPage(null); } else if (!supportsModelRouting && loadedProviderId) { generation += 1; controller?.abort(); controller = undefined; loadedProviderId = ''; models = []; draftProtocols = {}; supportedProtocols = []; routingState = 'idle'; savingModel = ''; saveSequence += 1; } }
  function mount() { syncProvider(); return () => dispose(); }
  function dispose() { generation += 1; saveSequence += 1; controller?.abort(); }
  return { mount, dispose, syncProvider, loadPage, draftFor, changeDraft, isSupportedProtocol, isDirty, saveOverride, retry, nextPage, previousPage, allowedProtocols, get models() { return models; }, set models(value: typeof models) { models = value; }, get supportedProtocols() { return supportedProtocols; }, set supportedProtocols(value: typeof supportedProtocols) { supportedProtocols = value; }, get draftProtocols() { return draftProtocols; }, set draftProtocols(value: typeof draftProtocols) { draftProtocols = value; }, get pageCursors() { return pageCursors; }, set pageCursors(value: typeof pageCursors) { pageCursors = value; }, get nextCursor() { return nextCursor; }, set nextCursor(value: typeof nextCursor) { nextCursor = value; }, get routingState() { return routingState; }, set routingState(value: typeof routingState) { routingState = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get statusMessage() { return statusMessage; }, set statusMessage(value: typeof statusMessage) { statusMessage = value; }, get rowError() { return rowError; }, set rowError(value: typeof rowError) { rowError = value; }, get savingModel() { return savingModel; }, set savingModel(value: typeof savingModel) { savingModel = value; }, get supportsModelRouting() { return supportsModelRouting; }, get selectorOptions() { return selectorOptions; } };
}

export type ModelRoutingStore = ReturnType<typeof createModelRoutingStore>;
