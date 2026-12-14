<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { LoaderCircle, RotateCcw, Save, Sparkles } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import { type Translate } from '../../lib/format';
  import { createOutputStylesStore } from './output-styles.store.svelte';

  let { tr, refreshToken = 0 }: { tr: Translate; refreshToken?: number } = $props();
  const store = createOutputStylesStore(() => tr);
  $effect(() => { store.setRefreshToken(refreshToken); });
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<section class="settings-panel settings-wide resource-limits-panel output-styles-panel">
  <div class="panel-heading">
    <span class="panel-icon violet-panel"><Sparkles size={17} /></span>
    <div>
      <h2>{tr('Output styles')}</h2>
    </div>
  </div>

  {#if store.busy === 'loading' && store.snapshot === null}
    <div class="resource-limits-state" aria-live="polite"><LoaderCircle size={15} class="spin" />{tr('Loading output styles…')}</div>
  {:else if store.errorMessage && store.snapshot === null}
    <div class="resource-limits-state resource-limits-error" role="alert">
      <span>{store.errorMessage}</span>
      <Button class="secondary-button compact" type="button" onclick={store.load}>{tr('Retry')}</Button>
    </div>
  {:else if store.snapshot}
    <div class="resource-limits-content output-styles-content">
      {#if store.errorMessage}
        <div class="resource-limits-error" role="alert">
          <span>{store.errorMessage}</span>
          {#if store.reloadConflict}<Button class="secondary-button compact" type="button" onclick={store.reloadLatest}>{tr('Reload latest output styles')}</Button>{/if}
        </div>
      {/if}
      {#if store.successMessage}<div class="resource-limits-success" role="status">{store.successMessage}</div>{/if}

      <form class="output-styles-form" onsubmit={store.save}>
        <div class="output-styles-list">
          {#each store.catalog as item}
            <div class="output-style-row">
              <Checkbox
                checked={store.draft[item.id] !== null}
                ariaLabel={tr(item.label)}
                onCheckedChange={(checked) => store.toggleStyle(item.id, checked === true)}
              />
              <div class="output-style-copy">
                <strong>{tr(item.label)}</strong>
                <small>{tr(item.description)}</small>
              </div>
              <div class="output-style-level">
                <span>{tr('style level')}</span>
                <SelectOptions
                 
                  items={store.styleLevelItems}
                  value={store.draft[item.id] ?? 'full'}
                 
                  class="output-style-level-select"
                  onValueChange={(next) => store.selectLevel(item.id, next)}
                display={{ ariaLabel: `${tr(item.label)} ${tr('style level')}`, disabled: store.busy !== '' || store.draft[item.id] === null }} />
              </div>
            </div>
          {/each}
        </div>

        <div class="resource-limits-actions">
          <Button class="primary-button" type="submit" disabled={store.busy !== '' || !store.hasChanges}>
            {#if store.busy === 'saving'}<LoaderCircle size={14} class="spin" />{tr('Saving…')}{:else}<Save size={14} />{tr('Save output styles')}{/if}
          </Button>
          <Button class="secondary-button" type="button" onclick={store.resetToDefault} disabled={store.busy !== '' || !store.snapshot.overridden}>
            {#if store.busy === 'resetting'}<LoaderCircle size={14} class="spin" />{tr('Resetting…')}{:else}<RotateCcw size={14} />{tr('Reset to default')}{/if}
          </Button>
        </div>
      </form>
    </div>
  {/if}
</section>
