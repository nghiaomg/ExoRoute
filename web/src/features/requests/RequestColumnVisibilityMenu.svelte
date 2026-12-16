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

<style>
  .req-vis-container {
    position: relative;
    display: inline-block;
    flex: 0 0 auto;
  }

  :global(.req-vis-trigger) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: var(--nb-radius);
    background: var(--surface);
    color: var(--ink);
    font-size: 13px;
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
  }

  :global(.req-vis-trigger:hover) {
    background: var(--surface-sunken);
  }

  :global(.req-vis-trigger:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  :global(.req-vis-trigger.active) {
    background: color-mix(in srgb, var(--info) 12%, var(--surface));
    border-color: color-mix(in srgb, var(--info) 35%, var(--line));
    color: var(--info);
  }

  /* The eye icon is rendered by the lucide child component, so the rule must
     reach it through :global. */
  :global(.req-vis-trigger) :global(svg) {
    flex: 0 0 auto;
  }

  .req-vis-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 17px;
    height: 17px;
    padding: 0 4px;
    border-radius: var(--radius-full);
    background: var(--info);
    color: var(--accent-contrast);
    font-size: 10px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .req-vis-dropdown {
    position: absolute;
    top: calc(100% + 6px);
    inset-inline-start: 0;
    z-index: 40;
    min-width: 220px;
    padding: var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--nb-radius);
    background: var(--surface-popover);
    box-shadow: var(--shadow-popover);
  }

  .req-vis-header {
    padding-bottom: var(--space-2);
    margin-bottom: var(--space-2);
    border-bottom: 1px solid var(--line);
  }

  .req-vis-title {
    display: block;
    font-size: 12px;
    font-weight: 700;
    color: var(--ink);
  }

  .req-vis-options {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .req-vis-option {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 6px 8px;
    border-radius: var(--nb-radius);
    cursor: pointer;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink);
    user-select: none;
    transition: background-color 0.1s ease;
  }

  .req-vis-option:hover {
    background: var(--surface-sunken);
  }

  @media (max-width: 650px) {
    .req-vis-dropdown {
      inset-inline-start: auto;
      inset-inline-end: 0;
      width: calc(100vw - 32px);
      max-width: 290px;
    }
  }
</style>
