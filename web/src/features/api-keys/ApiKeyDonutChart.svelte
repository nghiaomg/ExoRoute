<script lang="ts">
  import { formatCount } from '../../lib/format';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';

  interface Slice {
    id: string;
    label: string;
    value: number;
    color: string;
  }

  interface Props {
    title: string;
    slices: Slice[];
    tr: Translate;
    locale: Locale;
    centerValue?: string;
    centerLabel?: string;
    description?: string;
    emptyLabel?: string;
  }

  let { title, slices, tr, locale, centerValue = '', centerLabel = '', description = '', emptyLabel }: Props = $props();

  const size = 164;
  const stroke = 20;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const headingId = $derived('donut-' + title.replace(/[^a-zA-Z0-9]/g, ''));

  const rows = $derived.by(() => {
    const positive = slices.filter((slice) => slice.value > 0);
    const total = positive.reduce((sum, slice) => sum + slice.value, 0);
    let offset = 0;
    return positive.map((slice) => {
      const share = total > 0 ? slice.value / total : 0;
      const dash = share * circumference;
      const arc = { ...slice, share, percent: share * 100, dash, offset };
      offset += dash;
      return arc;
    });
  });
  const total = $derived(rows.reduce((sum, row) => sum + row.value, 0));
  const chartLabel = $derived(title + ': ' + rows.map((row) => row.label + ' ' + formatCount(row.value, locale)).join(', '));
</script>

<section class="donut-card">
  <div class="donut-card-head">
    <h3 id={headingId}>{title}</h3>
    {#if description}<p>{description}</p>{/if}
  </div>
  {#if rows.length}
    <div class="donut-layout">
      <svg class="donut" viewBox={'0 0 ' + size + ' ' + size} role="img" aria-label={chartLabel}>
        <circle class="donut-track" cx={size / 2} cy={size / 2} r={radius} fill="none" stroke-width={stroke} />
        {#each rows as row (row.id)}
          <circle
            class="donut-arc"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={row.color}
            stroke-width={stroke}
            stroke-dasharray={row.dash + ' ' + (circumference - row.dash)}
            stroke-dashoffset={-row.offset}
            transform={'rotate(-90 ' + (size / 2) + ' ' + (size / 2) + ')'}
          />
        {/each}
        <text class="donut-center-value" x={size / 2} y={size / 2 - 3} text-anchor="middle">{centerValue || formatCount(total, locale)}</text>
        {#if centerLabel}<text class="donut-center-label" x={size / 2} y={size / 2 + 15} text-anchor="middle">{centerLabel}</text>{/if}
      </svg>
      <ul class="donut-legend">
        {#each rows as row (row.id)}
          <li>
            <span class="legend-dot" style={'background:' + row.color} aria-hidden="true"></span>
            <span class="legend-label" title={row.label}>{row.label}</span>
            <strong class="numeric">{formatCount(row.value, locale)}</strong>
            <span class="legend-share numeric">{row.percent.toFixed(1)}%</span>
          </li>
        {/each}
      </ul>
    </div>
  {:else}
    <p class="donut-empty">{emptyLabel ?? tr('No traffic for this API key in the selected period.')}</p>
  {/if}
</section>

