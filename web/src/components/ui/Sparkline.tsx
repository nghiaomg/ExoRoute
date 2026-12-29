interface SparklineProps {
  values: number[];
  label: string;
  color?: string;
}

export default function Sparkline(props: SparklineProps) {
  const height = 28;
  const inset = 3;
  const max = () => Math.max(1, ...props.values);
  const x = (index: number) => props.values.length > 1 ? (index / (props.values.length - 1)) * 132 : 66;
  const y = (value: number) => height - inset - (value / max()) * (height - inset * 2);
  const points = () => props.values.map((value, index) => `${x(index).toFixed(2)},${y(value).toFixed(2)}`).join(' ');
  return props.values.length > 1 ? <div class="w-full min-w-0">
    <svg viewBox="0 0 132 28" preserveAspectRatio="none" role="img" aria-label={props.label} class="h-7 w-full overflow-visible">
      <polyline points={points()} fill="none" stroke={props.color ?? 'var(--chart-series)'} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      <circle cx={x(props.values.length - 1)} cy={y(props.values[props.values.length - 1] ?? 0)} r="3" fill={props.color ?? 'var(--chart-series)'} stroke="var(--paper)" stroke-width="2" vector-effect="non-scaling-stroke" />
    </svg>
  </div> : null;
}
