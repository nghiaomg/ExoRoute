<script lang="ts">
  import Button from "./Button.svelte";
  import { Activity, Boxes, Cpu, KeyRound, Layers3, MessageSquare, Plus, RefreshCw, Search } from '@lucide/svelte';

  let {
    icon = 'requests',
    title,
    description,
    action = undefined,
    onclick = undefined,
  }: {
    icon?: 'search' | 'providers' | 'combos' | 'models' | 'api-keys' | 'requests' | 'chat';
    title: string;
    description: string;
    action?: string | undefined;
    onclick?: (() => void) | undefined;
  } = $props();
</script>

<section class="empty-state">
  <span class="empty-illustration">
    <span class="empty-orbit"></span>
    {#if icon === 'search'}<Search size={21} />
    {:else if icon === 'providers'}<Boxes size={21} />
    {:else if icon === 'combos'}<Layers3 size={21} />
    {:else if icon === 'models'}<Cpu size={21} />
    {:else if icon === 'api-keys'}<KeyRound size={21} />
    {:else if icon === 'chat'}<MessageSquare size={21} />
    {:else}<Activity size={21} />{/if}
  </span>
  <h2>{title}</h2>
  <p>{description}</p>
  {#if action && onclick}<Button class="primary-button" type="button" onclick={onclick}>{#if /retry/i.test(action)}<RefreshCw size={16} />{:else}<Plus size={16} />{/if}{action}</Button>{/if}
</section>
