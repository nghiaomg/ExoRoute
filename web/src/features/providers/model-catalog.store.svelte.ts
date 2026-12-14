import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { ModelTestTarget, Provider, ProviderModelImportResult } from '../../lib/types';
import { mergeImportedModels } from '../../lib/provider-model-import';

type CatalogState = 'idle' | 'loading' | 'ready' | 'empty' | 'error';
type ImportState = 'loading' | 'success' | 'empty' | 'unsupported' | 'truncated' | 'error';
interface ImportFeedback { state: ImportState; message: string }

export function createModelCatalogStore(getTr: () => Translate, getProvider: () => Provider, getOpen: () => boolean, onProviderChanged: () => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const provider = (): Provider => getProvider();
  const open = (): boolean => getOpen();
    let models = $state<string[]>([]);
    let manualModels = $state<string[]>([]);
    let catalogState = $state<CatalogState>('idle');
    let catalogError = $state('');
    let importFeedback = $state<ImportFeedback | null>(null);
    let generation = 0;
    let importSequence = 0;
    let loadedProviderId = '';
    let wasOpen = false;
    let manualModelDraft = $state('');
    let manualModelNotice = $state('');
    let manualModelNoticeTone = $state<'success' | 'error'>('success');
    let savingManualModel = $state(false);
    let deletingModel = $state('');

    const modelTargets = $derived(models.map((model): ModelTestTarget => ({ model, provider_id: provider().id })));
    const isOAuthProvider = $derived(provider().capabilities?.oauth_accounts === true);
    const modelPrefix = $derived((provider().model_prefix || provider().id || '').replace(/\/+$/, ''));
    const prefixStrippedDraft = $derived(manualModelDraft.startsWith(modelPrefix + '/') ? manualModelDraft.slice(modelPrefix.length + 1) : manualModelDraft);
    const routedPreview = $derived(prefixStrippedDraft.trim() ? `${modelPrefix}/${prefixStrippedDraft.trim()}` : `${modelPrefix}/`);
    function onManualInput(value: string): void { manualModelDraft = value.startsWith(modelPrefix + '/') ? value.slice(modelPrefix.length + 1) : value; }
    const savedModelCount = $derived(catalogState === 'idle' || catalogState === 'loading' ? provider().model_count || 0 : models.length);

    async function loadCatalog(): Promise<void> {
      const requestGeneration = ++generation;
      catalogState = 'loading';
      catalogError = '';
      try {
        const catalog = await providerApi.providerModels(provider().id);
        if (requestGeneration !== generation) return;
        models = catalog.models;
        manualModels = catalog.manual_models ?? [];
        if (catalog.models.length || !isOAuthProvider) {
          catalogState = catalog.models.length ? 'ready' : 'empty';
          return;
        }

        importFeedback = { state: 'loading', message: translate('Importing models…') };
        const imported: ProviderModelImportResult = await providerApi.importProviderModels(provider().id);
        if (requestGeneration !== generation) return;
        if (!imported.available || imported.models.length === 0) {
          models = [];
          manualModels = [];
          catalogState = 'empty';
          importFeedback = {
            state: imported.available ? 'empty' : 'unsupported',
            message: imported.available
              ? translate('No models were returned by this provider.')
              : translate('This provider does not support model listing.'),
          };
          return;
        }
        models = imported.models;
        manualModels = [];
        catalogState = 'ready';
        importFeedback = {
          state: imported.truncated ? 'truncated' : 'success',
          message: imported.truncated
            ? translate('Imported {count} models. The provider list was truncated.', { count: imported.models.length })
            : translate('Imported {count} models.', { count: imported.models.length }),
        };
        onProviderChanged();
      } catch (error) {
        if (requestGeneration !== generation) return;
        models = [];
        catalogState = 'error';
        importFeedback = { state: 'error', message: localizedError(error, 'Could not import models.', tr) };
        catalogError = localizedError(error, 'Could not load model catalog.', tr);
      }
    }

    async function importModels(): Promise<void> {
      const providerId = provider().id;
      const sequence = ++importSequence;
      const requestGeneration = generation;
      importFeedback = { state: 'loading', message: translate('Importing models…') };
      let previousModels = models;
      let knownManualModels = manualModels;
      try {
        try {
          const catalog = await providerApi.providerModels(providerId);
          previousModels = catalog.models;
          knownManualModels = catalog.manual_models ?? knownManualModels;
          manualModels = knownManualModels;
          models = previousModels;
          catalogState = previousModels.length ? 'ready' : 'empty';
        } catch {
          // Keep the last successful list and continue the import attempt.
        }
        const result = await providerApi.importProviderModels(providerId);
        if (sequence !== importSequence || requestGeneration !== generation) return;
        const nonAuthoritativeCatalog = provider().adapter_id === 'nvidia_nim'
          || provider().capabilities?.model_catalog_authoritative === false;
        const pruned = Array.isArray(result.pruned) ? result.pruned : [];
        const merged = mergeImportedModels({
          available: result.available,
          authoritative: !nonAuthoritativeCatalog,
          importedModels: result.models,
          previousModels,
          manualModels: knownManualModels,
          pruned,
        });
        models = merged.models;
        manualModels = merged.manualModels;
        catalogState = merged.models.length ? 'ready' : 'empty';
        catalogError = '';
        const keptManual = typeof result.manual_kept === 'number' ? result.manual_kept : 0;
        const state: ImportState = !result.available ? 'unsupported' : result.truncated ? 'truncated' : result.models.length ? 'success' : 'empty';
        const message = state === 'unsupported'
          ? translate('This provider does not support model listing.')
          : state === 'truncated'
            ? translate('Imported {count} models. The provider list was truncated.', { count: result.models.length })
            : pruned.length
            ? translate('Imported {count} models. Removed {removed} unsupported saved models: {models}', { count: result.models.length, removed: pruned.length, models: pruned.join(', ') })
            : keptManual > 0
              ? translate('Imported {count} models. Kept {kept} manual models.', { count: result.models.length, kept: keptManual })
              : state === 'empty'
                ? translate('No models were returned by this provider.')
                : translate('Imported {count} models.', { count: result.models.length });
        importFeedback = { state, message };
        onProviderChanged();
      } catch (error) {
        if (sequence !== importSequence || requestGeneration !== generation) return;
        importFeedback = { state: 'error', message: localizedError(error, 'Could not import models.', tr) };
      }
    }

    async function saveManualModel(event: SubmitEvent): Promise<void> {
      event.preventDefault();
      if (savingManualModel) return;
      const model = prefixStrippedDraft.trim();
      if (!model) {
        manualModelNotice = translate('Provider model ID is required.');
        manualModelNoticeTone = 'error';
        return;
      }
      manualModelNotice = '';
      savingManualModel = true;
      try {
        const result = await providerApi.addManualProviderModel(provider().id, model);
        if (!models.includes(result.model)) models = [...models, result.model].sort((left, right) => left.localeCompare(right));
        if (!manualModels.includes(result.model)) manualModels = [...manualModels, result.model].sort((left, right) => left.localeCompare(right));
        catalogState = 'ready';
        manualModelDraft = '';
        manualModelNotice = translate('Model saved.');
        manualModelNoticeTone = 'success';
        onProviderChanged();
      } catch (error) {
        manualModelNotice = localizedError(error, 'Could not save model.', tr);
        manualModelNoticeTone = 'error';
      } finally {
        savingManualModel = false;
      }
    }

    async function deleteModel(model: string): Promise<void> {
      const providerId = provider().id;
      deletingModel = model;
      try {
        await providerApi.deleteProviderModel(providerId, model);
        if (provider().id !== providerId) return;
        models = models.filter((item) => item !== model);
        manualModels = manualModels.filter((item) => item !== model);
        catalogState = models.length ? 'ready' : 'empty';
        importFeedback = null;
        manualModelNotice = translate('Model deleted.');
        manualModelNoticeTone = 'success';
        onProviderChanged();
      } finally {
        deletingModel = '';
      }
    }
  function mount() { syncOpen(); return () => dispose(); }
  function dispose() { generation += 1; importSequence += 1; }
  function syncOpen(): void { const isOpen = open(); const shouldLoad = isOpen && (!wasOpen || loadedProviderId !== provider().id); if (shouldLoad) { wasOpen = true; loadedProviderId = provider().id; importFeedback = null; manualModelDraft = ''; manualModelNotice = ''; manualModelNoticeTone = 'success'; void loadCatalog(); } else if (!isOpen && wasOpen) { wasOpen = false; generation += 1; importSequence += 1; } }
  return { mount, dispose, syncOpen, loadCatalog, importModels, saveManualModel, deleteModel, onManualInput, get models() { return models; }, set models(value: typeof models) { models = value; }, get manualModels() { return manualModels; }, set manualModels(value: typeof manualModels) { manualModels = value; }, get catalogState() { return catalogState; }, set catalogState(value: typeof catalogState) { catalogState = value; }, get catalogError() { return catalogError; }, set catalogError(value: typeof catalogError) { catalogError = value; }, get importFeedback() { return importFeedback; }, set importFeedback(value: typeof importFeedback) { importFeedback = value; }, get manualModelDraft() { return manualModelDraft; }, set manualModelDraft(value: typeof manualModelDraft) { manualModelDraft = value; }, get manualModelNotice() { return manualModelNotice; }, set manualModelNotice(value: typeof manualModelNotice) { manualModelNotice = value; }, get manualModelNoticeTone() { return manualModelNoticeTone; }, set manualModelNoticeTone(value: typeof manualModelNoticeTone) { manualModelNoticeTone = value; }, get savingManualModel() { return savingManualModel; }, set savingManualModel(value: typeof savingManualModel) { savingManualModel = value; }, get deletingModel() { return deletingModel; }, set deletingModel(value: typeof deletingModel) { deletingModel = value; }, get modelTargets() { return modelTargets; }, get isOAuthProvider() { return isOAuthProvider; }, get modelPrefix() { return modelPrefix; }, get prefixStrippedDraft() { return prefixStrippedDraft; }, get routedPreview() { return routedPreview; }, get savedModelCount() { return savedModelCount; } };
}

export type ModelCatalogStore = ReturnType<typeof createModelCatalogStore>;
