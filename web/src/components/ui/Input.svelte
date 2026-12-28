<script lang="ts">
  import { onMount } from 'svelte';
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { mountInput } from './mountInput';
  import type { InputSolidProps, InputVariant } from './InputSolid';

  export type { InputVariant } from './InputSolid';

  type InputEventHandler = NonNullable<HTMLInputAttributes['oninput']>;
  type ChangeEventHandler = NonNullable<HTMLInputAttributes['onchange']>;

  interface Props extends Omit<HTMLInputAttributes, 'type' | 'value' | 'checked' | 'class' | 'oninput' | 'onchange'> {
    type?: HTMLInputAttributes['type'];
    value?: string | number;
    checked?: boolean;
    group?: string | number;
    class?: string;
    element?: HTMLInputElement | null;
    variant?: InputVariant;
    bare?: boolean;
    oninput?: InputEventHandler;
    onchange?: ChangeEventHandler;
    ariaLabel?: string;
  }

  let {
    type = 'text',
    value = $bindable<string | number | undefined>(),
    checked = $bindable(false),
    group = $bindable<string | number | undefined>(),
    class: className = '',
    element = $bindable<HTMLInputElement | null>(null),
    variant = 'native',
    bare = false,
    oninput,
    onchange,
    ariaLabel,
    ...attributes
  }: Props = $props();

  let host: HTMLSpanElement;
  let mounted: ReturnType<typeof mountInput> | undefined = $state.raw();

  function currentProps(): InputSolidProps {
    return {
      type: type ?? 'text',
      value,
      checked,
      group,
      className,
      bare,
      attributes: attributes as unknown as InputSolidProps['attributes'],
      ariaLabel,
      onInput: (event) => {
        const input = event.currentTarget as HTMLInputElement;
        if (type !== 'checkbox' && type !== 'radio' && type !== 'file') {
          value = type === 'number' || type === 'range' ? input.valueAsNumber : input.value;
        }
        oninput?.(event as Parameters<InputEventHandler>[0]);
      },
      onChange: (event) => onchange?.(event as Parameters<ChangeEventHandler>[0]),
      onCheckedChange: (nextChecked) => { checked = nextChecked; },
      onGroupChange: (nextGroup) => { group = nextGroup; },
      onElementChange: (nextElement) => { element = nextElement; },
    };
  }

  onMount(() => {
    mounted = mountInput(host, currentProps());
    return () => {
      mounted?.dispose();
      element = null;
    };
  });

  $effect(() => {
    mounted?.update(currentProps());
  });
</script>

<span bind:this={host} class="contents"></span>
