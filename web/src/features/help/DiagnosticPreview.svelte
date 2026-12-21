<script lang="ts">
  import { copyText } from '../../lib/clipboard';
  import Dialog from '../../components/ui/Dialog.svelte';
  import Button from '../../components/ui/Button.svelte';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import type { Translate } from '../../lib/format';
  interface Props { tr: Translate; report: string; open: boolean; onClose: () => void }
  let { tr, report, open, onClose }: Props = $props();
  async function copy(): Promise<void> {
    try { if (!(await copyText(report))) throw new Error('clipboard unavailable'); showDashboardToast(tr('Diagnostic bundle copied')); }
    catch { showDashboardToast(tr('Copy failed')); }
  }
</script>
<Dialog copy={{ title: tr('Diagnostic bundle'), closeLabel: tr('Close dialog') }} {open} actions={{ onClose }} variant="drawer">
  <div class="grid gap-2.5">
    <p class="m-0 text-[12px] text-muted">🔒 {tr('No secrets are included in this report.')}</p>
    <pre class="max-h-[340px] overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[9px] border border-[var(--rule)] bg-[var(--surface-2)] p-3 font-mono text-[12px] leading-[1.6]"><code>{report}</code></pre>
    <div class="flex flex-wrap justify-end gap-2"><Button type="button" onclick={onClose}>{tr('Close')}</Button><Button class="primary" type="button" onclick={copy}>{tr('Copy diagnostic bundle')}</Button></div>
  </div>
</Dialog>
