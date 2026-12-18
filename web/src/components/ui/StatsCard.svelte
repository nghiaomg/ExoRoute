<script lang="ts">
  import Sparkline from './Sparkline.svelte';

  export interface StatsCardBadge { text?: string; tone?: 'pill' | 'chip' | 'success' | 'text' | 'dot' }
  export interface StatsCardSkeleton { height?: number }
  export type StatsAccent = 'blue' | 'green' | 'violet' | 'purple' | 'amber' | 'red';

  interface Props { eyebrow?: string; badge?: StatsCardBadge; value?: string | number; unit?: string | null; title?: string; accent?: StatsAccent; icon?: string; sparkline?: number[]; sparklineLabel?: string; tooltip?: string; skeleton?: StatsCardSkeleton | boolean }
  let { eyebrow = '', badge = {}, value = '', unit, title = '', accent = 'blue', icon, sparkline, sparklineLabel, tooltip, skeleton = false }: Props = $props();
  const badgeText = $derived(badge.text);
  const badgeTone = $derived(badge.tone ?? 'text');
  const showSkeleton = $derived(Boolean(skeleton));
  const skeletonHeight = $derived(typeof skeleton === 'object' ? (skeleton.height ?? 112) : 112);
</script>

{#if showSkeleton}
  <div class="card stats-card skeleton" style="min-height:{skeletonHeight}px" aria-hidden="true"></div>
{:else}
  <div class="card stats-card" data-accent={accent}>
    <div class="card-head"><span class="small muted">{eyebrow}</span>{#if tooltip}<span class="chip" role="img" aria-label={tooltip} title={tooltip}>i</span>{/if}{#if badgeText}{#if badgeTone === 'dot'}<span class="dot is-ok" role="img" aria-label={badgeText} title={badgeText}></span>{:else}<span class={badgeTone === 'success' ? 'badge badge--ok' : 'chip'}>{badgeText}</span>{/if}{/if}</div>
    {#key value}<span class="stats-value">{value}{#if unit}<span class="small muted">{unit}</span>{/if}</span>{/key}
    <p class="stat-title card-sub">{title}</p>
    {#if sparkline && sparkline.length > 1}<div class="track"><i style={`width:${Math.round(100 * sparkline[sparkline.length - 1] / Math.max(1, ...sparkline))}%`} aria-label={sparklineLabel ?? title}></i></div>{/if}
  </div>
{/if}
