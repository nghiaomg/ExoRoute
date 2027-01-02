import { Show } from 'solid-js';
import { Download, LoaderCircle, RefreshCw, Save } from 'lucide-solid';
import ProviderModelTestsSolid from './ProviderModelTests';
import { compactTextButton } from '../../../components/ui/button-classes';
import { createProviderModelCatalogStore, type ProviderModelCatalogSolidProps } from './provider-model-catalog.store';

const compactPrimary = `${compactTextButton} gap-[7px] text-caption`;

function feedbackTone(tone: 'success' | 'warning' | 'error'): string {
  return tone === 'success' ? 'border-ok/35 bg-ok/10 text-ok' : tone === 'warning' ? 'border-warn/35 bg-warn/10 text-warn' : 'border-fail/35 bg-fail/10 text-fail';
}

export default function ProviderModelCatalogSolid(props: ProviderModelCatalogSolidProps) {
  const {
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
  } = createProviderModelCatalogStore(props);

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
            <input value={prefixStrippedDraft()} onInput={(event) => setManualModelDraft(event.currentTarget.value)} class="box-border h-[var(--control-height)] min-w-0 flex-1 basis-30 rounded-l-none rounded-r-lg border border-rule bg-surface px-3.5 text-xs text-ink transition-[border-color,outline-color] duration-150 placeholder:text-muted focus:border-ink-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2" id="provider-manual-model-id" maxlength="256" placeholder={props.tr('e.g. qwen-max')} aria-label={props.tr('Model ID')} />
            <button class={`${compactPrimary} ml-auto shrink-0 whitespace-nowrap`} type="submit" disabled={savingManualModel() || deletingModel() !== ''}>{savingManualModel() ? <LoaderCircle size={14} class="animate-spin" /> : <Save size={14} />}<span>{props.tr('Save model')}</span></button>
          </div>
        </div>
      </form>
      <Show when={feedbackMessage()}>{(feedback) => <div class={`rounded-lg border px-3 py-2 text-xs leading-normal ${feedbackTone(feedback().tone)}`} role={feedback().role}>{feedback().message}</div>}</Show>
      <Show when={catalogState() === 'loading'}><div class="flex items-center gap-2 text-xs text-muted"><LoaderCircle size={16} class="animate-spin" /><span>{props.tr('Loading saved models…')}</span></div></Show>
      <Show when={catalogState() === 'error'}><div class="grid justify-items-center gap-2 rounded-lg border border-fail/35 bg-fail/10 p-4 text-center text-xs text-fail" role="alert"><p>{catalogError()}</p><button class={compactPrimary} type="button" onClick={() => void loadCatalog()}><RefreshCw size={14} />{props.tr('Retry loading models')}</button></div></Show>
      <Show when={catalogState() === 'empty'}><p class="text-xs leading-normal text-muted">{props.tr('No models saved yet')}</p></Show>
      <Show when={catalogState() === 'ready'}><ProviderModelTestsSolid provider={props.provider} models={modelTargets()} manualModels={manualModels()} tr={props.tr} onDeleteModel={deleteModel} /></Show>
    </section>
  );
}
