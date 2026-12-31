import type { Translate } from '../../lib/format';
import { gatewayBaseUrl } from '../../lib/format';

export interface KeyPortalEmptyStateProps {
  tr: Translate;
  rangeLabel: string;
}

export default function KeyPortalEmptyState(props: KeyPortalEmptyStateProps) {
  const example = () => `curl ${gatewayBaseUrl()}/chat/completions \\\n  -H "Authorization: Bearer YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "MODEL_ID", "messages": [{"role": "user", "content": "Hello"}]}'`;
  return <section class="grid gap-4 rounded-xl border border-rule bg-surface p-6" aria-labelledby="key-portal-empty-title">
    <div class="grid gap-1">
      <h2 id="key-portal-empty-title" class="m-0 text-lg font-semibold text-ink">{props.tr('No requests in the last {range}', { range: props.rangeLabel })}</h2>
      <p class="m-0 text-sm text-muted">{props.tr('Send a request with this key and it will appear here within a few seconds.')}</p>
    </div>
    <div class="grid gap-2">
      <span class="text-xs font-medium text-muted">{props.tr('Call the gateway with this key as a Bearer token')}</span>
      <pre class="m-0 overflow-x-auto rounded-lg border border-rule bg-surface-2 p-3.5 text-xs leading-5 [font-family:var(--mono)] text-ink">{example()}</pre>
    </div>
  </section>;
}
