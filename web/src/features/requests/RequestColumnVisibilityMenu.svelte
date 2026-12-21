<script lang="ts">
  import { ArrowDown, ArrowUp, Columns3, LockKeyhole } from '@lucide/svelte';
  import { tick } from 'svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import type { Translate } from '../../lib/format';
  import { REQUEST_COLUMNS, type HideableRequestField, type RequestColumn, type RequestColumnLayout } from './request.visibility';

  let { tr, layout, onToggle, onMove, onReset }: {
    tr: Translate;
    layout: RequestColumnLayout;
    onToggle: (column: HideableRequestField) => void;
    onMove: (column: RequestColumn, delta: -1 | 1) => void;
    onReset: () => void;
  } = $props();

  const panelId = $props.id();
  let open = $state(false);
  let root: HTMLDivElement;
  let trigger: HTMLButtonElement;
  let panel = $state<HTMLDivElement>();
  const hiddenCount = $derived(Object.values(layout.hidden).filter(Boolean).length);

  async function toggleMenu(): Promise<void> {
    open = !open;
    if (open) {
      await tick();
      if (open) panel?.focus();
    }
  }

  function closeOutside(event: MouseEvent): void {
    if (open && !root.contains(event.target as Node)) open = false;
  }

  function closeOnEscape(event: KeyboardEvent): void {
    if (open && event.key === 'Escape') {
      event.preventDefault();
      open = false;
      trigger.focus();
    }
  }

  async function move(column: RequestColumn, delta: -1 | 1, event: MouseEvent): Promise<void> {
    const button = event.currentTarget as HTMLButtonElement;
    onMove(column, delta);
    await tick();
    if (open && button.disabled) button.parentElement?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }
</script>

<svelte:window onclickcapture={closeOutside} onkeydown={closeOnEscape} />
<div class="req-vis-container" bind:this={root}>
  <button class="btn req-vis-trigger" type="button" bind:this={trigger} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined} onclick={toggleMenu}>
    <Columns3 size={15} aria-hidden="true" />
    {tr('Columns')}
    {#if hiddenCount}<span class="req-vis-badge">{hiddenCount}</span>{/if}
  </button>
  {#if open}
    <div class="req-vis-dropdown" role="dialog" tabindex="-1" id={panelId} aria-labelledby={`${panelId}-title`} bind:this={panel}>
      <div class="req-vis-header">
        <h3 id={`${panelId}-title`}>{tr('Columns')}</h3>
        <button class="text-link" type="button" onclick={onReset}>{tr('Reset to default')}</button>
      </div>
      <div class="req-vis-pinned"><LockKeyhole size={14} aria-hidden="true" />{tr('Model')}</div>
      <ul class="req-vis-options">
        {#each layout.order as column, index (column)}
          {@const label = tr(REQUEST_COLUMNS[column].label)}
          <li class="req-vis-option">
            <Checkbox checked={!layout.hidden[column]} label={label} onCheckedChange={() => onToggle(column)} />
            <div class="req-vis-move" role="group" aria-label={label}>
              <button class="btn btn--sm btn--icon" type="button" title={tr('Move up')} aria-label={`${label}: ${tr('Move up')}`} disabled={index === 0} onclick={(event) => move(column, -1, event)}><ArrowUp size={14} aria-hidden="true" /></button>
              <button class="btn btn--sm btn--icon" type="button" title={tr('Move down')} aria-label={`${label}: ${tr('Move down')}`} disabled={index === layout.order.length - 1} onclick={(event) => move(column, 1, event)}><ArrowDown size={14} aria-hidden="true" /></button>
            </div>
          </li>
        {/each}
      </ul>
      <div class="req-vis-extra"><Checkbox checked={!layout.hidden.combo} label={tr('Combo')} onCheckedChange={() => onToggle('combo')} /></div>
    </div>
  {/if}
</div>
