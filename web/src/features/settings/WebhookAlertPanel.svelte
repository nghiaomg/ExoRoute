<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { BellRing, LoaderCircle, Send } from '@lucide/svelte';
  import Button from '../../components/ui/Button.svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import Input from '../../components/ui/Input.svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import type { Translate } from '../../lib/format';
  import { WEBHOOK_EVENT_CHOICES, createWebhookAlertStore } from './webhook-alert.store.svelte';

  let { tr }: { tr: Translate } = $props();
  const store = createWebhookAlertStore(() => tr);
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); });

  const providerItems = $derived([
    { label: tr('Generic JSON'), value: 'generic' },
    { label: tr('Discord'), value: 'discord' },
    { label: tr('Telegram'), value: 'telegram' },
  ]);
</script>

{#if store.loading}
  <section class="panel surface flex flex-col" aria-busy="true">
    <div class="card-head"><h2>{tr('Alerting & webhooks')}</h2></div>
    <div class="rounded-lg bg-surface-sunken px-2.5 py-2 text-[12.5px] text-muted" aria-live="polite"><LoaderCircle size={15} class="spin" />{tr('Loading…')}</div>
  </section>
{:else}
  <section class="panel surface flex flex-col" aria-labelledby="webhook-alert-heading">
    <div class="card-head">
      <h2 id="webhook-alert-heading" class="flex items-center gap-2"><BellRing size={15} aria-hidden="true" />{tr('Alerting & webhooks')}</h2>
    </div>
    <p class="card-sub">{tr('Send gateway alerts to a JSON endpoint, Discord, or Telegram.')}</p>

    {#if store.errorMessage}
      <div class="rounded-lg bg-[var(--fail-bg)] px-2.5 py-2 text-[12.5px] text-fail" role="alert">
        <span>{store.errorMessage}</span>
        {#if !store.loaded}<Button class="secondary-button compact" type="button" onclick={() => void store.load()}>{tr('Retry')}</Button>{/if}
      </div>
    {/if}
    {#if store.successMessage}<div class="rounded-lg bg-[var(--ok-bg)] px-2.5 py-2 text-[12.5px] text-ok" role="status">{store.successMessage}</div>{/if}

    {#if store.loaded}
      <form class="mt-3 grid gap-3" onsubmit={(event) => { event.preventDefault(); void store.save(); }}>
        <Checkbox
          checked={store.draft.enabled}
          ariaLabel={tr('Enable webhooks')}
          label={tr('Enable webhooks')}
          disabled={store.busy !== ''}
          onCheckedChange={(checked) => store.setEnabled(checked === true)}
        />

        <div class="field">
          <span>{tr('Webhook provider')}</span>
          <SelectOptions
            value={store.draft.provider}
            items={providerItems}
            onValueChange={(value) => store.setProvider(value as 'generic' | 'discord' | 'telegram')}
            display={{ ariaLabel: tr('Webhook provider'), disabled: store.busy !== '' }}
          />
        </div>

        <label class="field">
          <span>{tr('Webhook URL')}</span>
          <Input
            type="text"
            bind:value={store.draft.url}
            ariaLabel={tr('Webhook URL')}
            placeholder={tr('https://example.com/alerts')}
            disabled={store.busy !== ''}
            autocomplete="off"
          />
        </label>

        {#if store.draft.provider === 'telegram'}
          <label class="field">
            <span>{tr('Telegram Chat ID')}</span>
            <Input
              type="text"
              bind:value={store.draft.telegram_chat_id}
              ariaLabel={tr('Telegram Chat ID')}
              placeholder={tr('e.g. -1001234567890')}
              disabled={store.busy !== ''}
              autocomplete="off"
            />
          </label>
        {/if}

        <fieldset class="grid gap-2 border-0 p-0 m-0">
          <legend class="mb-1 p-0 text-xs font-semibold text-ink">{tr('Alert events')}</legend>
          {#each WEBHOOK_EVENT_CHOICES as event (event.key)}
            <Checkbox
              checked={store.draft.events[event.key]}
              ariaLabel={tr(event.label)}
              label={tr(event.label)}
              disabled={store.busy !== ''}
              onCheckedChange={(checked) => store.setEvent(event.key, checked === true)}
            />
          {/each}
        </fieldset>

        <div class="flex flex-wrap items-center justify-end gap-2">
          <Button class="primary-button" type="submit" disabled={store.busy !== '' || !store.hasChanges}>
            {store.busy === 'saving' ? tr('Saving…') : tr('Save')}
          </Button>
          <Button class="secondary-button" type="button" disabled={store.busy !== '' || store.hasChanges} onclick={() => void store.sendTest()}>
            <Send size={13} aria-hidden="true" />
            {tr('Send test alert')}
          </Button>
        </div>

        <p class="m-0 text-xs text-muted">{store.hasChanges ? tr('Save your changes first — the test uses the saved configuration.') : tr('The test uses the saved webhook configuration.')}</p>
      </form>

      {#if store.testMessage}
        <div class={store.testMessage.ok ? 'rounded-lg bg-[var(--ok-bg)] px-2.5 py-2 text-[12.5px] text-ok' : 'rounded-lg bg-[var(--fail-bg)] px-2.5 py-2 text-[12.5px] text-fail'} role="status">
          {store.testMessage.text}
        </div>
      {/if}
    {/if}
  </section>
{/if}
