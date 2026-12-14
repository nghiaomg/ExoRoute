<script lang="ts">
  import type { Snippet } from 'svelte';
  interface Props {
    title: string;
    subtitle: string;
    tr: (key: string) => string;
    kicker?: string;
    compact?: boolean;
    children?: Snippet;
  }
  let { title, subtitle, tr, kicker = 'EXOROUTE CONTROL PLANE', compact = false, children }: Props = $props();
</script>

<div class="page-heading" class:compact>
  <div>
    <div class="eyebrow"><span class="eyebrow-line"></span>{tr(kicker)}</div>
    <h1>{title}</h1>
    <p>{subtitle}</p>
  </div>
  <div class="heading-actions">{@render children?.()}</div>
</div>
