<script lang="ts">
  import { onMount } from 'svelte';
  import { mountDashboardAppShell } from './mountDashboardAppShell';
  import type { DashboardAppShellSolidProps } from './DashboardAppShellSolid';

  export type { ShellState, ShellActions } from './DashboardAppShellSolid';
  type Props = Omit<DashboardAppShellSolidProps, 'children'> & { children?: import('svelte').Snippet };
  let { shell, actions, children }: Props = $props();
  let host: HTMLDivElement;
  let slotHost: HTMLSpanElement;
  let mounted: ReturnType<typeof mountDashboardAppShell> | undefined = $state.raw();

  function currentProps(): DashboardAppShellSolidProps {
    return { shell, actions, children: slotHost };
  }

  onMount(() => {
    mounted = mountDashboardAppShell(host, currentProps());
    return () => mounted?.dispose();
  });

  $effect(() => { mounted?.update(currentProps()); });
</script>

<div bind:this={host} class="contents"></div>
<span bind:this={slotHost} class="contents">{@render children?.()}</span>
