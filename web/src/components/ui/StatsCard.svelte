<script lang="ts">
  /**
   * Shared dashboard statistic card: icon + kicker on top, KPI number, card
   * label, and an optional telemetry sparkline. Each card carries one semantic
   * accent that drives its icon, sparkline and hover glow (see
   * styles/hover-effects.css). Colors resolve through the theme bridge in
   * styles/tailwind.css.
   */
  import Sparkline from './Sparkline.svelte';

  export interface StatsCardBadge {
    /** Short right-hand badge text. */
    text?: string;
    /** Badge treatment: green pill, gray chip, green text, muted text, or a status dot. */
    tone?: 'pill' | 'chip' | 'success' | 'text' | 'dot';
  }

  export interface StatsCardSkeleton {
    /** Placeholder height in px; worksheets pin a custom height. */
    height?: number;
  }

  export type StatsAccent = 'blue' | 'green' | 'violet' | 'purple' | 'amber' | 'red';

  interface Props {
    /** Localized category shown above the value (distinct from the title). */
    eyebrow?: string;
    badge?: StatsCardBadge;
    /** Headline value, already formatted by the caller. */
    value?: string | number;
    /** Small muted unit suffix rendered next to the KPI (e.g. 'ms'). */
    unit?: string | null;
    /** Card label (a paragraph, not a heading: KPI grids would otherwise
     * spam the outline with 8–12 same-level headings). */
    title?: string;
    /** Semantic accent for the icon, sparkline and hover glow. */
    accent?: StatsAccent;
    /** Dashboard icon-sprite id, e.g. 'i-chart'. */
    icon?: string;
    /** Real telemetry series; omitted when the page has no history. */
    sparkline?: number[];
    /** Spoken description of the sparkline. */
    sparklineLabel?: string;
    /** Optional hint rendered as an accessible info marker. */
    tooltip?: string;
    /** Render the empty loading placeholder instead of content. */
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

  /** Writes the pointer position into CSS variables; no reactive state and no
      animation loop, so the glow costs one style write per mouse move. */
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

<style>
  /* Kicker uses the standard sans at the shared 13px label size (no mono,
     no uppercase) so dashboard categories read like the labels around them.
     The utility row already truncates via ellipsis. */
  .stat-eyebrow { font-family: inherit; }
  .stats-card { --card-accent: var(--stat-accent-blue); }
  .stats-icon {
    display: grid;
    place-items: center;
    flex: 0 0 auto;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-control);
    color: var(--card-accent);
    background: color-mix(in srgb, var(--card-accent) 12%, transparent);
    transition: box-shadow var(--hover-duration) var(--hover-easing);
  }
  .stats-icon :global(svg) { width: 13px; height: 13px; }
  .stats-info {
    display: inline-grid;
    place-items: center;
    flex: 0 0 auto;
    width: 14px;
    height: 14px;
    border: 1px solid var(--line);
    border-radius: 50%;
    color: var(--muted);
    font-size: 11px;
    font-style: normal;
    line-height: 1;
    cursor: help;
  }
  .stats-sparkline { margin-top: 6px; color: var(--card-accent); }
  .stats-sparkline :global(.sparkline) { margin-top: 0; height: 24px; }
  .stats-pointer-glow {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: radial-gradient(
      180px circle at var(--pointer-x, 50%) var(--pointer-y, 50%),
      color-mix(in srgb, var(--card-accent) 10%, transparent),
      transparent 70%
    );
    opacity: 0;
    transition: opacity var(--hover-duration) var(--hover-easing);
    pointer-events: none;
  }
  .stats-card:hover .stats-pointer-glow { opacity: 1; }
  .stats-card:hover .stats-icon { box-shadow: 0 0 12px color-mix(in srgb, var(--card-accent) 35%, transparent); }
  @media (prefers-reduced-motion: reduce) {
    .stats-pointer-glow { transition: none; }
  }
</style>
