<script lang="ts">
  import { copyText } from '../../lib/clipboard';
  import Button from "../../components/ui/Button.svelte";
  import { Check, Clipboard, Copy } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import type { DocsCodeSample } from './docsCopy';

  let { sample, copyLabel = 'Copy', copiedLabel = 'Copied', copyFailedLabel = 'Could not copy' }: { sample: DocsCodeSample; copyLabel?: string; copiedLabel?: string; copyFailedLabel?: string } = $props();

  let copied = $state(false);
  let copyFailed = $state(false);
  let resetTimer: ReturnType<typeof setTimeout> | null = null;

  function clearResetTimer(): void {
    if (resetTimer !== null) clearTimeout(resetTimer);
    resetTimer = null;
  }

  async function copyCode(): Promise<void> {
    try {
      if (!(await copyText(sample.code))) throw new Error('clipboard unavailable');
      copied = true;
      copyFailed = false;
    } catch {
      copied = false;
      copyFailed = true;
    }
    clearResetTimer();
    resetTimer = setTimeout(() => {
      copied = false;
      copyFailed = false;
      resetTimer = null;
    }, 2200);
  }

  onDestroy(clearResetTimer);
</script>

<div class="docs-code-block">
  <div class="docs-code-toolbar">
    <div class="docs-code-meta">
      <span class="docs-code-dot"></span>
      <span>{sample.label}</span>
      <code>{sample.language}</code>
    </div>
    <Button class="docs-copy-button" type="button" onclick={copyCode} aria-label={`${copyLabel}: ${sample.label}`} title={copied ? copiedLabel : copyLabel} stateClasses={{ copied, failed: copyFailed }} aria-live="polite">
      {#if copied}
        <Check size={14} />{copiedLabel}
      {:else if copyFailed}
        <Clipboard size={14} />{copyFailedLabel}
      {:else}
        <Copy size={14} />{copyLabel}
      {/if}
    </Button>
  </div>
  <pre><code>{sample.code}</code></pre>
</div>
