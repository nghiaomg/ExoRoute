<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { RefreshCw, ShieldCheck, Zap } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import { type Translate } from '../../lib/format';

  let {
    tr,
    open = false,
    onClose = () => {},
    continuityCapacity = 16,
  }: {
    tr: Translate;
    open?: boolean;
    onClose?: () => void;
    continuityCapacity?: number;
  } = $props();
</script>

<Dialog copy={{ title: tr('Stream Continuity Guide'), closeLabel: tr('Close dialog') }} 
  {open} variant='drawer'
  class="max-w-[860px]"
 
 
  actions={{ onClose }}
>
  <div class="grid gap-3.5">
    <div class="grid gap-2 rounded-[10px] border border-[var(--rule)] bg-surface-sunken p-4">
      <span class="justify-self-start rounded-full bg-[var(--accent-tint)] px-2 py-0.5 text-[10px] text-accent">{tr('Resilient Streaming & Zero-Loss Recovery')}</span>
      <p class="text-[12.5px] leading-[1.55] text-muted">{tr('Stream Continuity keeps AI inference streams running in the background when client connections drop, buffering tokens into local storage so they can be resumed seamlessly without loss.')}</p>
    </div>

    <div class="grid gap-2">
      <h4 class="text-[13px] font-semibold text-ink">{tr('Key Benefits')}</h4>
      <div class="grid grid-cols-2 gap-3">
        <div class="grid gap-2 rounded-[10px] border border-[var(--rule)] bg-surface p-3.5">
          <div class="grid size-[30px] place-items-center rounded-lg bg-[var(--accent-tint)] text-ok"><ShieldCheck size={17} /></div>
          <div class="text-[12.5px] leading-[1.55] text-muted">
            <h4>{tr('Zero Data Loss on Disconnect')}</h4>
            <p>{tr('Long generations, complex code generation, or multi-step reasoning often take minutes. If your Wi-Fi flickers, IDE reloads, or proxy times out, the stream continues running and 100% of generated tokens are preserved.')}</p>
          </div>
        </div>
        <div class="grid gap-2 rounded-[10px] border border-[var(--rule)] bg-surface p-3.5">
          <div class="grid size-[30px] place-items-center rounded-lg bg-[var(--accent-tint)] text-warn"><Zap size={17} /></div>
          <div class="text-[12.5px] leading-[1.55] text-muted">
            <h4>{tr('Cost & Time Efficiency')}</h4>
            <p>{tr('Avoid double-billing and wasted tokens. You never need to re-run expensive prompts from scratch because a transient network blip interrupted the response.')}</p>
          </div>
        </div>
        <div class="grid gap-2 rounded-[10px] border border-[var(--rule)] bg-surface p-3.5">
          <div class="grid size-[30px] place-items-center rounded-lg bg-[var(--accent-tint)] text-accent"><RefreshCw size={17} /></div>
          <div class="text-[12.5px] leading-[1.55] text-muted">
            <h4>{tr('Automatic Upstream Retry')}</h4>
            <p>{tr('If an upstream provider encounters transient errors (HTTP 429 rate limits, 5xx server errors, or timeouts), ExoRoute automatically retries the background task before failing.')}</p>
          </div>
        </div>
      </div>
    </div>

    <div class="grid gap-2">
      <h4 class="text-[13px] font-semibold text-ink">{tr('How it Works')}</h4>
      <div class="grid gap-2">
        <div class="flex items-start gap-2.5 rounded-lg border border-[var(--rule)] px-2.5 py-2">
          <span class="grid size-[22px] flex-none place-items-center rounded-full bg-surface-sunken text-[11px] text-muted">1</span>
          <div class="grid gap-0.5 text-[12.5px] text-muted">
            <h5>{tr('Stream Identification')}</h5>
            <p>{tr('Every streaming response includes an “x-exoroute-stream-id: <stream_id>” header and sequential SSE event IDs.')}</p>
            <pre class="overflow-auto rounded-[7px] bg-surface-sunken px-2.5 py-2 font-mono text-[11.5px] leading-normal text-ink">x-exoroute-stream-id: &lt;stream_id&gt;</pre>
          </div>
        </div>
        <div class="flex items-start gap-2.5 rounded-lg border border-[var(--rule)] px-2.5 py-2">
          <span class="grid size-[22px] flex-none place-items-center rounded-full bg-surface-sunken text-[11px] text-muted">2</span>
          <div class="grid gap-0.5 text-[12.5px] text-muted">
            <h5>{tr('Resume Stream')}</h5>
            <p>{tr('Send “GET /v1/streams/<stream_id>” with the “Last-Event-ID” header to replay missed chunks and continue receiving live tokens.')}</p>
            <pre class="overflow-auto rounded-[7px] bg-surface-sunken px-2.5 py-2 font-mono text-[11.5px] leading-normal text-ink">GET /v1/streams/&lt;stream_id&gt;
Last-Event-ID: &lt;last_event_id&gt;</pre>
          </div>
        </div>
        <div class="flex items-start gap-2.5 rounded-lg border border-[var(--rule)] px-2.5 py-2">
          <span class="grid size-[22px] flex-none place-items-center rounded-full bg-surface-sunken text-[11px] text-muted">3</span>
          <div class="grid gap-0.5 text-[12.5px] text-muted">
            <h5>{tr('Explicit Cancellation')}</h5>
            <p>{tr('Send “DELETE /v1/streams/<stream_id>” when a user cancels the generation to immediately release upstream and gateway resources.')}</p>
            <pre class="overflow-auto rounded-[7px] bg-surface-sunken px-2.5 py-2 font-mono text-[11.5px] leading-normal text-ink">DELETE /v1/streams/&lt;stream_id&gt;</pre>
          </div>
        </div>
      </div>
    </div>

    <div class="grid gap-2">
      <h4 class="text-[13px] font-semibold text-ink">{tr('Safety & System Limits')}</h4>
      <ul class="grid gap-1.5 text-xs text-muted">
        <li>
          
          <span class="tabular-nums">{tr('Up to {limit} concurrent background continuity tasks. This limit is always finite; 0 is unlimited only for body processing, provider concurrency, and SSE size settings.', { limit: continuityCapacity })}</span>
        </li>
        <li>
          
          <span>{tr('Bounded replay buffer: max 8 MiB or 50,000 events per stream (128 MiB gateway total)')}</span>
        </li>
        <li>
          
          <span>{tr('Completed streams are retained for up to 24 hours (max 128 finished runs) in embedded LMDB storage')}</span>
        </li>
        <li>
          
          <span>{tr('Per-request override available via “X-ExoRoute-Stream-Continuity: true”')}</span>
        </li>
      </ul>
    </div>

    <div class="modal-actions">
      <Button type="button" class="primary-button" onclick={onClose}>
        {tr('Understood')}
      </Button>
    </div>
  </div>
</Dialog>
