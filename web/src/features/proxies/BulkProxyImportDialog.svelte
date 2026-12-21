<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { AlertTriangle, Check, LoaderCircle, Save } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import FormField from '../../components/ui/FormField.svelte';
  import type { Translate } from '../../lib/format';
  import { createBulkProxyImportStore } from './bulk-import.store.svelte';

  interface Props { tr: Translate; buttonClass?: string; onImported: (created: number) => void; }
  let { tr, buttonClass = 'secondary-button', onImported }: Props = $props();
  const store = createBulkProxyImportStore(() => tr, (n) => onImported(n));
</script>

  <Button class={buttonClass} type="button" onclick={() => store.openDialog()}><span class="button-icon"><svg class="icon"><use href="#i-import" /></svg></span><span class="button-label">{tr('Bulk add')}</span></Button>

<Dialog copy={{ title: tr('Bulk add proxies'), kicker: tr('Import proxy endpoints'), closeLabel: tr('Close dialog') }}  bind:open={store.open} variant='drawer' preventClose={store.busy} actions={{ onClose: store.close }}>
  <form class="modal-form gap-3.5" onsubmit={(event) => { event.preventDefault(); void store.importAll(); }}>
    <p class="modal-description">{tr('Paste one proxy address per line. Bare host:port uses HTTP; http:// and https:// are also accepted. Lines beginning with # are ignored.')}</p>
    <FormField label={tr('Proxy name prefix')} bind:value={store.namePrefix} input={{ placeholder: tr('Proxy pool'), disabled: store.busy, maxlength: 80 }} />
    <label class="field">{tr('Proxy list')}<textarea class="w-full min-h-[170px] resize-y rounded-[10px] border border-[var(--rule)] bg-surface p-3 font-mono! text-xs! leading-relaxed text-ink placeholder:text-muted focus:outline-none focus:border-accent" bind:value={store.text} rows="9" placeholder={'10.0.0.1:8080nhttps://proxy.example:8443 # backup'} spellcheck="false" disabled={store.busy}></textarea></label>
    {#if store.parsed.errors.length}
      <div class="flex gap-2 rounded-[10px] border border-[var(--fail)]/40 bg-[var(--fail)]/10 p-2.5 text-caption text-[var(--fail)]" role="alert"><AlertTriangle size={14}/><ul class="m-0 grid content-start gap-1 ps-[12px]">{#each store.parsed.errors as item (item)}<li>{item}</li>{/each}</ul></div>
    {:else}
      <p class="m-0 text-meta text-muted">{tr('{count} valid endpoints will create individual proxy groups.', { count: store.parsed.endpoints.length })}</p>
    {/if}
    {#if store.error}<div class="form-error" role="alert">{store.error}</div>{/if}
    {#if store.completed !== null}<div class="flex items-center gap-[6px] text-caption text-[var(--ok)]" role="status"><Check size={14}/>{tr('Created {count} proxies.', { count: store.completed })}</div>{/if}
    <div class="modal-actions"><Button class="secondary-button" type="button" onclick={store.close}>{tr('Cancel')}</Button><Button class="primary-button" type="submit" disabled={store.busy || !store.parsed.endpoints.length || store.parsed.errors.length > 0}>{#if store.busy}<LoaderCircle size={14} class="spin"/>{tr('Importing…')}{:else}<Save size={14}/>{tr('Create {count} proxies', { count: store.parsed.endpoints.length })}{/if}</Button></div>
  </form>
</Dialog>
