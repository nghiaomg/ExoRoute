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
<Dialog copy={{ title: tr('Diagnostic bundle'), closeLabel: tr('Close dialog') }}  {open} actions={{ onClose: onClose }} variant='drawer'> variant='drawer'
  <div>
    <p>{tr('No secrets are included in this report.')}</p>
    <pre><code>{report}</code></pre>
    <div><Button type="button" onclick={onClose}>{tr('Close')}</Button><Button class="primary" type="button" onclick={copy}>{tr('Copy diagnostic bundle')}</Button></div>
  </div>
</Dialog>
