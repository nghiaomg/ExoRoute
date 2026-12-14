<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Button from '../../components/ui/Button.svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import FormField from '../../components/ui/FormField.svelte';
  import Input from '../../components/ui/Input.svelte';
  import { type Translate } from '../../lib/format';
  import type { ProviderPreset } from '../../lib/types';
  import { createProviderPresetSetupStore } from './provider-preset-setup.store.svelte';
  interface Props { open?: boolean; preset: ProviderPreset | null; tr: Translate; onClose?: () => void; onCreated?: (providerId: string) => void }
  let { open = $bindable(false), preset, tr, onClose = () => {}, onCreated = () => {} }: Props = $props();
  const store = createProviderPresetSetupStore(() => tr, () => preset, () => open, (value) => { open = value; }, (providerId) => onCreated(providerId));
  onMount(() => { store.mount(); });
  onDestroy(() => { store.dispose(); });
  $effect(() => { store.syncOpen(); });
</script>

<Dialog copy={{ title: preset?.name ?? tr('Provider setup'), kicker: tr('Connect an upstream AI provider.'), closeLabel: tr('Close dialog') }} 
  bind:open
  variant='wide'
  preventClose={store.busy}
 
 
 
  actions={{ onClose: onClose }}
>
  {#if preset}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void store.save(); }}>
      <div class="modal-fields">
        <div class="field prov-field-wide">
          <span>{tr('Provider name')}</span>
          <p class="form-help" style="margin:0">{preset.name}</p>
        </div>
        <FormField
          class="prov-field-wide"
          label={tr('Base URL')}
          bind:value={store.baseUrl}
  input={{ type: "url", required: true, disabled: store.busy, placeholder: "https://api.example.com/v1" }}
        />
        {#if preset.capabilities.api_keys}
          <label class="field prov-field-wide">
            {tr(preset.default_auth_type === 'vertex_service_account' ? 'Service account key' : 'API key')}
            <Input bind:value={store.apiKey} type="password" autocomplete="off" required={store.requiresApiKey} disabled={store.busy} />
          </label>
        {/if}
        <div class="field prov-field-wide">
          <span>{tr('Model prefix (optional)')}</span>
          <p class="form-help" style="margin:0"><code>{preset.default_model_prefix ?? preset.id}</code></p>
        </div>
      </div>
      {#if store.error}<p class="form-store.error" role="alert">{store.error}</p>{/if}
      <div class="modal-actions">
        <Button class="page-action" type="button" data-close-modal disabled={store.busy}>{tr('Cancel')}</Button>
        <Button class="page-action primary" type="submit" disabled={!store.canSubmit}>{store.busy ? tr('Creating…') : tr('Save provider')}</Button>
      </div>
    </form>
  {/if}
</Dialog>
