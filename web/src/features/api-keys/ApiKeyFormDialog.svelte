<script lang="ts">
  import type { Translate } from '../../lib/format';
  import ApiKeyScopeFields from './ApiKeyScopeFields.svelte';

  interface Props {
    tr: Translate;
    open: boolean;
    editing: boolean;
    name: string;
    enabled: boolean;
    budget: string;
    rpm: string;
    expiresAt: string;
    providers: Array<{ id: string; name: string }>;
    selectedProviderIds: string[];
    modelRules: string;
    busy: boolean;
    error: string;
    onSubmit: (event: SubmitEvent) => void;
    onClose: () => void;
  }
  let { tr, open, editing, name = $bindable(), enabled = $bindable(true), budget = $bindable(''), rpm = $bindable(''), expiresAt = $bindable(''), providers, selectedProviderIds = $bindable([]), modelRules = $bindable(''), busy, error, onSubmit, onClose }: Props = $props();
</script>

<dialog class="modal modal--wide" {open} onclose={onClose} aria-labelledby="api-key-form-title">
  <form onsubmit={onSubmit}>
    <div class="modal-head">
      <div><h2 id="api-key-form-title">{tr(editing ? 'Edit API key' : 'New API key')}</h2><p>{tr('Copy it now — it will not be shown again.')}</p></div>
      <button class="modal-close" type="button" aria-label={tr('Close')} onclick={onClose}>×</button>
    </div>
    <div class="modal-body">
      <div class="field-row">
        <label class="field"><span>{tr('Key name')}</span><input class="input" type="text" maxlength="60" required placeholder={tr('e.g. staging-app')} bind:value={name} /></label>
        <label class="field"><span>{tr('RPM')}</span><input class="input" type="number" min="1" max="10000" step="1" bind:value={rpm} /></label>
        <label class="field"><span>{tr('Status')}</span><label class="check"><input type="checkbox" bind:checked={enabled} /><span>{tr('Activate key now')}</span></label></label>
      </div>
      <div class="scope-box"><ApiKeyScopeFields modelRulesId={editing ? 'edit-api-keys' : 'new-api-keys'} {tr} {providers} bind:selectedProviderIds bind:modelRules bind:budgetUsd={budget} bind:expiresAt /></div>
      {#if error}<p class="form-error" role="alert">{error}</p>{/if}
    </div>
    <div class="modal-actions"><button class="btn" type="button" onclick={onClose}>{tr('Cancel')}</button><button class="btn btn--solid" type="submit" disabled={busy || !name.trim()}>{tr(editing ? 'Save changes' : 'Create key')}</button></div>
  </form>
</dialog>
