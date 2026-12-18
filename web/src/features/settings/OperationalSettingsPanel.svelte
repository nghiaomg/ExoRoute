<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { CircleHelp, LoaderCircle, RotateCcw, Save, SlidersHorizontal } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import Input from '../../components/ui/Input.svelte';
  import { type Translate } from '../../lib/format';
  import ConfigHelpDialog from './ConfigHelpDialog.svelte';
  import DatabaseStepUpDialog from './DatabaseStepUpDialog.svelte';
  import SettingsField from './SettingsField.svelte';
  import { createOperationalSettingsStore } from './operational-settings.store.svelte';

  let { tr, refreshToken = 0 }: { tr: Translate; refreshToken?: number } = $props();
  const store = createOperationalSettingsStore(() => tr);
  $effect(() => { store.setRefreshToken(refreshToken); });
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<section class="settings-panel settings-wide resource-limits-panel">
  <div class="panel-heading">
    <span class="panel-icon amber"><SlidersHorizontal size={17} /></span>
    <div>
      <h2>{tr('Operational settings')}</h2>
    </div>
  </div>

  {#if store.busy === 'loading' && store.snapshot === null}
    <div class="resource-limits-state" aria-live="polite"><LoaderCircle size={15} class="spin" />{tr('Loading operational settings…')}</div>
  {:else if store.errorMessage && store.snapshot === null}
    <div class="resource-limits-state resource-limits-error" role="alert">
      <span>{store.errorMessage}</span>
      <Button class="secondary-button compact" type="button" onclick={store.load}>{tr('Retry')}</Button>
    </div>
  {:else if store.snapshot}
    <div class="resource-limits-content">
      {#if store.errorMessage}
        <div class="resource-limits-error" role="alert">
          <span>{store.errorMessage}</span>
          {#if store.reloadConflict}<Button class="secondary-button compact" type="button" onclick={store.reloadLatest}>{tr('Reload latest settings')}</Button>{/if}
        </div>
      {/if}
      {#if store.successMessage}<div class="resource-limits-success" role="status">{store.successMessage}</div>{/if}

      <form class="resource-limits-form" onsubmit={store.save}>
        <div class="resource-limits-grid">
          {#each store.coreTimeoutFields as field (field.key)}
            <SettingsField
              {tr}
              field={{
                id: field.id,
                title: tr(field.labelKey),
                min: field.min,
                max: field.max,
                unit: field.unit ?? (field.unitKey ? tr(field.unitKey) : ''),
                hint: '',
                help: store.coreHelpMap[field.key],
              }}
              bind:value={store.draft[field.key]}
              onHelp={store.openHelp}
              disabled={store.busy !== ''}
            />
          {/each}
          <div class="resource-limit-field">
            <div class="field-title-row">
              <span>{tr('Circuit breaker')}</span>
              <Button
                type="button"
                class="config-help-trigger"
                title={tr('Config guidance and error codes')}
                aria-label={tr('Config guidance and error codes')}
                onclick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  store.openHelp(store.coreHelpMap.circuit_breaker_enabled);
                }}
              >
                <CircleHelp size={13.5} />
              </Button>
            </div>
            <Checkbox checked={store.draft.circuit_breaker_enabled} disabled={store.busy !== ''} label={tr(store.draft.circuit_breaker_enabled ? 'Enabled' : 'Disabled')} onCheckedChange={(checked) => store.draft = { ...store.draft, circuit_breaker_enabled: checked === true }} />
          </div>
          {#each store.coreLimitFields as field (field.key)}
            <SettingsField
              {tr}
              field={{
                id: field.id,
                title: tr(field.labelKey),
                min: field.min,
                max: field.max,
                unit: field.unit ?? (field.unitKey ? tr(field.unitKey) : ''),
                hint: '',
                help: store.coreHelpMap[field.key],
              }}
              bind:value={store.draft[field.key]}
              onHelp={store.openHelp}
              disabled={store.busy !== ''}
            />
          {/each}
          <div class="settings-subsection-heading">
            <h3>{tr('Upstream limits')}</h3>
          </div>
          {#each store.upstreamFields as field}
            <label class="resource-limit-field" for={`operational-upstream-${field.key}`}>
              <div class="field-title-row">
                <span>{tr(field.label)}</span>
                <Button
                  type="button"
                  class="config-help-trigger"
                  title={tr('Config guidance and error codes')}
                  aria-label={tr('Config guidance and error codes')}
                  onclick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    store.openHelp(store.fieldHelp(field));
                  }}
                >
                  <CircleHelp size={13.5} />
                </Button>
              </div>
              <span class="resource-limit-input">
                <Input
                  id={`operational-upstream-${field.key}`}
                  type="number"
                  class="tabular-nums"
                  min={field.min}
                  max={field.max}
                  step="1"
                  value={store.draft.upstream[field.key]}
                  oninput={(event) => store.updateUpstream(field.key, event)}
                  disabled={store.busy !== ''}
                />
                <small>{tr(field.unit)}</small>
              </span>
            </label>
          {/each}
        </div>

        <div class="resource-limits-actions">
          <Button class="primary-button" type="submit" disabled={store.busy !== '' || !store.draftIsValid || !store.hasChanges}>
            {#if store.busy === 'saving'}<LoaderCircle size={14} class="spin" />{tr('Saving…')}{:else}<Save size={14} />{tr('Save settings')}{/if}
          </Button>
          <Button class="secondary-button" type="button" onclick={store.resetToEnvironment} disabled={store.busy !== '' || !store.snapshot.overridden}>
            {#if store.busy === 'resetting'}<LoaderCircle size={14} class="spin" />{tr('Resetting…')}{:else}<RotateCcw size={14} />{tr('Reset to environment/default')}{/if}
          </Button>
          {#if !store.draftIsValid}<span class="resource-limits-validation">{tr('One or more values are outside their allowed range.')}</span>{/if}
        </div>
      </form>
    </div>
  {/if}
</section>


<Dialog copy={{ title: tr('Confirm unlimited gateway concurrency'), kicker: tr('Resource limit warning'), closeLabel: tr('Close dialog') }} 
  open={store.unlimitedWarningOpen}
 
 
 
  actions={{ onClose: () => store.unlimitedWarningOpen = false }}
>
  <div class="modal-form">
    <div class="resource-limits-notice" role="alert">{tr('Unlimited total gateway concurrency removes the process-wide admission cap. It can exhaust RAM, CPU, or file descriptors. Per-provider limits, API key rate limits, body limits, and SSE limits still apply.')}</div>
    <p class="modal-description">{tr('Apply unlimited gateway concurrency now?')}</p>
    <div class="modal-actions">
      <Button type="button" class="secondary-button" onclick={() => store.unlimitedWarningOpen = false}>{tr('Cancel')}</Button>
      <Button type="button" class="primary-button" onclick={store.confirmUnlimited}>{tr('Apply unlimited gateway concurrency')}</Button>
    </div>
  </div>
</Dialog>

  <ConfigHelpDialog {tr} help={store.activeHelp} onClose={() => { store.activeHelp = null; }} />

<DatabaseStepUpDialog
  open={store.stepUpOpen}
  operation="operational-settings"
  {tr}
  onClose={store.cancelStepUp}
  onAuthorized={store.runStepUpAuthorized}
/>
