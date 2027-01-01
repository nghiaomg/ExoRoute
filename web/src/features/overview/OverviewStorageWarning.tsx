import type { Translate } from '../../lib/format';

interface OverviewStorageWarningSolidProps {
  tr: Translate;
}

export default function OverviewStorageWarningSolid(props: OverviewStorageWarningSolidProps) {
  return (
    <div class="app-alert app-alert--fail" role="alert">
      <div class="min-w-0 flex-1">
        <strong class="app-alert__title">{props.tr('Database integrity check failed')}</strong>
        <p class="app-alert__body">{props.tr('The database failed an integrity check, so writes are stopped. Stop ExoRoute and run `exoroute db recover --yes` to restore the newest verified snapshot.')}</p>
      </div>
    </div>
  );
}
