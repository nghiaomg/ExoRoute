import { Show } from 'solid-js';
import Sparkline from './Sparkline';

export interface StatsCardBadge { text?: string; tone?: 'pill' | 'chip' | 'success' | 'text' | 'dot' }
export interface StatsCardSkeleton { height?: number }
export type StatsAccent = 'blue' | 'green' | 'violet' | 'purple' | 'amber' | 'red';
interface StatsCardProps {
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

const accentClass: Record<StatsAccent, string> = {
  blue: 'border-s-accent', green: 'border-s-ok', violet: 'border-s-violet-500',
  purple: 'border-s-purple-500', amber: 'border-s-warn', red: 'border-s-fail',
};

export default function StatsCard(props: StatsCardProps) {
  const badge = () => props.badge ?? {};
  const skeletonHeight = () => typeof props.skeleton === 'object' ? props.skeleton.height ?? 112 : 112;
  return <Show when={!props.skeleton} fallback={<div class="min-h-28 rounded-xl border border-[var(--rule)] bg-surface-sunken" style={{ 'min-height': `${skeletonHeight()}px` }} aria-hidden="true" />}>
    <section class={`grid min-w-0 content-start gap-1 rounded-xl border border-[var(--rule)] border-s-2 bg-surface p-4 shadow-sm ${accentClass[props.accent ?? 'blue']}`} data-accent={props.accent ?? 'blue'}>
      <div class="flex min-w-0 items-start justify-between gap-2">
        <span class="text-xs text-muted">{props.eyebrow ?? ''}</span>
        <Show when={props.tooltip}>{(text) => <span class="grid size-5 place-items-center rounded-full border border-[var(--rule)] text-[10px] text-muted" role="img" aria-label={text()} title={text()}>i</span>}</Show>
        <Show when={badge().text}>{(text) => badge().tone === 'dot'
          ? <span class="size-2 rounded-full bg-ok" role="img" aria-label={text()} title={text()} />
          : <span class={`rounded-full px-2 py-0.5 text-[11px] ${badge().tone === 'success' ? 'bg-ok/10 text-ok' : badge().tone === 'pill' ? 'bg-accent-tint text-accent' : 'border border-[var(--rule)] text-muted'}`}>{text()}</span>}</Show>
      </div>
      <div class="flex min-w-0 items-baseline gap-1 text-[26px] font-semibold leading-tight tracking-tight text-ink [overflow-wrap:anywhere]">
        {props.value ?? ''}<Show when={props.unit}><span class="text-sm font-medium text-muted">{props.unit}</span></Show>
      </div>
      <p class="m-0 mt-1 text-xs text-muted">{props.title ?? ''}</p>
      <Show when={props.sparkline && props.sparkline.length > 1}><Sparkline values={props.sparkline!} label={props.sparklineLabel ?? props.title ?? ''} /></Show>
    </section>
  </Show>;
}
