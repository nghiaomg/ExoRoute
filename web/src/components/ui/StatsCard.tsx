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

const accentDotClass: Record<StatsAccent, string> = {
  blue: 'bg-accent', green: 'bg-ok', violet: 'bg-violet-500',
  purple: 'bg-purple-500', amber: 'bg-warn', red: 'bg-fail',
};

export default function StatsCard(props: StatsCardProps) {
  const badge = () => props.badge ?? {};
  const accent = () => props.accent ?? 'blue';
  const skeletonHeight = () => typeof props.skeleton === 'object' ? props.skeleton.height ?? 112 : 112;
  return <Show when={!props.skeleton} fallback={<div class="rounded-xl border border-rule bg-surface-sunken" style={{ 'min-height': `${skeletonHeight()}px` }} aria-hidden="true" />}>
    <section class="grid min-w-0 content-start gap-1 rounded-xl border border-rule bg-surface p-4 shadow-sm" data-accent={accent()}>
      <div class="flex min-w-0 items-start justify-between gap-2">
        <span class="eyebrow flex min-w-0 items-center gap-1.5"><span class={`size-1.5 flex-none rounded-full ${accentDotClass[accent()]}`} aria-hidden="true" />{props.eyebrow ?? ''}</span>
        <Show when={props.tooltip}>{(text) => <span class="grid size-5 place-items-center rounded-full border border-rule text-micro text-muted" role="img" aria-label={text()} title={text()}>i</span>}</Show>
        <Show when={badge().text}>{(text) => badge().tone === 'dot'
          ? <span class="size-2 rounded-full bg-ok" role="img" aria-label={text()} title={text()} />
          : <span class={`rounded-full px-2 py-0.5 text-micro ${badge().tone === 'success' ? 'bg-ok/10 text-ok' : badge().tone === 'pill' ? 'bg-accent-tint text-accent' : 'border border-rule text-muted'}`}>{text()}</span>}</Show>
      </div>
      <div class="metric-value flex min-w-0 items-baseline gap-1 [overflow-wrap:anywhere]">
        {props.value ?? ''}<Show when={props.unit}><span class="text-sm font-medium text-muted">{props.unit}</span></Show>
      </div>
      <p class="m-0 mt-1 text-xs text-muted">{props.title ?? ''}</p>
      <Show when={props.sparkline && props.sparkline.length > 1}><Sparkline values={props.sparkline!} label={props.sparklineLabel ?? props.title ?? ''} /></Show>
    </section>
  </Show>;
}
