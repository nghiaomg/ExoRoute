import { createEffect, createMemo, createSignal, onCleanup, Show } from 'solid-js';
import { Download, LoaderCircle, RefreshCw, Save } from 'lucide-solid';
import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { ModelTestTarget, Provider, ProviderModelImportResult } from '../../lib/types';
import { mergeImportedModels } from '../../lib/provider-model-import';
import ProviderModelTestsSolid from './ProviderModelTests';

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

const compactPrimary = 'inline-flex items-center justify-center gap-[7px] min-h-(--control-height-compact) px-2 py-0 rounded-(--radius-sm) border border-transparent bg-transparent font-medium text-caption leading-none no-underline text-ink cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] [&:hover:not(:disabled)]:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:flex-none';

function feedbackTone(tone: 'success' | 'warning' | 'error'): string {
  return tone === 'success' ? 'border-ok/30 bg-ok/10 text-ok' : tone === 'warning' ? 'border-warn/35 bg-warn/10 text-warn' : 'border-fail/30 bg-fail/10 text-fail';
}

export default function ProviderModelCatalogSolid(props: ProviderModelCatalogSolidProps) {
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

  return (
    <section class="grid min-w-0 gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-sm font-semibold text-ink">{props.tr('Saved models')}</h3>
        <button class={compactPrimary} type="button" disabled={importFeedback()?.state === 'loading' || deletingModel() !== ''} onClick={() => void importModels()}>{importFeedback()?.state === 'loading' ? <><LoaderCircle size={14} class="animate-spin" />{props.tr('Importing models…')}</> : <><Download size={14} />{props.tr('Import models')}</>}</button>
      </div>
      <form class="grid gap-1.5" onSubmit={saveManualModel}>
        <div class="grid min-w-0 gap-1.5">
          <label class="text-xs text-muted" for="provider-manual-model-id">{props.tr('Model ID')}</label>
          <div class="flex min-w-0 flex-wrap items-stretch gap-1.5">
            <span class="inline-flex shrink-0 items-center whitespace-nowrap rounded-l-lg border border-r-0 border-rule bg-surface-sunken px-2 font-mono text-xs text-muted" aria-hidden="true">{modelPrefix()} /</span>
            <input value={prefixStrippedDraft()} onInput={(event) => setManualModelDraft(event.currentTarget.value)} class="box-border h-[var(--control-height)] min-w-0 flex-1 basis-30 rounded-l-none rounded-r-lg border border-rule bg-surface px-3.5 text-xs text-ink transition-[border-color,outline-color] duration-150 placeholder:text-muted focus:border-accent-text focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2" id="provider-manual-model-id" maxlength="256" placeholder={props.tr('e.g. qwen-max')} aria-label={props.tr('Model ID')} />
            <button class={`${compactPrimary} ml-auto shrink-0 whitespace-nowrap`} type="submit" disabled={savingManualModel() || deletingModel() !== ''}>{savingManualModel() ? <LoaderCircle size={14} class="animate-spin" /> : <Save size={14} />}<span>{props.tr('Save model')}</span></button>
          </div>
        </div>
      </form>
      <Show when={feedbackMessage()}>{(feedback) => <div class={`rounded-lg border px-3 py-2 text-xs leading-normal ${feedbackTone(feedback().tone)}`} role={feedback().role}>{feedback().message}</div>}</Show>
      <Show when={catalogState() === 'loading'}><div class="flex items-center gap-2 text-xs text-muted"><LoaderCircle size={16} class="animate-spin" /><span>{props.tr('Loading saved models…')}</span></div></Show>
      <Show when={catalogState() === 'error'}><div class="grid justify-items-center gap-2 rounded-lg border border-fail/30 bg-fail/10 p-4 text-center text-xs text-fail" role="alert"><p>{catalogError()}</p><button class={compactPrimary} type="button" onClick={() => void loadCatalog()}><RefreshCw size={14} />{props.tr('Retry loading models')}</button></div></Show>
      <Show when={catalogState() === 'empty'}><p class="text-xs leading-normal text-muted">{props.tr('No models saved yet')}</p></Show>
      <Show when={catalogState() === 'ready'}><ProviderModelTestsSolid provider={props.provider} models={modelTargets()} manualModels={manualModels()} tr={props.tr} onDeleteModel={deleteModel} /></Show>
    </section>
  );
}
