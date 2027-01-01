import { buttonClass } from '../../components/ui/button-classes';
import type { Translate } from '../../lib/format';

export interface OverviewStartSolidProps {
  tr: Translate;
}

export default function OverviewStartSolid(props: OverviewStartSolidProps) {
  return (
    <section class="grid gap-3 rounded-xl border border-rule bg-surface p-5" aria-labelledby="overview-start-title">
      <div class="grid gap-1">
        <h2 id="overview-start-title" class="text-[15px] font-semibold">{props.tr('Send your first request')}</h2>
        <p class="text-body text-muted">{props.tr('Point a client at the endpoint above. Requests will appear here once it is used.')}</p>
      </div>
      <div>
        <a class={buttonClass()} href="/docs/quickstart">{props.tr('Open quickstart')}</a>
      </div>
    </section>
  );
}
