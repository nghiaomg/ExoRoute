import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { ModelTestTarget, Provider, ProviderModelImportResult } from '../../../lib/types';
import { mergeImportedModels } from '../../../lib/catalog/provider-model-import';

type CatalogState = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

type ImportState = 'loading' | 'success' | 'empty' | 'unsupported' | 'truncated' | 'error';

interface ImportFeedback { state: ImportState; message: string }

interface FeedbackMessage { message: string; tone: 'success' | 'warning' | 'error'; role: 'alert' | 'status' }

export interface ProviderModelCatalogSolidProps {
  provider: Provider;
  open?: boolean;
  tr: Translate;
  onProviderChanged: () => void;
}

export function createProviderModelCatalogStore(props: ProviderModelCatalogSolidProps) {
  const [models, setModels] = createSignal<string[]>([]);
  const [manualModels, setManualModels] = createSignal<string[]>([]);
  const [catalogState, setCatalogState] = createSignal<CatalogState>('idle');
  const [catalogError, setCatalogError] = createSignal('');
  const [importFeedback, setImportFeedback] = createSignal<ImportFeedback | null>(null);
  const [manualModelDraft, setManualModelDraft] = createSignal('');
  const [manualModelNotice, setManualModelNotice] = createSignal('');
  const [manualModelNoticeTone, setManualModelNoticeTone] = createSignal<'success' | 'error'>('success');
  const [savingManualModel, setSavingManualModel] = createSignal(false);
  const [deletingModel, setDeletingModel] = createSignal('');
  let generation = 0;
  let importSequence = 0;
  let loadedProviderId = '';
  let wasOpen = false;

  const isOAuthProvider = () => props.provider.capabilities?.oauth_accounts === true;
  const modelPrefix = createMemo(() => (props.provider.model_prefix || props.provider.id || '').replace(/\/+$/, ''));
  const prefixStrippedDraft = createMemo(() => manualModelDraft().startsWith(`${modelPrefix()}/`) ? manualModelDraft().slice(modelPrefix().length + 1) : manualModelDraft());
  const modelTargets = createMemo<ModelTestTarget[]>(() => models().map((model) => ({ model, provider_id: props.provider.id })));

  onCleanup(() => { generation += 1; importSequence += 1; });

  async function loadCatalog(): Promise<void> {
    const providerId = props.provider.id;
    const currentGeneration = ++generation;
    setCatalogState('loading');
    setCatalogError('');
    try {
      const catalog = await providerApi.providerModels(providerId);
      if (currentGeneration !== generation) return;
      setModels(catalog.models);
      setManualModels(catalog.manual_models ?? []);
      if (catalog.models.length || !isOAuthProvider()) {
        setCatalogState(catalog.models.length ? 'ready' : 'empty');
        return;
      }

      setImportFeedback({ state: 'loading', message: props.tr('Importing models…') });
      const imported: ProviderModelImportResult = await providerApi.importProviderModels(providerId);
      if (currentGeneration !== generation) return;
      if (!imported.available || imported.models.length === 0) {
        setModels([]);
        setManualModels([]);
        setCatalogState('empty');
        setImportFeedback({
          state: imported.available ? 'empty' : 'unsupported',
          message: imported.available ? props.tr('No models were returned by this provider.') : props.tr('This provider does not support model listing.'),
        });
        return;
      }
      setModels(imported.models);
      setManualModels([]);
      setCatalogState('ready');
      setImportFeedback({
        state: imported.truncated ? 'truncated' : 'success',
        message: imported.truncated ? props.tr('Imported {count} models. The provider list was truncated.', { count: imported.models.length }) : props.tr('Imported {count} models.', { count: imported.models.length }),
      });
      props.onProviderChanged();
    } catch (error) {
      if (currentGeneration !== generation) return;
      setModels([]);
      setCatalogState('error');
      setImportFeedback({ state: 'error', message: localizedError(error, 'Could not import models.', props.tr) });
      setCatalogError(localizedError(error, 'Could not load model catalog.', props.tr));
    }
  }

  createEffect(() => {
    const isOpen = props.open ?? true;
    const providerId = props.provider.id;
    if (isOpen && (!wasOpen || loadedProviderId !== providerId)) {
      wasOpen = true;
      loadedProviderId = providerId;
      setImportFeedback(null);
      setManualModelDraft('');
      setManualModelNotice('');
      setManualModelNoticeTone('success');
      void loadCatalog();
    } else if (!isOpen && wasOpen) {
      wasOpen = false;
      generation += 1;
      importSequence += 1;
    }
  });

  async function importModels(): Promise<void> {
    const providerId = props.provider.id;
    const sequence = ++importSequence;
    const requestGeneration = generation;
    setImportFeedback({ state: 'loading', message: props.tr('Importing models…') });
    let previousModels = models();
    let knownManualModels = manualModels();
    try {
      try {
        const catalog = await providerApi.providerModels(providerId);
        previousModels = catalog.models;
        knownManualModels = catalog.manual_models ?? knownManualModels;
        setManualModels(knownManualModels);
        setModels(previousModels);
        setCatalogState(previousModels.length ? 'ready' : 'empty');
      } catch {
        // Keep the currently rendered catalog if its refresh failed.
      }
      const result = await providerApi.importProviderModels(providerId);
      if (sequence !== importSequence || requestGeneration !== generation) return;
      const nonAuthoritativeCatalog = props.provider.adapter_id === 'nvidia_nim' || props.provider.capabilities?.model_catalog_authoritative === false;
      const pruned = Array.isArray(result.pruned) ? result.pruned : [];
      const merged = mergeImportedModels({ available: result.available, authoritative: !nonAuthoritativeCatalog, importedModels: result.models, previousModels, manualModels: knownManualModels, pruned });
      setModels(merged.models);
      setManualModels(merged.manualModels);
      setCatalogState(merged.models.length ? 'ready' : 'empty');
      setCatalogError('');
      const keptManual = typeof result.manual_kept === 'number' ? result.manual_kept : 0;
      const state: ImportState = !result.available ? 'unsupported' : result.truncated ? 'truncated' : result.models.length ? 'success' : 'empty';
      const message = state === 'unsupported'
        ? props.tr('This provider does not support model listing.')
        : state === 'truncated'
          ? props.tr('Imported {count} models. The provider list was truncated.', { count: result.models.length })
          : pruned.length
            ? props.tr('Imported {count} models. Removed {removed} unsupported saved models: {models}', { count: result.models.length, removed: pruned.length, models: pruned.join(', ') })
            : keptManual > 0
              ? props.tr('Imported {count} models. Kept {kept} manual models.', { count: result.models.length, kept: keptManual })
              : state === 'empty'
                ? props.tr('No models were returned by this provider.')
                : props.tr('Imported {count} models.', { count: result.models.length });
      setImportFeedback({ state, message });
      props.onProviderChanged();
    } catch (error) {
      if (sequence !== importSequence || requestGeneration !== generation) return;
      setImportFeedback({ state: 'error', message: localizedError(error, 'Could not import models.', props.tr) });
    }
  }

  async function saveManualModel(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (savingManualModel()) return;
    const model = prefixStrippedDraft().trim();
    if (!model) {
      setManualModelNotice(props.tr('Provider model ID is required.'));
      setManualModelNoticeTone('error');
      return;
    }
    setManualModelNotice('');
    setSavingManualModel(true);
    try {
      const result = await providerApi.addManualProviderModel(props.provider.id, model);
      if (!models().includes(result.model)) setModels((current) => [...current, result.model].sort((left, right) => left.localeCompare(right)));
      if (!manualModels().includes(result.model)) setManualModels((current) => [...current, result.model].sort((left, right) => left.localeCompare(right)));
      setCatalogState('ready');
      setManualModelDraft('');
      setManualModelNotice(props.tr('Model saved.'));
      setManualModelNoticeTone('success');
      props.onProviderChanged();
    } catch (error) {
      setManualModelNotice(localizedError(error, 'Could not save model.', props.tr));
      setManualModelNoticeTone('error');
    } finally {
      setSavingManualModel(false);
    }
  }

  async function deleteModel(model: string): Promise<void> {
    const providerId = props.provider.id;
    setDeletingModel(model);
    try {
      await providerApi.deleteProviderModel(providerId, model);
      if (props.provider.id !== providerId) return;
      setModels((current) => current.filter((item) => item !== model));
      setManualModels((current) => current.filter((item) => item !== model));
      setCatalogState(models().length ? 'ready' : 'empty');
      setImportFeedback(null);
      setManualModelNotice(props.tr('Model deleted.'));
      setManualModelNoticeTone('success');
      props.onProviderChanged();
    } finally {
      setDeletingModel('');
    }
  }

  const feedbackMessage = (): FeedbackMessage | null => {
    if (manualModelNotice()) return { message: manualModelNotice(), tone: manualModelNoticeTone(), role: manualModelNoticeTone() === 'error' ? 'alert' : 'status' };
    const feedback = importFeedback();
    if (!feedback) return null;
    const tone = feedback.state === 'success' ? 'success' : ['empty', 'unsupported', 'truncated'].includes(feedback.state) ? 'warning' : 'error';
    return { message: feedback.message, tone, role: feedback.state === 'error' ? 'alert' : 'status' };
  };

  return {
    manualModels,
    catalogState,
    catalogError,
    importFeedback,
    setManualModelDraft,
    savingManualModel,
    deletingModel,
    modelPrefix,
    prefixStrippedDraft,
    modelTargets,
    loadCatalog,
    importModels,
    saveManualModel,
    deleteModel,
    feedbackMessage,
  };
}
