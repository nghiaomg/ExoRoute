<script lang="ts">
  import { onMount } from 'svelte';
  import { mountPasswordInput } from './mountPasswordInput';
  import type { PasswordInputAttrs, PasswordInputSolidProps } from './PasswordInputSolid';

  export type { PasswordInputAttrs } from './PasswordInputSolid';

  interface Props {
    label?: string;
    value?: string;
    input?: PasswordInputAttrs;
    visibilityToggleLabel?: string;
    class?: string;
    ariaLabel?: string;
    errorText?: string;
    helperText?: string;
  }

  let {
    label = '',
    value = $bindable(''),
    input = {},
    visibilityToggleLabel = '',
    class: className = '',
    ariaLabel,
    errorText = '',
    helperText = '',
  }: Props = $props();

  let host: HTMLSpanElement;
  let mounted: ReturnType<typeof mountPasswordInput> | undefined = $state.raw();

  function currentProps(): PasswordInputSolidProps {
    return {
      label,
      value,
      input,
      visibilityToggleLabel,
      className,
      ariaLabel,
      errorText,
      helperText,
      onValueChange: (nextValue) => { value = nextValue; },
    };
  }

  onMount(() => {
    mounted = mountPasswordInput(host, currentProps());
    return () => mounted?.dispose();
  });

  $effect(() => {
    mounted?.update(currentProps());
  });
</script>

<span bind:this={host} class="contents"></span>
