<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import Input from '../../components/ui/Input.svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { Bell, LoaderCircle, Save, Send } from '@lucide/svelte';
  import type { Translate } from '../../lib/format';
  import { createWebhookSettingsStore } from './webhook-settings.store.svelte';

  let { tr }: { tr: Translate } = $props();
  const store = createWebhookSettingsStore(() => tr);
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<section class="settings-panel settings-wide webhook-settings-panel" aria-label={tr('Alerting & webhooks')}>
  <div class="panel-heading">
    <span class="panel-icon amber"><Bell size={17} /></span>
    <div><h2>{tr('Alerting & webhooks')}</h2></div>
  </div>

  {#if store.loading && !store.settings}
    <div class="resource-limits-state" aria-live="polite"><LoaderCircle size={15} class="spin" />{tr('Loading webhook settings…')}</div>
  {:else if store.error && !store.settings}
    <div class="resource-limits-state resource-limits-error" role="alert">
      <span>{store.error}</span>
      <Button class="secondary-button compact" type="button" onclick={store.load}>{tr('Retry')}</Button>
    </div>
  {:else if store.settings}
    <div class="resource-limits-content">
      {#if store.error}<div class="resource-limits-error" role="alert">{store.error}{#if store.reloadConflict} <Button class="secondary-button compact" type="button" onclick={store.reloadLatest}>{tr('Reload latest settings')}</Button>{/if}</div>{/if}
      {#if store.status}<div class="resource-limits-success" role="status">{store.status}</div>{/if}
      <form onsubmit={store.save}>
        <div class="resource-limits-grid">
          <div class="resource-limit-field">
            <span>{tr('Enable webhooks')}</span>
            <Checkbox checked={store.settings.enabled} label={tr('Enable webhooks')} ariaLabel={tr('Enable webhooks')} disabled={store.busy} onCheckedChange={(checked) => { if (store.settings) store.settings = { ...store.settings, enabled: checked === true }; }} />
          </div>
          <div class="resource-limit-field">
            <span>{tr('Webhook provider')}</span>
            <SelectOptions items={[{ label: tr('Generic webhook'), value: 'generic' }, { label: tr('Discord'), value: 'discord' }, { label: tr('Telegram'), value: 'telegram' }]} value={store.settings.provider} display={{ ariaLabel: tr('Webhook provider'), disabled: store.busy }} onValueChange={store.setProvider} />
          </div>
          <label class="resource-limit-field">
            <span>{tr('Webhook URL')}</span>
            <Input ariaLabel={tr('Webhook URL')} bind:value={store.settings.url} disabled={store.busy} placeholder="https://hooks.example/alerts" />
            <small>{tr('Webhook URL is stored encrypted. Leave the masked value unchanged to keep the saved webhook URL, or type a new URL to replace it.')}</small>
          </label>
          {#if store.settings.provider === 'telegram'}
            <label class="resource-limit-field">
              <span>{tr('Telegram Chat ID')}</span>
              <Input ariaLabel={tr('Telegram Chat ID')} bind:value={store.settings.telegram_chat_id} disabled={store.busy} />
            </label>
          {/if}
          <div class="resource-limit-field">
            <span>{tr('Circuit breaker')}</span>
            <Checkbox checked={store.settings.events.circuit_breaker_open} label={tr('Circuit breaker')} ariaLabel={tr('Circuit breaker')} disabled={store.busy} onCheckedChange={(checked) => { if (store.settings) store.settings = { ...store.settings, events: { ...store.settings.events, circuit_breaker_open: checked === true } }; }} />
          </div>
          <div class="resource-limit-field">
            <span>{tr('Key budget threshold')}</span>
            <Checkbox checked={store.settings.events.budget_threshold} label={tr('Key budget threshold')} ariaLabel={tr('Key budget threshold')} disabled={store.busy} onCheckedChange={(checked) => { if (store.settings) store.settings = { ...store.settings, events: { ...store.settings.events, budget_threshold: checked === true } }; }} />
          </div>
          <div class="resource-limit-field">
            <span>{tr('Provider auth error')}</span>
            <Checkbox checked={store.settings.events.provider_auth_error} label={tr('Provider auth error')} ariaLabel={tr('Provider auth error')} disabled={store.busy} onCheckedChange={(checked) => { if (store.settings) store.settings = { ...store.settings, events: { ...store.settings.events, provider_auth_error: checked === true } }; }} />
          </div>
        </div>
        <div class="resource-limits-actions">
          <Button class="primary-button" type="submit" disabled={store.busy}><Save size={14} />{tr('Save')}</Button>
          <Button class="secondary-button" type="button" onclick={store.testAlert} disabled={store.busy}><Send size={14} />{tr('Send test alert')}</Button>
        </div>
      </form>
    </div>
  {/if}
</section>
