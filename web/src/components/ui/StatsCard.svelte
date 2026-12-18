<script lang="ts">
  
  import Sparkline from './Sparkline.svelte';

  export interface StatsCardBadge {
    
    text?: string;
    
    tone?: 'pill' | 'chip' | 'success' | 'text' | 'dot';
  }

  export interface StatsCardSkeleton {
    
    height?: number;
  }

  export type StatsAccent = 'blue' | 'green' | 'violet' | 'purple' | 'amber' | 'red';

  interface Props {
    
    eyebrow?: string;
    badge?: StatsCardBadge;
    
    value?: string | number;
    
    unit?: string | null;
    
    title?: string;
    
    accent?: StatsAccent;
    
    icon?: string;
    
    sparkline?: number[];
    
    sparklineLabel?: string;
    
    tooltip?: string;
    
    skeleton?: StatsCardSkeleton | boolean;
  }

  let {
    eyebrow = '',
    badge = {},
    value = '',
    unit,
    title = '',
    accent = 'blue',
    icon,
    sparkline,
    sparklineLabel,
    tooltip,
    skeleton = false,
  }: Props = $props();

  const badgeText = $derived(badge.text);
  const badgeTone = $derived(badge.tone ?? 'text');
  const showSkeleton = $derived(Boolean(skeleton));
  const skeletonHeight = $derived(typeof skeleton === 'object' ? (skeleton.height ?? 152) : 152);

  const cardClass =
    'relative min-w-0 min-h-[112px] overflow-hidden rounded-[var(--radius-modal)] border border-line bg-surface p-[12px]';
  const headClass =
    'mb-2.5 flex min-w-0 items-center gap-1.5';
  const kickerClass =
    'flex min-w-0 flex-1 items-center justify-end gap-2 text-[13px] font-medium text-muted';
  const kpiClass =
    'stat-kpi-pulse block overflow-hidden text-ellipsis text-[13px] font-bold leading-none tabular-nums text-ink';

  
  function pointerGlow(node: HTMLElement) {
    const track = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') return;
      const rect = node.getBoundingClientRect();
      node.style.setProperty('--pointer-x', `${event.clientX - rect.left}px`);
      node.style.setProperty('--pointer-y', `${event.clientY - rect.top}px`);
    };
    node.addEventListener('pointermove', track, { passive: true });
    return {
      destroy(): void {
        node.removeEventListener('pointermove', track);
      },
    };
  }
</script>

{#if showSkeleton}
  <div class={cardClass} style="min-height:{skeletonHeight}px" aria-hidden="true"></div>
{:else}
  <div
    class="group/stat stats-card {cardClass}"
    style={`--card-accent: var(--stat-accent-${accent});`}
    use:pointerGlow
  >
    <span class="stats-pointer-glow" aria-hidden="true"></span>
    <div class={headClass}>
      {#if icon}
        <span class="stats-icon" aria-hidden="true"><svg class="icon"><use href="#{icon}" /></svg></span>
      {/if}
      <span class="stat-eyebrow min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{eyebrow}</span>
      {#if tooltip}
        <span class="stats-info" role="img" aria-label={tooltip} title={tooltip}>i</span>
      {/if}
      <span class={kickerClass}>
        {#if badgeText}
          {#if badgeTone === 'pill'}
            <span class="shrink-0 rounded-full bg-db-success/10 px-2 py-1 tracking-normal text-db-success">{badgeText}</span>
          {:else if badgeTone === 'chip'}
            <span class="shrink-0 rounded-[var(--radius-control)] bg-db-tint-strong px-2 py-1 tracking-normal text-muted">{badgeText}</span>
          {:else if badgeTone === 'success'}
            <span class="shrink-0 tracking-normal text-db-success">{badgeText}</span>
          {:else if badgeTone === 'dot'}
            <span class="size-2 shrink-0 rounded-full bg-db-success ring-4 ring-db-success/10" role="img" aria-label={badgeText} title={badgeText}></span>
          {:else}
            <span class="shrink-0">{badgeText}</span>
          {/if}
        {/if}
      </span>
    </div>
    {#key value}<span class="{kpiClass}">{value}{#if unit}<span class="ms-1 text-[13px] font-semibold text-muted">{unit}</span>{/if}</span>{/key}
    <p class="stat-title m-0 mt-2 overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-medium text-ink">{title}</p>
    {#if sparkline && sparkline.length > 1}
      <div class="stats-sparkline">
        <Sparkline values={sparkline} label={sparklineLabel ?? title} color="var(--card-accent)" />
      </div>
    {/if}
  </div>
{/if}

