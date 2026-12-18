<script lang="ts">
  import { copyText } from '../../lib/clipboard';
  import Button from '../../components/ui/Button.svelte';
  import type { Translate } from '../../lib/format';
  import type { DashboardPage } from '../../lib/navigation';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  interface Props { tr: Translate; providers: number; combos: number; requests: number; endpoint: string; onNavigate: (page: DashboardPage) => void; onDismiss: () => void; }
  let { tr, providers, combos, requests, endpoint, onNavigate, onDismiss }: Props = $props();
  const steps = $derived([
    { key: 'provider', label: tr('Connect an AI provider'), done: providers > 0, action: tr('Connect provider'), page: 'providers' as DashboardPage },
    { key: 'gateway', label: tr('Create an API key or routing combo'), done: combos > 0, action: tr('Create API key'), page: 'api-keys' as DashboardPage },
    { key: 'request', label: tr('Send your first request'), done: requests > 0, action: tr('Open chat playground'), page: 'chat' as DashboardPage },
  ]);
  const completed = $derived(steps.filter((s) => s.done).length);
  async function copyEndpoint(): Promise<void> {
    try { if (!(await copyText(endpoint))) throw new Error('clipboard unavailable'); showDashboardToast(tr('Copied to clipboard')); }
    catch { showDashboardToast(tr('Clipboard unavailable')); }
  }
</script>
<section class="overview-quickstart overview-card" data-accent="amber" aria-label={tr('Quickstart setup guide')}>
  <div class="qs-head">
    <div><h2>{tr('Quickstart setup guide')}</h2><p>{tr('Setup progress')}: {completed}/{steps.length} · {completed === steps.length ? tr('Setup complete') : tr('A clear view of your gateway, at a glance.')}</p></div>
    <Button class="icon-button" type="button" aria-label={tr('Dismiss')} title={tr('Dismiss')} onclick={onDismiss}>×</Button>
  </div>
  <ol class="qs-steps">
    {#each steps as step, index (step.key)}
      <li class:done={step.done}>
        <span class="qs-marker" aria-hidden="true">{step.done ? '✓' : index + 1}</span>
        <span class="qs-label">{step.label}</span>
        {#if !step.done}<Button class="mini-add" type="button" onclick={() => onNavigate(step.page)}>{step.action} →</Button>{:else}<span class="qs-done-label">{tr('Step')} {index + 1} ✓</span>{/if}
      </li>
    {/each}
  </ol>
  <div class="qs-foot"><code>{endpoint}</code><Button class="mini-add" type="button" onclick={copyEndpoint}>{tr('Copy gateway endpoint')}</Button></div>
</section>
