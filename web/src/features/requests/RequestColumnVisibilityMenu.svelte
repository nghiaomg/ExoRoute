<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Checkbox from "../../components/ui/Checkbox.svelte";
    import { Eye, EyeOff } from '@lucide/svelte';
  import type { Translate } from '../../lib/format';
  import {
    countHiddenColumns,
    HIDEABLE_REQUEST_COLUMNS,
    type HideableRequestColumn,
    type HiddenRequestColumns,
  } from './request.visibility';

  let { tr, hiddenColumns, onToggleColumn }: { tr: Translate; hiddenColumns: HiddenRequestColumns; onToggleColumn: (column: HideableRequestColumn) => void } = $props();

  let open = $state(false);
  let menuRef: HTMLDivElement | null = null;

  const hiddenCount = $derived(countHiddenColumns(hiddenColumns));
  const isAnyHidden = $derived(hiddenCount > 0);

  function toggleMenu(): void {
    open = !open;
  }

  function handleDocumentClick(event: MouseEvent): void {
    if (!open || !menuRef) return;
    if (!menuRef.contains(event.target as Node)) {
      open = false;
    }
  }

  function handleDocumentKeydown(event: KeyboardEvent): void {
    if (!open) return;
    if (event.key === 'Escape') {
      open = false;
    }
  }

</script>

<svelte:window onclickcapture={handleDocumentClick} onkeydown={handleDocumentKeydown} />
<div class="req-vis-container" bind:this={menuRef}>
  <Button
    type="button"
    class="req-vis-trigger" stateClasses={{ active: isAnyHidden, open: open }}
    
    
    aria-haspopup="true"
    aria-expanded={open}
    title={tr('Hide info')}
    onclick={toggleMenu}
  >
    {#if isAnyHidden}
      <EyeOff size={14} />
    {:else}
      <Eye size={14} />
    {/if}
    <span class="req-vis-label">{tr('Hide info')}</span>
    {#if isAnyHidden}
      <span class="req-vis-badge">{hiddenCount}</span>
    {/if}
  </Button>

  {#if open}
    <div class="req-vis-dropdown" role="dialog" aria-label={tr('Hide info')}>
      <div class="req-vis-header">
        <span class="req-vis-title">{tr('Hide info')}</span>
      </div>

      <div class="req-vis-options">
        {#each HIDEABLE_REQUEST_COLUMNS as column (column.id)}
          <div class="req-vis-option">
            <Checkbox
              checked={!hiddenColumns[column.id]}
              onCheckedChange={() => onToggleColumn(column.id)}
              label={tr(column.labelKey)}
              class="w-full!"
            />
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>

