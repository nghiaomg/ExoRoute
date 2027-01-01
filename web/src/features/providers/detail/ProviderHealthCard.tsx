import { Activity, CircleAlert, LoaderCircle, RefreshCw } from 'lucide-solid';
import type { Translate } from '../../../lib/format';
import { formatCount, formatPercent } from '../../../lib/format';
import type { Locale } from '../../../lib/i18n';
import type { ProviderBreakdown } from '../../../lib/types';
import { buttonClass } from '../../../components/ui/button-classes';

export type ProviderHealthStateSolid =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; stats: ProviderBreakdown | null; partial: boolean };

interface ProviderHealthCardSolidProps {
  health: ProviderHealthStateSolid;
  tr: Translate;
  locale: Locale;
  onRetry: () => void;
}

export default function ProviderHealthCardSolid(props: ProviderHealthCardSolidProps) {
  const stats = () => props.health.status === 'ready' ? props.health.stats : null;
  const successful = () => stats() ? Math.max(0, Math.min(stats()!.requests, stats()!.successes)) : 0;
  const failed = () => stats() ? stats()!.requests - successful() : 0;
  const rate = () => stats()?.requests ? successful() / stats()!.requests * 100 : 0;
  return (
    <section class="min-w-0 rounded-[var(--radius)] border border-rule bg-surface p-5" aria-label={props.tr('Health (24h)')} aria-busy={props.health.status === 'loading'}>
      <header class="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h2 class="flex items-center gap-2 text-base font-semibold"><Activity size={18} class="text-muted" />{props.tr('Health (24h)')}</h2>
        {props.health.status === 'ready' && props.health.partial && <span class="rounded-full bg-warn/10 px-2.5 py-1 text-xs font-medium text-warn">{props.tr('Partial data')}</span>}
      </header>
      {props.health.status === 'loading' ? (
        <p class="flex items-center gap-2 rounded-lg bg-surface-sunken p-4 text-sm text-muted" role="status"><LoaderCircle size={16} class="animate-spin motion-reduce:animate-none" />{props.tr('Loading')}</p>
      ) : props.health.status === 'error' ? (
        <div class="notice-fail">
          <p class="flex items-center gap-2 text-sm text-fail" role="alert"><CircleAlert size={16} />{props.tr('Could not load requests.')}</p>
          <button class={buttonClass('default', 'sm')} type="button" onClick={props.onRetry}><RefreshCw size={14} />{props.tr('Retry')}</button>
        </div>
      ) : stats() && stats()!.requests > 0 ? (
        <>
          <dl class="flex flex-wrap items-end justify-between gap-3">
            <div><dt class="text-sm text-muted">{props.tr('Success rate')}</dt><dd class="text-3xl font-semibold tracking-tight tabular-nums">{formatPercent(rate(), props.locale)}</dd></div>
            <div><dt class="text-sm text-muted">{props.tr('Requests')}</dt><dd class="text-xl font-semibold tabular-nums">{formatCount(stats()!.requests, props.locale)}</dd></div>
          </dl>
          <div class="my-4 flex h-2.5 overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true">
            {successful() > 0 && <span class="bg-ok" style={{ 'flex-grow': successful() }} />}
            {failed() > 0 && <span class="bg-fail" style={{ 'flex-grow': failed() }} />}
          </div>
          <dl class="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div class="flex items-center gap-2"><dt class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-ok" aria-hidden="true"></span>{props.tr('Successful')}</dt><dd class="font-semibold tabular-nums">{formatCount(successful(), props.locale)}</dd></div>
            <div class="flex items-center gap-2"><dt class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-fail" aria-hidden="true"></span>{props.tr('Failed')}</dt><dd class="font-semibold tabular-nums">{formatCount(failed(), props.locale)}</dd></div>
          </dl>
        </>
      ) : <p class="rounded-lg bg-surface-sunken p-4 text-sm text-muted">{props.tr(props.health.partial ? 'No data in this window' : 'No requests recorded yet')}</p>}
    </section>
  );
}
