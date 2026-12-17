<script lang="ts">
  /**
   * Shared dashboard statistic card — variant 06 from
   * sketch/components/StatsCardVariants.html: mono uppercase kicker + right
   * badge on top, 32px KPI number, title and one muted subtitle line below.
   * Hover swaps the border for the accent gradient wash and tints the KPI.
   * The previous icon circle and "details-link" action are removed by design.
   * Colors resolve through the theme bridge in styles/tailwind.css.
   */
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
    /** One muted line under the title; omit to render no subtitle row. */
    trend?: string;
    /** Render the empty loading placeholder instead of content. */
    skeleton?: StatsCardSkeleton | boolean;
  }

  let {
    eyebrow = '',
    badge = {},
    value = '',
    unit,
    title = '',
    trend,
    skeleton = false,
  }: Props = $props();

  const badgeText = $derived(badge.text);
  const badgeTone = $derived(badge.tone ?? 'text');
  const showSkeleton = $derived(Boolean(skeleton));
  const skeletonHeight = $derived(typeof skeleton === 'object' ? (skeleton.height ?? 152) : 152);

  const cardClass =
    'min-w-0 min-h-[152px] rounded-[var(--radius-modal)] border border-line bg-surface p-[18px] ' +
    'transition-[transform,border-color,background-color] duration-200 ' +
    'hover:border-transparent! hover:bg-[linear-gradient(var(--surface),var(--surface))_padding-box,linear-gradient(120deg,var(--accent)_0%,var(--accent-glow)_35%,var(--accent-soft)_70%,var(--accent)_100%)_border-box]';
  const kickerClass =
    'mb-5 flex min-w-0 items-center justify-between gap-2 text-[13px] font-medium text-muted';
  const kpiClass =
    'block overflow-hidden text-ellipsis text-[13px] font-bold leading-none tabular-nums text-ink transition-colors duration-200 group-hover/stat:text-accent-text!';
</script>

{#if showSkeleton}
  <div class={cardClass} style="min-height:{skeletonHeight}px" aria-hidden="true"></div>
{:else}
  <div class="group/stat {cardClass}">
    <div class={kickerClass}>
      <span class="stat-eyebrow min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{eyebrow}</span>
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
    </div>
    {#key value}<span class="{kpiClass} stat-kpi-pulse">{value}{#if unit}<span class="ms-1 text-xl font-semibold text-muted">{unit}</span>{/if}</span>{/key}
    <p class="stat-title m-0 mt-2 overflow-hidden text-ellipsis whitespace-nowrap text-sm font-medium text-ink">{title}</p>
    {#if trend !== undefined}
      <div class="mt-1 block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-normal leading-normal text-muted">{trend}</div>
    {/if}
  </div>
{/if}

<style>
  /* Kicker uses the standard sans at the shared 13px label size (no mono,
     no uppercase) so dashboard categories read like the labels around them.
     The utility row already truncates via ellipsis. */
  .stat-eyebrow { font-family: inherit; }
</style>
