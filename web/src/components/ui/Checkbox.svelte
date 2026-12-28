<script lang="ts">
  import { onMount } from 'svelte';
  import { mountCheckbox } from './mountCheckbox';

  interface Props {
    checked?: boolean | 'indeterminate';
    disabled?: boolean;
    label?: string;
    description?: string;
    class?: string;
    ariaLabel?: string;
    onCheckedChange?: (checked: boolean | 'indeterminate') => void;
  }

  let {
    checked = false,
    disabled = false,
    label = '',
    description = '',
    class: className = '',
    ariaLabel = '',
    onCheckedChange = () => {},
  }: Props = $props();

  let host: HTMLSpanElement;
  let mounted: ReturnType<typeof mountCheckbox> | undefined = $state.raw();
  const currentProps = () => ({ checked, disabled, label, description, className, ariaLabel, onCheckedChange });

  onMount(() => {
    mounted = mountCheckbox(host, currentProps());
    return () => mounted?.dispose();
  });

  $effect(() => {
    mounted?.update(currentProps());
  });
</script>

<span bind:this={host} class="contents"></span>
