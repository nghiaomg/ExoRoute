<script lang="ts">
  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { mountButton } from './mountButton';
  import type { ButtonSize, ButtonSolidProps, ButtonVariant } from './ButtonSolid';

  export type { ButtonSize, ButtonVariant } from './ButtonSolid';

  interface Props extends Omit<HTMLButtonAttributes, 'class'> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    class?: string;
    stateClasses?: Record<string, boolean | undefined>;
    children?: Snippet;
  }

  let {
    variant = 'custom',
    size = 'default',
    type,
    class: buttonClass = '',
    stateClasses = {},
    children,
    ...attributes
  }: Props = $props();

  let host: HTMLSpanElement;
  let slotHost: HTMLSpanElement;
  let mounted: ReturnType<typeof mountButton> | undefined = $state.raw();
  let buttonChildren: Node[] = [];

  function currentProps(): ButtonSolidProps {
    return {
      variant,
      size,
      buttonClass,
      stateClasses,
      type: type ?? undefined,
      attributes: attributes as unknown as ButtonSolidProps['attributes'],
      children: buttonChildren,
    };
  }

  onMount(() => {
    buttonChildren = [slotHost];
    host.replaceChildren();
    mounted = mountButton(host, currentProps());
    return () => mounted?.dispose();
  });

  $effect(() => {
    mounted?.update(currentProps());
  });
</script>

<span bind:this={host} class="contents"><span bind:this={slotHost} class="contents">{@render children?.()}</span></span>
