<script lang="ts">
  import { onMount } from 'svelte';
  import { createComponent } from 'solid-js';
  import { render } from 'solid-js/web';
  import AppSolid from './AppSolid';

  let host: HTMLDivElement;

  onMount(() => {
    const dispose = render(() => createComponent(AppSolid, {}), host);
    return dispose;
  });
</script>

<div bind:this={host} class="contents"></div>
