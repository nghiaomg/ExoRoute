import { For, Show } from 'solid-js';
import { formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { UpcomingReset } from './quota.history';

interface Props {
  resets: UpcomingReset[];
  tr: Translate;
  locale: Locale;
}

export default function QuotaResetTimeline(props: Props) {
  return (
    <Show when={props.resets.length}>
      <section class="rounded-[10px] border border-rule bg-surface p-4" aria-labelledby="quota-resets-title">
        <h2 id="quota-resets-title" class="m-0 mb-2 text-base font-semibold">{props.tr('Upcoming resets')}</h2>
        <ol class="quota-resets m-0 grid list-none gap-1.5 p-0">
          <For each={props.resets}>{(reset) => (
            <li class="flex flex-wrap justify-between gap-x-3 text-[12px]">
              <span class="min-w-0 [overflow-wrap:anywhere]">{reset.provider} · {reset.account || props.tr('key')} · {reset.label}</span>
              <span class="tabular-nums text-muted">{formatDate(new Date(reset.resetAt * 1000).toISOString(), props.locale)}</span>
            </li>
          )}</For>
        </ol>
      </section>
    </Show>
  );
}
