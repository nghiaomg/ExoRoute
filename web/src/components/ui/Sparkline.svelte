<script lang="ts">
  
  let {
    values,
    label,
    color = 'var(--chart-series)',
  }: {
    values: number[];
    label: string;
    
    color?: string;
  } = $props();

  const HEIGHT = 28;
  const INSET = 3;

  let width = $state(132);

  const geometry = $derived(buildGeometry(values, width));

  function buildGeometry(values: number[], width: number): { points: string; lastX: number; lastY: number } {
    const max = Math.max(1, ...values);
    const x = (index: number): number =>
      values.length > 1 ? (index / (values.length - 1)) * width : width / 2;
    const y = (value: number): number =>
      HEIGHT - INSET - (value / max) * (HEIGHT - INSET * 2);
    return {
      points: values.map((value, index) => `${x(index).toFixed(2)},${y(value).toFixed(2)}`).join(' '),
      lastX: x(values.length - 1),
      lastY: y(values[values.length - 1] ?? 0),
    };
  }
</script>

{#if values.length > 1}
  <div class="sparkline" bind:clientWidth={width}>
    <svg viewBox={`0 0 ${width} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <polyline
        points={geometry.points}
        fill="none"
        stroke={color}
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
      
      <circle
        cx={geometry.lastX}
        cy={geometry.lastY}
        r="3"
        fill={color}
        stroke="var(--paper)"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      />
    </svg>
  </div>
{/if}

