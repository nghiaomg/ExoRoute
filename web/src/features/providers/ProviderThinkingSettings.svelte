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

<div class="grid gap-2">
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
      <label for="provider-thinking-override" class="mb-1 block text-[11.5px] font-semibold text-ink">{tr('Replacement text')}</label>
      <textarea
        id="provider-thinking-override"
        class="box-border min-h-[52px] w-full resize-y rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-2 py-1 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-2 focus:outline-offset-2 focus:outline-[var(--focus-ring)]"
        bind:value={overrideText}
        maxlength={MAX_OVERRIDE_BYTES}
        rows="2"
        disabled={disabled}
        placeholder={tr('Replacement text')}
      ></textarea>
    </div>
  {/if}
</div>
