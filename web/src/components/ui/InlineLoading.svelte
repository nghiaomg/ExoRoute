<script lang="ts">
  import { LoaderCircle } from '@lucide/svelte';
  import type { Translate } from '../../lib/format';

  let {
    label,
    tr,
    vars = {},
  }: {
    label: string;
    tr: Translate;
    vars?: Record<string, string | number>;
  } = $props();
</script>

<div class="inline-loading" role="status"><LoaderCircle size={18} class="spin" /><span>{tr(label, vars)}</span></div>
