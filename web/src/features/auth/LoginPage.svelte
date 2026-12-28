<script lang="ts">
  import { onMount } from 'svelte';
  import { mountLogin } from './mountLogin';
  import type { LoginPageSolidProps } from './LoginPageSolid';

  export type { LoginActions, LoginSessionState, LoginPreferences } from './LoginPageSolid';

  let { tr, preferences, session = {}, actions }: LoginPageSolidProps = $props();
  let host: HTMLSpanElement;
  let mounted: ReturnType<typeof mountLogin> | undefined = $state.raw();

  function currentProps(): LoginPageSolidProps {
    return { tr, preferences, session, actions };
  }

  onMount(() => {
    mounted = mountLogin(host, currentProps());
    return () => mounted?.dispose();
  });

  $effect(() => {
    mounted?.update(currentProps());
  });
</script>

<span bind:this={host} class="contents"></span>
