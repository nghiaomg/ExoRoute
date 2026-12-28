<script lang="ts">
  import { onMount } from 'svelte';
  import { mountFormField } from './mountFormField';
  import type { FormFieldInputAttrs, FormFieldSolidProps } from './FormFieldSolid';

  export type { FormFieldInputAttrs } from './FormFieldSolid';

  interface Props {
    label?: string;
    value?: string | number;
    input?: FormFieldInputAttrs;
    helperText?: string;
    errorText?: string;
    class?: string;
    ariaLabel?: string;
    onValueChange?: (value: string) => void;
  }

  let {
    label = '',
    value = $bindable(''),
    input = {},
    helperText = '',
    errorText = '',
    class: className = '',
    ariaLabel,
    onValueChange,
  }: Props = $props();

  let host: HTMLSpanElement;
  let mounted: ReturnType<typeof mountFormField> | undefined = $state.raw();

  function currentProps(): FormFieldSolidProps {
    return {
      label,
      value,
      input,
      helperText,
      errorText,
      className,
      ariaLabel,
      onValueChange: (nextValue) => {
        value = nextValue;
        onValueChange?.(nextValue);
      },
    };
  }

  onMount(() => {
    mounted = mountFormField(host, currentProps());
    return () => mounted?.dispose();
  });

  $effect(() => {
    mounted?.update(currentProps());
  });
</script>

<span bind:this={host} class="contents"></span>
