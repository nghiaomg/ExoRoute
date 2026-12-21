<script lang="ts" generics="T">
  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import { watchMediaQuery } from '../../lib/browser';

  interface Props<T> {
    items: readonly T[];
    itemKey: (item: T, index: number) => string;
    label: string;
    onOpen?: (item: T) => void;
    emptyText?: string;
    content: Snippet<[T]>;
  }

  let { items, itemKey, label, onOpen, emptyText = '', content }: Props<T> = $props();
  let mobile = $state(false);

  onMount(() => watchMediaQuery('(max-width: 720px)', (matches) => { mobile = matches; }));
</script>

{#if mobile}
<ul class="grid min-w-0 gap-2" aria-label={label}>
  {#each items as item, index (itemKey(item, index))}
    <li class="min-w-0 overflow-hidden rounded-xl border border-[var(--rule)] bg-surface">
      {#if onOpen}
        <button type="button" class="flex w-full min-w-0 flex-col gap-1.5 p-3 text-start transition-colors active:bg-[var(--hover)]" onclick={() => onOpen?.(item)}>
          {@render content(item)}
        </button>
      {:else}
        <div class="flex min-w-0 flex-col gap-1.5 p-3">
          {@render content(item)}
        </div>
      {/if}
    </li>
  {:else}
    <li class="rounded-xl border border-[var(--rule)] bg-surface p-4 text-center text-[13px] text-muted">{emptyText}</li>
  {/each}
</ul>
{/if}
