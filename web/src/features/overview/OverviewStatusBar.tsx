import { Copy } from 'lucide-solid';
import { Show } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import type { Translate } from '../../lib/format';
import { CARD, MONO, TEXT_LINK } from './overview.classes';
import type { OverviewTone } from './overview.data';

export interface OverviewStatusBarSolidProps {
  tr: Translate;
  tone: OverviewTone;
  message: string;
  detail: string;
  endpoint: string;
  onCopy: () => void;
  failures: number;
  onViewFailures: () => void;
}

const DOT: Record<OverviewTone, string> = { ok: 'bg-ok', warn: 'bg-warn', fail: 'bg-fail', idle: 'bg-muted' };
const TEXT: Record<OverviewTone, string> = { ok: 'text-ok', warn: 'text-warn', fail: 'text-fail', idle: 'text-muted' };

export default function OverviewStatusBarSolid(props: OverviewStatusBarSolidProps) {
  return (
    <section class={`${CARD} flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3.5`} aria-label={props.tr('Gateway status')}>
      <div class="flex min-w-0 items-start gap-3">
        <span class={`mt-1.5 size-2.5 shrink-0 rounded-full ${DOT[props.tone]}`} aria-hidden="true" />
        <div class="grid min-w-0 gap-0.5">
          <p class={`text-[15px] font-semibold ${TEXT[props.tone]}`}>{props.tr(props.message)}</p>
          <p class="text-body text-muted">{props.detail}</p>
          <Show when={props.failures > 0}>
            <button class={`${buttonClass('default', 'sm')} justify-self-start`} type="button" onClick={props.onViewFailures}>{props.tr('View failed requests')}</button>
          </Show>
        </div>
      </div>
      <div class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <span class="text-body text-muted">{props.tr('Endpoint')}</span>
        <code class={`${MONO} min-w-0 max-w-[300px] overflow-hidden text-ellipsis whitespace-nowrap rounded-md border border-rule bg-paper px-2.5 py-1.5`}>{props.endpoint}</code>
        <button class={buttonClass('default', 'sm')} type="button" onClick={props.onCopy}><Copy size={13} />{props.tr('Copy')}</button>
      </div>
    </section>
  );
}
