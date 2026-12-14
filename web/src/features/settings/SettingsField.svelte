<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { CircleHelp } from '@lucide/svelte';
  import { type Translate } from '../../lib/format';
  import Input from '../../components/ui/Input.svelte';
  import type { ConfigHelp } from './operational-settings.config';

  export interface SettingsFieldSpec {
    id: string;
    title: string;
    min: number;
    max: number;
    unit?: string;
    hint?: string;
    help?: ConfigHelp | undefined;
  }

  let {
    tr,
    field,
    value = $bindable(0),
    onHelp = () => {},
    disabled = false,
  }: {
    tr: Translate;
    /** Field config plus already-localized title/unit/hint. */
    field: SettingsFieldSpec;
    value?: number;
    onHelp?: (help: ConfigHelp) => void;
    disabled?: boolean;
  } = $props();

  const id = $derived(field.id);
  const title = $derived(field.title);
  const min = $derived(field.min);
  const max = $derived(field.max);
  const unit = $derived(field.unit ?? '');
  const hint = $derived(field.hint ?? '');
  const help = $derived(field.help);
</script>

<label class="resource-limit-field" for={id}>
  <div class="field-title-row">
    <span>{title}</span>
    {#if help}
      <Button
        type="button"
        class="config-help-trigger"
        title={tr('Config guidance and error codes')}
        aria-label={tr('Config guidance and error codes')}
        onclick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onHelp(help);
        }}
      >
        <CircleHelp size={13.5} />
      </Button>
    {/if}
  </div>
  <span class="resource-limit-input">
    <Input {id} type="number" {min} {max} step="1" class="tabular-nums" bind:value {disabled} />
    {#if unit}<small>{unit}</small>{/if}
  </span>
  {#if hint}<small>{hint}</small>{/if}
</label>
