<script lang="ts">
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import { type Translate } from '../../lib/format';
  import type { ProviderThinkingMode } from '../../lib/types';

  interface Props { mode?: ProviderThinkingMode; overrideText?: string; disabled?: boolean; tr: Translate }
  let { mode = $bindable('preserve'), overrideText = $bindable(''), disabled = false, tr }: Props = $props();

  const MAX_OVERRIDE_BYTES = 4096;
  const thinkingOptions = $derived([
    { label: tr('Preserve original'), value: 'preserve' },
    { label: tr('Override with custom text'), value: 'override' },
    { label: tr('Remove thinking blocks'), value: 'remove' },
  ]);
</script>

<div class="detail-form-section provider-thinking-settings">
  <div>
    <SelectOptions
     
      items={thinkingOptions}
      value={mode}
     
      onValueChange={(val) => {
        mode = (val as ProviderThinkingMode) || 'preserve';
      }}
    display={{ label: tr('Thinking block handling'), disabled: disabled }} />
  </div>

  {#if mode === 'override'}
    <div>
      <label for="provider-thinking-override" class="provider-thinking-label">{tr('Replacement text')}</label>
      <textarea
        id="provider-thinking-override"
        class="provider-thinking-textarea"
        bind:value={overrideText}
        maxlength={MAX_OVERRIDE_BYTES}
        rows="2"
        disabled={disabled}
        placeholder={tr('Replacement text')}
      ></textarea>
    </div>
  {/if}
</div>

<style>
  .provider-thinking-settings { gap: 10px; }
  .provider-thinking-label { display: block; margin-bottom: 6px; color: var(--ink); font-size: var(--text-xs); font-weight: var(--font-semibold); }
  .provider-thinking-textarea {
    box-sizing: border-box;
    width: 100%;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--text-sm);
    min-height: 52px;
    padding: 6px 10px;
    resize: vertical;
  }
</style>
