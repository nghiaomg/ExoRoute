import { Show } from 'solid-js';
import { Check, LoaderCircle } from 'lucide-solid';
import FormFieldSolid from '../../../components/ui/FormField';
import PasswordInputSolid from '../../../components/ui/PasswordInput';
import { providerButtonPrimary, providerButtonSecondary, providerConfigSection, providerDrawerFullscreen, providerDrawerHeading, providerModalKicker, providerModalTitle } from './provider-dialog.classes';
import ProviderCustomHeadersField from './ProviderCustomHeadersField';
import ProviderKeyStrategyField from '../keys/ProviderKeyStrategyField';
import ProviderProxyField from './ProviderProxyField';
import ProviderThinkingField from './ProviderThinkingField';
import '../../../styles/dialog.css';
import { createProviderConfigDialogStore, type ProviderConfigDialogSolidProps } from './provider-config-dialog.store';

const drawerClass = `modal modal--drawer modal--drawer-overlay ${providerDrawerFullscreen}`;

export default function ProviderConfigDialogSolid(props: ProviderConfigDialogSolidProps) {
  const {
    dialog,
    setDialog,
    thinkingModeDraft,
    setThinkingModeDraft,
    thinkingOverrideDraft,
    setThinkingOverrideDraft,
    baseUrlDraft,
    setBaseUrlDraft,
    keyStrategyDraft,
    setKeyStrategyDraft,
    modelPrefixDraft,
    setModelPrefixDraft,
    logoDraft,
    setLogoDraft,
    proxyIdDraft,
    setProxyIdDraft,
    customHeaderDrafts,
    saving,
    stepUpPrompt,
    stepUpPassword,
    setStepUpPassword,
    settleStepUp,
    dialogNotice,
    dialogNoticeTone,
    currentProvider,
    showProxyNotice,
    addCustomHeader,
    removeCustomHeader,
    updateCustomHeader,
    requestClose,
    saveAll,
  } = createProviderConfigDialogStore(props);

  return (
    <dialog
      ref={setDialog}
      class={drawerClass}
      role="dialog"
      aria-labelledby="provider-config-title"
      data-drawer="true"
      onClick={(event) => { if (event.target === dialog()) requestClose(); }}
      onCancel={(event) => { event.preventDefault(); requestClose(); }}
      onClose={() => { if (props.getOpen()) props.onClose(); }}
    >
      <div class="modal-card drawer-card">
        <div class={providerDrawerHeading}>
          <div><span class={providerModalKicker}>{currentProvider().name || props.tr('Provider details')}</span><h2 class={providerModalTitle} id="provider-config-title">{props.tr('Provider settings')}</h2></div>
          <button class="modal-close" type="button" aria-label={props.tr('Close dialog')} disabled={saving()} onClick={requestClose}>×</button>
        </div>
        <div class="drawer-body">
          <form class="grid gap-4" onSubmit={(event) => void saveAll(event)}>
            <div class={providerConfigSection}>
              <FormFieldSolid label={props.tr('Base URL')} value={baseUrlDraft()} input={{ type: 'url', required: true, disabled: saving(), placeholder: 'https://api.example.com/v1' }} helperText="" errorText="" className="grid gap-1.5" onValueChange={setBaseUrlDraft} />
            </div>

            <ProviderThinkingField
              mode={thinkingModeDraft()}
              overrideText={thinkingOverrideDraft()}
              saving={saving()}
              tr={props.tr}
              onModeChange={(mode) => setThinkingModeDraft(mode)}
              onOverrideTextChange={(text) => setThinkingOverrideDraft(text)}
            />

            <ProviderKeyStrategyField
              strategy={keyStrategyDraft()}
              oauthAccounts={currentProvider().capabilities?.oauth_accounts === true}
              saving={saving()}
              tr={props.tr}
              onStrategyChange={(strategy) => setKeyStrategyDraft(strategy)}
            />

            <div class={providerConfigSection}>
              <FormFieldSolid label={props.tr('Model prefix')} value={modelPrefixDraft()} input={{ maxlength: 64, disabled: saving(), placeholder: props.tr('Defaults to the provider ID') }} helperText="" errorText="" className="grid gap-1.5" onValueChange={setModelPrefixDraft} />
            </div>

            <ProviderProxyField
              open={props.getOpen()}
              currentProxyId={currentProvider().proxy_id ?? null}
              value={proxyIdDraft()}
              saving={saving()}
              tr={props.tr}
              onValueChange={(value) => setProxyIdDraft(value)}
              onNotice={showProxyNotice}
            />

            <div class={providerConfigSection}>
              <FormFieldSolid label={props.tr('Logo image URL')} value={logoDraft()} input={{ type: 'url', disabled: saving(), placeholder: 'https://example.com/logo.png' }} helperText="" errorText="" className="grid gap-1.5" onValueChange={setLogoDraft} />
            </div>

            <ProviderCustomHeadersField
              headers={customHeaderDrafts()}
              saving={saving()}
              tr={props.tr}
              onAdd={addCustomHeader}
              onRemove={removeCustomHeader}
              onUpdate={updateCustomHeader}
            />

            <Show when={dialogNotice()}>
              {dialogNoticeTone() === 'error'
                ? <div class="notice-fail" role="alert">{dialogNotice()}</div>
                : <div class="rounded-lg border border-ok/35 bg-ok/10 px-3 py-2 text-xs leading-normal text-ok" role="status">{dialogNotice()}</div>}
            </Show>

            <Show when={stepUpPrompt()}>
              <div class="grid gap-2.5 rounded-lg border border-rule p-3" role="group">
                <p class="text-xs leading-normal text-muted">{props.tr('Changing where this provider sends its API keys needs your admin password.')}</p>
                <PasswordInputSolid label={props.tr('Admin password')} value={stepUpPassword()} onValueChange={setStepUpPassword} visibilityToggleLabel={props.tr('Toggle password visibility')} input={{ required: true, autocomplete: 'current-password' }} className="" ariaLabel="" errorText="" helperText="" />
                <div class="action-row">
                  <button class={providerButtonSecondary} type="button" onClick={() => settleStepUp(null)}>{props.tr('Cancel')}</button>
                  <button class={providerButtonPrimary} type="button" disabled={!stepUpPassword()} onClick={() => settleStepUp(stepUpPassword())}>{props.tr('Confirm')}</button>
                </div>
              </div>
            </Show>

            <div class="action-row">
              <button class={providerButtonSecondary} type="button" disabled={saving()} onClick={requestClose}>{props.tr('Cancel')}</button>
              <button class={providerButtonPrimary} type="submit" disabled={saving()}>{saving() ? <LoaderCircle size={14} class="animate-spin" /> : <Check size={14} />}{props.tr('Save changes')}</button>
            </div>
          </form>
        </div>
      </div>
    </dialog>
  );
}
